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
  assert.equal(json("package.json").version,VERSION);
  assert.equal(json("paseo-plugin.json").requirements.paseo,">="+minimum);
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
    if(args[1]==="ls") return JSON.stringify([{id:"port-bridge",enabled:true,path:dir,status:"running",
      installation:{identity:{kind:state.kind,path:dir}}}]);
    if(args[1]!=="reload") assert.fail("Unexpected CLI command");
    if(++state.reloads<=state.failures) throw Error("load failure");
    return "{}";
  };
  const load = name => name==="node:os" ? {homedir:()=>home} :
    name==="node:child_process" ? {execFileSync} : require(name);
  function run(overrides={},onReady=()=>{}) {
    const options={mode:"update",dir,hash,profile:"runtime",version:VERSION,minimum,before,...overrides};
    const log=[];
    const stdin=Object.assign(new EventEmitter(),{pause(){},setEncoding(){},setRawMode(){}});
    new Function("require","process","console","setTimeout",receiver)(load,
      {argv:["node",target,pkg.sha256,String(pkg.payload.length),JSON.stringify(runtimeFiles),
        JSON.stringify(options)],stdin,platform:"linux"},
      {log:s=>log.push(s)},()=>({unref(){}}));
    if (log.includes("PB_READY")) { onReady(); stdin.emit("data",pkg.payload); }
    return log.at(-1);
  }
  return {state,dir,home,before,run};
}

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
