import { spawnSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { appendFileSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { canUpdate } from "../client/inventory.ts";
import { receiver } from "../client/receiver.ts";
import { inspectUpdate, minimum } from "../client/install.ts";
import { VERSION, compareVersions, runtimeFiles, bundleFiles } from "../shared/distribution.ts";
import { distribution } from "../server/distribution.ts";

const target = "srv_target";
const require = createRequire(import.meta.url);
const sha = data => createHash("sha256").update(data).digest("hex");
const json = file => JSON.parse(readFileSync(file,"utf8"));

test("only older stable releases or unknown legacy versions offer a check", () => {
  const h = { id:target, ready:true };
  assert.equal(compareVersions("0.10.0","0.9.9"),1);
  assert.throws(()=>compareVersions("0.4.0-beta",VERSION));
  assert.equal(canUpdate(h,"srv_other"),true);
  assert.equal(canUpdate({...h,version:"0.1.1"},"srv_other"),true);
  for (const version of [VERSION,"999.0.0","1.2","dev"])
    assert.equal(canUpdate({...h,version},"srv_other"),false);
  assert.equal(canUpdate(h,target),false);
  assert.equal(canUpdate({...h,ready:false},"srv_other"),false);
  assert.equal(canUpdate({...h,ready:false,status:"Installed · not ready"},"srv_other"),true);
  assert.equal(canUpdate({...h,ready:false,status:"Offline"},"srv_other"),false);
  assert.equal(json("package.json").version,VERSION);
  assert.equal(json("paseo-plugin.json").requirements.paseo,">="+minimum);
});

test("release metadata matches the runtime and the dependency lock", () => {
  const pkg = json("package.json"), lock = json("package-lock.json"), manifest = json("paseo-plugin.json");
  assert.equal(pkg.name,"paseo-port-bridge");
  assert.equal(pkg.license,"MIT");
  assert.equal(pkg.description,manifest.description);
  assert.equal(manifest.id,"port-bridge");
  assert.equal(lock.version,VERSION);
  assert.equal(lock.packages[""].version,VERSION);
  assert.equal(lock.packages[""].license,pkg.license);
  assert.deepEqual(lock.packages[""].devDependencies,pkg.devDependencies);
  for (const [name,dep] of Object.entries(lock.packages)) {
    if (!name) continue;
    assert.ok(dep.version && dep.resolved && dep.integrity,name);
  }
});

test("bundle includes exactly the approved files and no settings or receipt", async () => {
  const pkg = await distribution("srv_test",".","bundle");
  const files = JSON.parse(gunzipSync(Buffer.from(pkg.payload,"base64")));
  assert.deepEqual(Object.keys(files),bundleFiles);
  assert.ok(!Object.keys(files).some(n=>n.includes("receipt") || n.includes("node_modules")));
  for (const n of runtimeFiles) assert.equal(files[n],readFileSync(n,"utf8"));
});

test("managed installations never open a terminal", async () => {
  for (const source of ["git","npm","registry"]) {
    const api = {hosts:{list:async()=>({self:{serverId:target}})},
      config:{get:async()=>({config:{pluginsEnabled:true,plugins:{"port-bridge":{source}}}})},
      terminals:{create:()=>assert.fail()}};
    await assert.rejects(inspectUpdate(api,target,"w"),/plugin manager/);
  }
});

// Isolated local folders, fake CLI only. Run the exact receiver used on the destination.
async function fixture(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(),"bridge-update-")));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const dir = join(home,"Port Bridge");
  mkdirSync(dir);
  const pkg = await distribution("srv_source",".");
  const files = JSON.parse(gunzipSync(Buffer.from(pkg.payload,"base64")));
  const before = "0.1.2";
  files["package.json"] = JSON.stringify({...JSON.parse(files["package.json"]),version:before});
  for (const [n,text] of Object.entries(files)) {
    const path = join(dir,n);
    mkdirSync(join(path,".."),{recursive:true});
    writeFileSync(path,text);
  }
  const hash = sha(Object.keys(files).sort().map(n=>n+"\0"+sha(files[n])+"\n").join(""));
  writeFileSync(join(dir,".port-bridge-receipt.json"),JSON.stringify({hash,profile:"runtime",version:before}));
  const state = {reloads:0,failures:0,daemonVersion:minimum,kind:"directory"};
  const execFileSync = (exe,args) => {
    if(args[0]==="status") return JSON.stringify({serverId:target,daemonVersion:state.daemonVersion});
    if(args[1]==="ls") return JSON.stringify(state.unregistered ? [] : [{id:"port-bridge",enabled:true,path:dir,status:"running",
      installation:{identity:{kind:state.kind,path:dir}}}]);
    if(args[1]!=="reload") assert.fail("Unexpected CLI command");
    state.unregistered=false;
    if(++state.reloads<=state.failures) throw Error("load failure");
    return "{}";
  };
  const load = name => name==="node:os" ? {homedir:()=>home} :
    name==="node:child_process" ? {execFileSync} : require(name);
  const base={mode:"update",dir,hash,profile:"runtime",version:VERSION,minimum,before};
  function run(overrides={},onReady=()=>{}) {
    const options={...base,...overrides};
    const log=[];
    const stdin=Object.assign(new EventEmitter(),{pause(){},setEncoding(){},setRawMode(){}});
    new Function("require","process","console","setTimeout",receiver)(load,
      {pid:process.pid,kill(pid,sig){if(!state.live)process.kill(pid,sig);},
       argv:["node",target,pkg.sha256,String(pkg.payload.length),JSON.stringify(runtimeFiles),
        JSON.stringify(options)],stdin,platform:"linux"},
      {log:s=>log.push(s)},()=>({unref(){}}));
    if (log.includes("PB_READY")) { onReady(); stdin.emit("data",pkg.payload); }
    state.review=log.find(s=>s.startsWith("PB_REPAIR:"));
    return log.at(-1);
  }
  return {state,dir,home,before,run,pkg,options:base};
}

