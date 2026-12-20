import { test } from "node:test";
import assert from "node:assert/strict";
import { MobileController } from "../client/mobile.ts";
import { editRules } from "../shared/actions.ts";

const source = "srv_linux", destination = "srv_windows";
const route = { source, destination, port: 5173, mapped: 8100, auto: true };
const hosts = [{id: source, label: "Dev", platform: "linux"}, {id: destination, label: "PC", platform: "win32"}];
const snapshot = () => ({ hosts, forwards: [{route, active:true, listener:{listening:false}, stats:{count:2,down:1024,up:9}}] });
const flush = () => new Promise(resolve => setImmediate(resolve));

test("mobile is a controller only: discovery, forward, stop, manual start, configure, delete", async t => {
  const commands = [];
  let rules = [], active = false;
  const phone = new MobileController({
    overview: async () => ({hosts, forwards:rules.map(r=>({route:{destination,...r},active}))}),
    discover: async id => { assert.equal(id,source); return [5173]; },
    async command(a) {
      commands.push(a);
      rules = editRules(rules,a);
      if (["stop","remove"].includes(a.op)) active=false;
      if (["start","forward"].includes(a.op)) active=true;
      return true;
    }
  });
  t.after(()=>phone.pause());
  phone.resume(()=>{});
  await flush();
  assert.equal(phone.status,"ready");
  assert.equal(phone.connect,undefined);
  assert.equal(phone.announce,undefined);
  const dev = phone.hosts.get(source);
  assert.deepEqual(await dev.discover(),[5173]);
  assert.ok(await phone.addRoute(route));
  const row = () => phone.rows.get(destination + ":8100");
  assert.equal(phone.active(row()),true);
  assert.equal(row().tunnel,undefined);
  assert.equal(phone.hosts.get(source),dev);
  assert.ok(await phone.change(row(),"stop"));
  assert.equal(phone.active(row()),false);
  assert.equal(row().route.auto,false);
  assert.ok(await phone.change(row(),"start"));
  assert.ok(await phone.change(row(),"auto"));
  assert.equal(row().route.auto,true);
  assert.ok(await phone.setWindow(row(),64));
  assert.equal(row().route.window,64);
  assert.ok(await phone.remap(row(),8181));
  assert.equal(row(),undefined);
  const moved = phone.rows.get(destination+":8181");
  assert.equal(phone.active(moved),true);
  assert.equal(moved.route.window,64);
  assert.ok(await phone.change(moved,"delete"));
  assert.equal(phone.rows.size,0);
  assert.deepEqual(commands.map(a=>a.op),["forward","stop","start","configure","configure","remap","remove"]);
  assert.equal(commands.at(-2).newMapped,8181);
  assert.ok(commands.every(a=>a.port===5173 && a.mapped===(a.op==="remove"?8181:8100) &&
    a.destination===destination && a.source===source));
});

test("pause discards stale snapshots, clears state and stops background polling", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  let reads = 0, release;
  const phone = new MobileController({ overview:async () => {
    if (++reads===1) return new Promise(resolve=>{release=resolve;});
    if (reads===3) throw Error("offline");
    return snapshot();
  }});
  phone.resume(()=>{});
  phone.pause();
  phone.resume(()=>{});
  await flush();
  release({hosts:[],forwards:[]});
  await flush();
  assert.equal(phone.rows.size,1);
  const row = phone.rows.values().next().value;
  assert.equal(row.remote.stats.count,2);
  assert.equal(row.listener.listening,false);
  assert.ok(phone.active(row));
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(phone.status,"offline");
  assert.equal(phone.rows.size + phone.hosts.size,0);
  t.mock.timers.tick(10000);
  await flush();
  assert.equal(phone.status,"ready");
  phone.pause();
  t.mock.timers.tick(60000);
  assert.equal(reads,4);
  assert.equal(phone.rows.size,0);
});

test("a stale poll cannot undo a write, and a lost reply is never replayed", async t => {
  let reads=0, writes=0, release;
  const phone = new MobileController({
    overview:async()=>{
      if (++reads===2) return new Promise(resolve=>{release=resolve;});
      return reads===1 ? snapshot() : {hosts,forwards:[]};
    },
    command:async()=>{writes++;throw Error("reply lost");}
  });
  t.after(()=>phone.pause());
  phone.resume(()=>{});
  await flush();
  const poll = phone.refresh();
  const row = phone.rows.values().next().value;
  const result = phone.change(row,"delete");
  assert.equal(await phone.change(row,"delete"),false);
  assert.equal(await result,false);
  assert.match(phone.error,/reply lost/);
  release(snapshot());
  await poll;
  assert.equal(phone.rows.size,0);
  assert.equal(writes,1);
});
