import { test } from "node:test";
import assert from "node:assert/strict";
import { Coordinator } from "../server/coordinator.ts";
import { Connections } from "../client/connections.ts";

const source = "srv_linux", destination = "srv_windows";
const forward = { op:"forward", source, destination, port:5173, mapped:8080 };
const signal = new AbortController().signal;
const slot = destination + ":8080";
const store = () => ({
  rules:[], async read() { return structuredClone(this.rules); },
  async save(next) { this.rules = structuredClone(next); },
});

async function setup({ fail = false } = {}) {
  const saved = store();
  const sockets = new Map();
  const hub = new Coordinator(p => sockets.delete(p), async (from,to) => {
    const owner = sockets.get(from);
    assert.ok(owner);
    return {
      commit() {
        if (sockets.get(from) !== owner) return false;
        sockets.delete(from);
        sockets.set(to,owner);
        return true;
      },
      cancel() {},
    };
  });
  await hub.load(saved);
  const started = [];
  function desktop(id) {
    const c = new Connections((local, remote, route) => ({
      route, active:false, stopped:false, async configure() {},
      async start() {
        started.push(id);
        if (fail) { this.status = "EADDRINUSE"; this.stop(); return; }
        assert.ok(hub.binding(id, route.mapped, remote.id, route.port));
        assert.ok(!sockets.has(route.mapped));
        sockets.set(route.mapped, id);
        this.active = true;
        hub.listening(route.mapped, true);
      },
      stop() {
        if (this.stopped) return;
        this.active = false;
        this.stopped = true;
        this.onStop();
        if (sockets.get(route.mapped) === id) {
          sockets.delete(route.mapped);
          hub.listening(route.mapped, false);
        }
      },
    }));
    const state = hub.join(id, async event => {
      if (event.type === "state") c.update(local, event);
      else await c.job(local, event);
    });
    const local = { ...state, id:destination, label:"Windows", platform:"win32",
      announce:async ids => hub.peers(id,ids),
      respond:async (...args) => hub.reply(id,...args),
      command:a=>hub.command(a,saved,signal) };
    const remote = { id:source, rules:[], owned:[], active:[], announce:async()=>{},
      discover:async()=>[5173] };
    c.add(local);
    c.add(remote);
    return { c, local, remote };
  }
  return { hub, saved, sockets, started, desktop };
}

test("reject occupied mapped port before saving; do not reject the forward's own listener", async () => {
  const { hub, desktop, started, saved } = await setup();
  desktop("A");
  let checks = 0;
  const occupied = async port => {
    checks++;
    assert.equal(port, forward.mapped);
    throw Error("Port in use");
  };
  await assert.rejects(hub.command(forward, saved, signal, occupied), /in use/);
  assert.deepEqual(saved.rules, []);
  assert.deepEqual(started, []);
  await hub.command(forward, saved, signal, async () => {});
  await hub.command(forward, saved, signal, occupied);
  assert.equal(checks, 1);
  assert.deepEqual(started, ["A"]);
});

test("live remap from a second Desktop retains the owner, manual state and transfer window", async () => {
  const { hub, desktop, started, sockets, saved } = await setup();
  const a = desktop("A"), b = desktop("B");
  await a.c.execute({ ...forward, auto:false, window:64 });
  const tunnel = a.c.rows.get(slot).tunnel;
  assert.ok(await b.c.remap(b.c.rows.get(slot),8181));
  assert.deepEqual(started,["A"]);
  assert.deepEqual([...sockets],[[8181,"A"]]);
  assert.deepEqual(saved.rules,[{source,port:5173,mapped:8181,auto:false,window:64}]);
  for (const { c } of [a,b]) {
    assert.equal(c.rows.has(slot),false);
    assert.equal(c.active(c.rows.get(destination+":8181")),true);
  }
  assert.equal(a.c.rows.get(destination+":8181").tunnel,tunnel);
  assert.equal(tunnel.route.mapped,8181);
  await assert.rejects(hub.command({...forward,op:"remap",newMapped:8000},saved,signal),/not found/);
  assert.ok(await b.c.change(b.c.rows.get(destination+":8181"),"stop"));
  assert.equal(sockets.size,0);
  assert.ok(await a.c.remap(a.c.rows.get(destination+":8181"),8080));
  assert.equal(a.c.active(a.c.rows.get(slot)),false);
  assert.deepEqual(started,["A"]);
});

test("remap checks only the replacement port and rejects stale, invalid and conflicting edits", async () => {
  const { hub, desktop, saved, sockets } = await setup();
  desktop("A");
  await hub.command(forward,saved,signal);
  await hub.command({...forward,mapped:8081},saved,signal);
  const old = structuredClone(saved.rules);
  const move = {...forward,op:"remap",newMapped:9000};
  for (const newMapped of [undefined,8080,8081,0,65536,1.5])
    await assert.rejects(hub.command({...move,newMapped},saved,signal),/destination port/);
  await assert.rejects(hub.command({...move,port:1234},saved,signal),/another forward/);
  await assert.rejects(hub.command(move,saved,signal,async port=>{
    assert.equal(port,9000);
    throw Error("Port in use");
  }),/in use/);
  assert.deepEqual(saved.rules,old);
  assert.deepEqual([...sockets.keys()],[8080,8081]);
});