// End a separate receiver process at a real filesystem boundary. The CLI
// and stdin are fixtures; the journal, PID check and directories are real.
function interrupt({home,dir,pkg,options}, point) {
  const script = `
    const fs = require("node:fs"), path = require("node:path");
    const {home,dir,pkg,options,point,target,receiver,names} = JSON.parse(fs.readFileSync(0,"utf8"));
    const renameSync = (a,b) => {
      fs.renameSync(a,b);
      if (point==="locked" && b.endsWith(".lock") || point==="old" && a===dir ||
          point==="new" && b===dir) process.exit(77);
    };
    function execFileSync(_,args) {
      if (args[0]==="status") return JSON.stringify({serverId:target,daemonVersion:options.minimum});
      if (args[1]==="install" || args[1]==="reload") process.exit(77);
      return JSON.stringify(point==="install" ? [] : [{id:"port-bridge",enabled:true,path:dir,
        status:"running",installation:{identity:{kind:"directory",path:dir}}}]);
    }
    const load = name => name==="node:fs" ? {...fs,renameSync} : name==="node:os" ?
      {homedir:()=>home} : name==="node:child_process" ? {execFileSync} : require(name);
    const stdin=Object.assign(new (require("node:events").EventEmitter)(),{pause(){},setEncoding(){},setRawMode(){}});
    if (point==="install") options.mode="install";
    new Function("require","process","console","setTimeout",receiver)(load,
      {pid:process.pid,argv:["node",target,pkg.sha256,String(pkg.payload.length),JSON.stringify(names),
        JSON.stringify(options)],stdin,platform:"linux"},console,setTimeout);
    stdin.emit("data",pkg.payload);
    process.exit(1);
  `;
  const child=spawnSync(process.execPath,["--input-type=commonjs","-e",script],{encoding:"utf8",timeout:10000,
    input:JSON.stringify({home,dir,pkg,options,point,target,receiver,names:runtimeFiles})});
  assert.equal(child.status,77,child.stdout+child.stderr);
}

