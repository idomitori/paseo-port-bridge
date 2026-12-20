import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preference } from "../server/preference.ts";
import { once } from "node:events";
import { createServer } from "node:net";
import { checkDestination, listenerDetails, parseDetails, parseListeners } from "../server/listeners.ts";
import { editRules } from "../shared/actions.ts";
import { Connections } from "../client/connections.ts";
import { portNumber, validate } from "../shared/routes.ts";

const rule = { source: "srv_linux", port: 18080, mapped: 18080, auto: true };
const route = { ...rule, destination: "srv_win" };
test("reads legacy auto route and persists new list per destination", async t => {
  const dir = await mkdtemp(join(tmpdir(), "ports-prefs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = preference("srv_win", dir);
  assert.deepEqual(await file.read(), []);
  const path = join(dir, ".relay-ports-srv_win.json");
  await writeFile(path, JSON.stringify({ local: "srv_win", target: "srv_linux", port: 18080 }));
  assert.deepEqual(await file.read(), [rule]);
  const list = [rule, { ...rule, mapped: 18081, auto: false }];
  await file.save(list);
  assert.deepEqual(await preference("srv_win", dir).read(), list);
  assert.deepEqual(await preference("srv_other", dir).read(), []);
  await assert.rejects(file.save([{ ...rule, source: "../bad" }]));
  await assert.rejects(file.save([{ ...rule, source: "srv_win" }]));
  await writeFile(path, '{"local":"srv_other","port":18080}');
  await assert.rejects(file.read());
  await file.save([]);
  assert.deepEqual(await file.read(), []);
});

test("local IPv4 listeners only; no established or non-loopback-only sockets", () => {
  assert.deepEqual(parseListeners([
    "0: 00000000:46A0 00000000:0000 0A",
    "1: 0100007F:1F90 00000000:0000 0A",
    "2: 0100007F:1F91 00000000:0000 01",
    "3: 0200007F:1F92 00000000:0000 0A",
  ].join("\n"), "linux"), [8080, 18080]);
  assert.deepEqual(parseListeners("TCP 0.0.0.0:80 0.0.0.0:0 LISTENING\r\n" +
    "TCP 127.0.0.1:80 0.0.0.0:0 LISTENING\r\nTCP 127.0.0.1:90 0.0.0.0:0 ESTABLISHED", "win32"), [80]);
});

test("source details distinguish hidden owners from missing listeners and restrict output to requested ports", () => {
  const linux = [
    'LISTEN 0 128 127.0.0.1:42 0.0.0.0:* users:(("node",pid=17,fd=6))',
    "LISTEN 0 128 0.0.0.0:80 0.0.0.0:* cgroup:/system.slice/example.service",
    "LISTEN 0 128 0.0.0.0:88 0.0.0.0:*",
    "LISTEN 0 128 *:89 *:* v6only:1",
    "LISTEN 0 128 *:90 *:* v6only:0",
    "LISTEN 0 128 10.1.1.1:91 0.0.0.0:*",
  ].join("\n");
  assert.deepEqual(parseDetails([42,80,88,89,91], "linux", linux), [
    {port:42,listening:true,process:"node"}, {port:80,listening:true,service:"example.service"},
    {port:88,listening:true}, {port:89,listening:false}, {port:91,listening:false},
  ]);
  assert.deepEqual(parseDetails([90], "linux", linux), [{port:90,listening:true}]);
  const win = "  TCP    127.0.0.1:80    0.0.0.0:0   LISTENING    321\r\n";
  assert.deepEqual(parseDetails([80],"win32",win,'"node.exe","321","Console","1","8,200 K"'),
    [{port:80,listening:true,process:"node.exe"}]);
  assert.deepEqual(parseDetails([80],"win32",win), [{port:80,listening:true}]);
  assert.deepEqual(parseDetails([80,81],"darwin","p9\ncApp\nn*:80\np10\nn127.0.0.1:81"),
    [{port:80,listening:true,process:"App"},{port:81,listening:true}]);
});

test("destination preflight sees a real occupied loopback port and allows it after close",
  {skip: !["linux","darwin","win32"].includes(process.platform)}, async t => {
  const listener = createServer();
  t.after(() => { if (listener.listening) listener.close(); });
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const {port} = listener.address();
  assert.equal((await listenerDetails([port]))[0].listening,true);
  await assert.rejects(checkDestination(port), new RegExp("Port " + port + " is in use"));
  await new Promise(resolve => listener.close(resolve));
  await checkDestination(port);
  assert.equal((await listenerDetails([port]))[0].listening,false);
});

test("macOS lsof names: numeric IPv4, wildcard, deduplication and invalid ports", () => {
  const raw = ["p17", "n*:4200", "n127.0.0.1:8080", "n192.168.1.1:3000", "n*:4200",
    "n[::1]:4000", "n*:0", "n*:65536", "n0.0.0.0:80", "n127.0.0.1:5000->127.0.0.1:6000"];
  assert.deepEqual(parseListeners(raw.join("\n"), "darwin"), [80, 4200, 8080]);
});

test("manual input allows all valid ports; invalid or repeated destination rejected", () => {
  for (const n of ["", "0", "65536", "1.5", "-80", "1e2", "80abc"]) assert.equal(portNumber(n), 0);
  assert.equal(portNumber(" 65535 "), 65535);
  assert.equal(portNumber("1"), 1);
  assert.throws(() => validate("srv_win", [rule, rule]));
});

function setup() {
  const host = (id, platform, rules) => ({ id, platform, rules, active: [],
    announce: async () => true, revision: 0, owned: rules.map(r => r.mapped),
    async command(a) {
      const next = editRules(this.rules, a);
      registry.update(this, { revision: this.revision + 1, rules: next, active: [],
        owned: next.map(r => r.mapped), halt: a.op === "stop" ? a.mapped : undefined });
      if (a.op === "forward") registry.connect(registry.rows.get(id + ":" + a.mapped));
      return "{}";
    } });
  const local = host("srv_win", "win32", [rule]);
  const remote = host("srv_linux", "linux", []);
  const sessions = [];
  const registry = new Connections((local, remote, route) => {
    const session = {
      local, remote, route, active: false, stopped: false,
      async start() { this.active = true; },
      stop() { if (this.stopped) return; this.stopped = true; this.active = false; this.onStop(); },
    };
    sessions.push(session);
    return session;
  });
  return { registry, local, remote, sessions };
}

test("source scans are shared, ignore disconnected hosts and never imply tunnel state", async () => {
  const {registry:c,local,remote} = setup();
  local.rules = [rule,{...rule,mapped:18081,auto:false}];
  let release, count = 0;
  remote.inspectListeners = async ports => {
    count++;
    assert.deepEqual(ports, [18080]);
    return new Promise(resolve=>{ release=resolve; });
  };
  c.add(local); c.add(remote);
  c.refreshListeners(); c.refreshListeners();
  assert.equal(count,1);
  c.remove(remote);
  release([{port:18080,listening:false}]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok([...c.rows.values()].every(row=>row.listener===undefined));
  const next = {...remote, inspectListeners:async()=>[{port:18080,listening:true,process:"example"}]};
  c.add(next); c.refreshListeners();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(c.rows.size,2);
  assert.ok([...c.rows.values()].every(row=>row.listener.process==="example"));
  assert.equal(c.active(c.rows.get("srv_win:18081")),false);
  c.remove(next); c.remove(local);
});

for (const order of ["windows", "linux"]) test("restore only selected host, first: " + order, async () => {
  const { registry: c, local, remote, sessions } = setup();
  c.add({ ...remote, id: "srv_unrelated" });
  c.add(order === "windows" ? local : remote);
  assert.equal(sessions.length, 0);
  c.add(order === "windows" ? remote : local);
  assert.equal(sessions.length, 1);
  c.remove(remote);
  assert.ok(sessions[0].stopped);
  c.add({ ...remote });
  assert.equal(sessions.length, 2);
  c.remove(remote);
  const row = c.rows.get("srv_win:18080");
  assert.ok(row.tunnel.active);
  await c.change(row, "stop");
  assert.equal(local.rules[0].auto, false);
  c.add({ ...remote });
  assert.equal(sessions.length, 2);
});

test("retry backs off, stop cancels pending retry", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { registry: c, local, remote, sessions } = setup();
  c.add(local); c.add(remote);
  const row = c.rows.get("srv_win:18080");
  row.tunnel.stop();
  t.mock.timers.tick(1999);
  assert.equal(sessions.length, 1);
  t.mock.timers.tick(1);
  assert.equal(sessions.length, 2);
  row.tunnel.stop();
  await c.change(row, "stop");
  t.mock.timers.tick(60000);
  assert.equal(sessions.length, 2);
});

test("a ready subscription followed by a failed bind backs off until a stable listener", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const { registry: c, local, remote, sessions } = setup();
  c.add(local); c.add(remote);
  const row = c.rows.get("srv_win:18080");
  const notify = (active, halt) => c.update(local, { revision: ++revision, rules: local.rules,
    active: active ? [18080] : [], owned: [18080], halt });
  let revision = local.revision;
  for (const ms of [2000, 8000, 18000, 30000, 30000, 30000]) {
    const count = sessions.length;
    await row.starting;
    if (count === 4) {
      notify(true);
      t.mock.timers.tick(1000);
      notify(false,18080);
    } else row.tunnel.stop();
    assert.equal(row.retryAt - Date.now(),ms);
    notify(false);
    c.connect(row);
    t.mock.timers.tick(ms - 1);
    assert.equal(sessions.length,count);
    t.mock.timers.tick(1);
    assert.equal(sessions.length,count + 1);
  }
  notify(true);
  t.mock.timers.tick(30000);
  notify(false);
  row.tunnel.stop();
  assert.equal(row.retryAt - Date.now(),2000);
  await c.change(row,"stop");
  t.mock.timers.tick(60000);
  assert.equal(sessions.length,7);
});

test("independent rows, manual unknown port, reverse, remap, duplicate and delete", async () => {
  const { registry: c, local, remote, sessions } = setup();
  c.add(local); c.add(remote);
  assert.ok(await c.addRoute({ ...route, mapped: 18081, auto: false }));
  assert.ok(await c.addRoute({ source: local.id, port: 59999, mapped: 18082, destination: remote.id, auto: true }));
  assert.equal(sessions.length, 3);
  assert.equal(await c.addRoute(route), false);
  assert.equal(await c.addRoute({ ...route, source: local.id, destination: remote.id, mapped: 8888 }), false);
  await c.change(c.rows.get("srv_win:18081"), "delete");
  assert.equal(c.rows.size, 2);
  assert.ok(sessions[1].stopped && sessions[0].active && sessions[2].active);
  const row = c.rows.get("srv_win:18080");
  const applied = [];
  row.tunnel.configure = async mode => applied.push(mode);
  await c.setWindow(row, 64);
  assert.equal(local.rules[0].window, 64);
  await c.setWindow(row, "auto");
  assert.deepEqual(applied, [64, "auto"]);
  assert.equal(row.tunnel, sessions[0]);
  await c.change(row, "auto");
  assert.ok(row.tunnel.active);
  local.command = async () => { throw Error("disk"); };
  await c.change(row, "delete");
  assert.match(c.error, /disk/);
  assert.ok(row.tunnel.active);
});