test("two windows: one owner, real state on both, retries are idempotent and owner hands off", async () => {
  const { hub, desktop, started, sockets, saved } = await setup();
  const a = desktop("A"), b = desktop("B");
  const result = JSON.parse(await hub.request(forward,signal));
  assert.equal(result.address, "127.0.0.1:8080");
  assert.equal(result.active,true);
  await b.c.execute(forward);
  assert.deepEqual(started, ["A"]);
  assert.ok(b.c.active(b.c.rows.get(slot)));
  assert.equal(b.c.rows.get(slot).tunnel,undefined);
  assert.ok(!hub.binding("B",8080,source,5173));
  a.c.remove(a.remote);
  assert.deepEqual(started, ["A","B"]);
  assert.equal(sockets.get(8080),"B");
  a.c.add(a.remote);
  assert.deepEqual(started, ["A","B"]);
  await a.c.change(a.c.rows.get(slot),"stop");
  assert.equal(sockets.size,0);
  assert.equal(saved.rules[0].auto,false);
  assert.ok(!b.c.active(b.c.rows.get(slot)));
  await a.c.change(a.c.rows.get(slot),"start");
  assert.equal(sockets.get(8080),"B");
  assert.equal(saved.rules[0].auto,false);
  await a.c.change(a.c.rows.get(slot),"delete");
  assert.equal(a.c.rows.size+b.c.rows.size,0);
  assert.equal(sockets.size,0);
  assert.deepEqual(saved.rules,[]);
});

test("presence heals a missed join and leave, without starting stopped rules", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const { presenceSender } = await import("../client/connections.ts");
  const { hub, desktop, sockets, started } = await setup();
  const a = desktop("A"), b = desktop("B");
  await a.c.execute(forward);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  let drop = true;
  const sender = presenceSender(async ids => {
    if (drop) { drop = false; throw Error("offline"); }
    hub.peers("A", ids);
    return true;
  });
  a.local.announce = sender.announce;
  a.c.remove(a.remote);
  await flush();
  assert.ok(sender.retrying);
  t.mock.timers.tick(2000); await flush();
  assert.equal(sockets.get(8080), "B");
  assert.equal(sender.retrying, false);
  hub.leave("B");
  drop = true;
  a.c.add(a.remote); await flush();
  assert.equal(sockets.size, 0);
  t.mock.timers.tick(2000); await flush();
  assert.equal(sockets.get(8080), "A");
  await a.c.execute({...forward,op:"stop"});
  drop = true;
  a.c.remove(a.remote); await flush();
  a.c.add(a.remote); await flush();
  t.mock.timers.tick(60000); await flush();
  assert.deepEqual(started, ["A","B","A"]);
  assert.equal(sockets.size, 0);
  sender.dispose();
});

test("presence coalesces changes and cancels retries on disposal", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const { presenceSender } = await import("../client/connections.ts");
  const calls = [];
  const sender = presenceSender(async ids => { calls.push(ids); throw Error("offline"); });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  sender.announce(["A"]); sender.announce(["B"]); sender.announce(["C"]);
  await flush();
  t.mock.timers.tick(1999); await flush();
  assert.deepEqual(calls, [["A"],["C"]]);
  t.mock.timers.tick(1); await flush();
  assert.deepEqual(calls.at(-1), ["C"]);
  sender.dispose();
  t.mock.timers.tick(60000); await flush();
  assert.equal(calls.length, 3);
});

test("no success on listener failure; preserve manual route, reject stale source and overlapping edits", async () => {
  const { desktop, saved, sockets } = await setup({fail:true});
  const { c } = desktop("A");
  const p = c.execute({...forward,auto:false});
  await assert.rejects(c.execute({...forward,op:"remove"}),/in progress/);
  await assert.rejects(p,/EADDRINUSE/);
  assert.equal(sockets.size,0);
  assert.equal(saved.rules.length,1);
  await assert.rejects(c.execute({...forward,op:"remove",port:9999}),/another forward/);
  saved.rules[0].auto=true;
  await assert.rejects(c.execute({...forward,op:"stop"}),/on disk/);
});

test("manual start, auto off without stopping, listener failover on Desktop loss", async () => {
  const { hub, desktop, sockets, started } = await setup();
  const a = desktop("A"), b = desktop("B");
  const cmd = q => a.c.execute({ ...forward,...q });
  await cmd({auto:false});
  const row = b.c.rows.get(slot);
  await b.c.change(row,"auto");
  await b.c.change(row,"auto");
  assert.equal(sockets.get(8080),"A");
  await b.c.change(row,"auto");
  hub.leave("A");
  assert.deepEqual(started,["A","B"]);
  assert.equal(sockets.get(8080),"B");
  const info = JSON.parse(await hub.request({op:"list"},signal));
  assert.equal(info.forwards[0].active,true);
  const ports = JSON.parse(await hub.request({op:"discover",source},signal));
  assert.deepEqual(ports.ports,[5173]);
});

test("ignore stale, wrong-owner and duplicate replies; reject disconnect, cancel and timeout", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const hub = new Coordinator(()=>{});
  let job;
  hub.join("A",async e=>{if(e.type==="job")job=e});
  const query = {op:"list"};
  const first = hub.request(query,signal);
  assert.equal(hub.reply("B",job.id,"bad"),false);
  assert.equal(hub.reply("A",job.id,"ok"),true);
  assert.equal(hub.reply("A",job.id,"again"),false);
  assert.equal(await first,"ok");
  const aborted = new AbortController();
  const second = hub.request(query,aborted.signal);
  aborted.abort();
  await assert.rejects(second,/canceled/);
  const third = hub.request(query,signal);
  t.mock.timers.tick(26000);
  await assert.rejects(third,/timed out/);
  const fourth = hub.request(query,signal);
  hub.leave("A");
  await assert.rejects(fourth,/disconnected/);
  assert.throws(()=>hub.request(query,signal),/No connected/);
});