for (const [point,action] of [["locked","reload"],["old","restore"],["new","rollback"],
    ["reload","rollback"],["install","unlock"]]) {
  test("interrupted setup: "+point+" requires confirmed "+action, async t => {
    const f=await fixture(t);
    interrupt(f,point);
    const {run,state,dir,home,before}=f;
    const dest=point==="install" ? undefined : dir;
    state.unregistered=!dest || point==="old";
    const review={mode:"review",dir:dest};
    assert.equal(run(review),"PB_RESULT:checked");
    const [,op,version,token]=state.review.split(":");
    assert.equal(op,action);
    assert.equal(version,dest ? before : VERSION);
    assert.equal(state.reloads,0);
    assert.equal(run({...review,mode:"recover",token:"stale"}),"PB_RESULT:changed");
    assert.equal(run({...review,mode:"recover",token}),"PB_RESULT:ok");
    assert.equal(state.reloads,dest ? 1 : 0);
    assert.equal(json(join(dir,"package.json")).version,before);
    assert.equal(run(review),"PB_RESULT:no-recovery");
    assert.ok(!readdirSync(home).includes(".port-bridge-install.lock"));
  });
}

test("recovery refuses a live owner, managed install, changed backup or new destination", async t => {
  const f=await fixture(t);
  interrupt(f,"old");
  const {home,state,dir,run}=f;
  const review={mode:"review"};
  state.live=true;
  assert.equal(run(review),"PB_RESULT:locked");
  state.live=false;
  state.kind="git"; assert.equal(run(review),"PB_RESULT:changed");
  state.kind="directory"; assert.equal(run(review),"PB_RESULT:checked");
  const token=state.review.split(":").at(-1);
  mkdirSync(dir);
  writeFileSync(join(dir,"README.md"),"local edit");
  assert.notEqual(run({mode:"recover",token}),"PB_RESULT:ok");
  assert.equal(readFileSync(join(dir,"README.md"),"utf8"),"local edit");
  rmSync(dir,{recursive:true});
  const box=readdirSync(home).find(n=>n.startsWith(".port-bridge-backup-"));
  appendFileSync(join(home,box,"previous","README.md"),"edited");
  assert.equal(run({mode:"recover",token}),"PB_RESULT:modified");
  assert.equal(state.reloads,0);
});

test("update keeps a verified backup and cannot reinstall the same version", async t => {
  const {state,dir,home,before,run}=await fixture(t);
  assert.equal(run({mode:"inspect"}),"PB_RESULT:checked");
  assert.equal(state.reloads,0);
  assert.equal(run(),"PB_RESULT:ok");
  const backup=readdirSync(home).find(n=>n.startsWith(".port-bridge-backup-"));
  assert.equal(json(join(home,backup,"previous","package.json")).version,before);
  assert.equal(json(join(dir,"package.json")).version,VERSION);
  assert.equal(json(join(dir,".port-bridge-receipt.json")).version,VERSION);
  assert.equal(run(),"PB_RESULT:version");
  assert.equal(state.reloads,1);
});

test("reject managed, unsupported, stale and changed destinations before replacing anything", async t => {
  const {state,dir,before,run}=await fixture(t);
  state.kind="git"; assert.equal(run(),"PB_RESULT:changed");
  state.kind="directory"; state.daemonVersion="0.1.0"; assert.equal(run(),"PB_RESULT:incompatible");
  state.daemonVersion=minimum;
  assert.equal(run({hash:"a".repeat(64)}),"PB_RESULT:changed");
  const file=join(dir,"README.md");
  assert.equal(run({},()=>appendFileSync(file,"local edit")),"PB_RESULT:modified");
  assert.ok(readFileSync(file,"utf8").endsWith("local edit"));
  assert.equal(json(join(dir,"package.json")).version,before);
  assert.equal(state.reloads,0);
});

for (const failures of [1,2]) test("reload failure restores the old files and reports recovery: "+failures, async t => {
  const {state,dir,before,run}=await fixture(t);
  state.failures=failures;
  assert.equal(run(),failures===1 ? "PB_RESULT:rolled-back" : "PB_RESULT:rollback-failed");
  assert.equal(json(join(dir,"package.json")).version,before);
  assert.equal(state.reloads,2);
});
