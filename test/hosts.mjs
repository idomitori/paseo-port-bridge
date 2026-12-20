import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, realpathSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { distribution } from "../server/distribution.ts";
import { runtimeFiles } from "../shared/distribution.ts";
import { inventory, checkConfig } from "../client/inventory.ts";
import { minimum, install } from "../client/install.ts";
import { receiver } from "../client/receiver.ts";

const source = "srv_source", target = "srv_target";
test("app host list includes missing and offline hosts, only a live bridge is ready", () => {
  const known = ["online", "online", "offline", "connecting"].map((status,i) =>
    ({ status, serverId: "srv_" + i, label: "same" }));
  const live = new Map([["srv_0", {id:"srv_0"}], ["srv_2", {id:"srv_2"}], [source,{id:source}]]);
  const rows = inventory(known, live, new Map([["srv_1","Not installed"]]));
  assert.deepEqual(rows.map(h => h.status), ["Ready","Not installed","Offline","Connecting","Ready"]);
  assert.deepEqual(rows.filter(h => h.ready).map(h => h.id), ["srv_0", source]);
  assert.equal(checkConfig({pluginsEnabled:false}), "Plugins disabled");
  assert.equal(checkConfig({pluginsEnabled:true}), "Not installed");
  const config = enabled => ({ pluginsEnabled:true, plugins:{"port-bridge":{enabled}} });
  assert.equal(checkConfig(config(false)), "Plugin disabled");
  assert.equal(checkConfig(config(true)), "Installed · not ready");
});

test("installation rechecks daemon identity and current configuration before opening a terminal", async () => {
  const pkg = await distribution(source, ".");
  let creates = 0;
  const api = { terminals:{create:() => creates++}, hosts:{list:async () => ({self:{serverId:target}})},
    config:{get:async () => ({config:{pluginsEnabled:true,plugins:{"port-bridge":{}}}})} };
  await assert.rejects(install(api, target, "w", pkg), /status changed/);
  await assert.rejects(install(api, "srv_other", "w", pkg), /status changed/);
  await assert.rejects(install(api, source, "w", pkg), /Invalid/);
  assert.equal(creates, 0);
});

test("receiver refuses wrong daemon, prototype, duplicate and corrupted package; installs only runtime files", async t => {
  const pkg = await distribution(source, ".");
  // macOS can expose TMPDIR via /var -> /private/var. The receiver
  // intentionally refuses noncanonical installation directories.
  const home = realpathSync(mkdtempSync(join(tmpdir(), "bridge-home-")));
  t.after(() => rmSync(home, { recursive:true, force:true }));
  const calls = [];
  const require = createRequire(import.meta.url);
  // Run the fixed receiver with a fake CLI and a real isolated home. Never contact Paseo.
  function run({id=target, existing, data=pkg.payload} = {}) {
    const stdin = Object.assign(new EventEmitter(), {setRawMode(){},setEncoding(){},pause(){}});
    const messages = [];
    let item = existing && {id:existing};
    const execFileSync = (exe, args) => {
      const command = args.slice(0,2).join(" ");
      calls.push(command);
      if (args[0] === "status") return JSON.stringify({serverId:id,daemonVersion:minimum});
      if (command === "plugin ls") return JSON.stringify(item ? [item] : []);
      if (command === "plugin install") item = {id:"port-bridge", path:join(home,args[2]), status:"running"};
      return JSON.stringify(item);
    };
    const load = name => name === "node:os" ? {homedir:()=>home} :
      name === "node:child_process" ? {execFileSync} : require(name);
    new Function("require","process","console","setTimeout",receiver)(load,
      {pid:process.pid,argv:["node",target,pkg.sha256,String(data.length),JSON.stringify(runtimeFiles),
        JSON.stringify({mode:"install",version:pkg.version,profile:"runtime",minimum})],stdin,platform:"linux"},
      {log:s=>messages.push(s)}, () => ({unref(){}}));
    stdin.emit("data", data);
    return messages.at(-1);
  }
  assert.equal(run({id:"srv_elsewhere"}),"PB_RESULT:wrong-host");
  for (const existing of ["port-bridge","relay-ports-poc"])
    assert.equal(run({existing}),"PB_RESULT:exists");
  assert.equal(run({data:"AAAA"}),"PB_RESULT:checksum");
  assert.deepEqual(readdirSync(home),[]);
  assert.ok(!calls.includes("plugin install"));
  assert.equal(run(),"PB_RESULT:ok");
  assert.deepEqual(calls.slice(-3),["plugin install","plugin reload","plugin ls"]);
  const dirs = readdirSync(home);
  assert.equal(dirs.length,1);
  const copy = await distribution(target,join(home,dirs[0]));
  assert.equal(copy.sha256,pkg.sha256);
});

test("temporary terminal is closed on failed preflight; no payload sent", async () => {
  const pkg = await distribution(source, ".");
  let closed = false;
  const api = {hosts:{list:async () => ({self:{serverId:target}})},
    config:{get:async () => ({config:{pluginsEnabled:true}})},
    terminals:{create:async () => ({
      capture:async () => ({lines:["PB_RESULT:exists"]}), write:()=>assert.fail(),
      kill:async () => { closed = true; },
    })}};
  await assert.rejects(install(api, target, "w", pkg), /already configured/);
  assert.equal(closed,true);
});
