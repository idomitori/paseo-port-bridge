import { test } from "node:test";
import assert from "node:assert/strict";
import { agentTools, registerAgents } from "../server/agents.ts";
import { displaySettings, inspectListeners, permissions } from "../shared/contracts.ts";

const context = { signal: new AbortController().signal,
  paseo:{hosts:{list:async()=>({self:{serverId:"srv_here"}})}} };

test("display preferences stay separate from agent access; listener lookups are bounded", () => {
  assert.notEqual(displaySettings.id, permissions.id);
  assert.deepEqual(displaySettings.schema.parse({}), {manualWindow:false});
  assert.deepEqual(displaySettings.schema.parse({manualWindow:true}), {manualWindow:true});
  for (const ports of [[],[0],[65536],Array(257).fill(80)])
    assert.equal(inspectListeners.input.safeParse({ports}).success,false);
});

test("SDK hook respects provider tool policy, history and background agents", async () => {
  let open;
  registerAgents({ registerSettings:()=>({}), addHook(name, fn) {
    assert.equal(name,"agent.open.before"); open=fn;
  } }, {});
  const request = {purpose:"interactive", background:false, tools:[],
    capabilities:{tools:true,disabledTools:["port_bridge_stop"]}};
  const tools = (await open({request})).tools;
  assert.equal(tools.length,8);
  assert.ok(!tools.some(t=>t.name==="port_bridge_stop"));
  for (const opts of [{purpose:"history"},{background:true},{capabilities:{tools:false}}])
    assert.equal(await open({request:{...request,...opts}}),undefined);
});

test("SDK tool inputs, runtime grants and default source identity", async () => {
  let access = permissions.schema.parse({}).access;
  const calls = [];
  const tools = agentTools({request:async q=>{calls.push(q);return "{}"}},async()=>access);
  const run = (op,input) => {
    const tool = tools.find(t=>t.name==="port_bridge_"+op);
    return tool.execute(tool.input.parse(input),context);
  };
  assert.equal(access,"read");
  await run("list",{});
  const args = { port:5173,destination:"srv_win" };
  assert.equal((await run("forward",args)).isError,true);
  assert.equal(calls.length,1);
  access="manage";
  assert.throws(()=>run("forward",{...args,port:65536}));
  assert.throws(()=>run("forward",{...args,destination:"Windows"}));
  await run("forward",args);
  assert.deepEqual(calls.at(-1),{...args,op:"forward",source:"srv_here",mapped:5173});
  access="off";
  assert.equal((await run("discover",{})).isError,true);
  assert.equal(calls.length,2);
});
