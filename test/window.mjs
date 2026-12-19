import assert from "node:assert/strict";
import test from "node:test";
import { SendWindow, AUTO_MAX } from "../shared/window.ts";
import { benchmark } from "../client/benchmark.ts";
import { Budget } from "../server/budget.ts";
import { validate } from "../shared/routes.ts";

test("Auto grows only on full windows, backs off on sustained delay and recovers", () => {
  let now = 0;
  const w = new SendWindow("auto", () => now);
  function round(ms, full = true) {
    const ids = Array.from({ length: full ? w.width : 1 }, () => w.take());
    now += ms;
    for (const id of ids.reverse()) assert(w.acknowledge(id));
    return w.width;
  }
  for (let i=0; i<32; i++) assert.equal(round(200, false), 16);
  assert.equal(round(200), 32);
  assert.equal(round(205), 64);
  assert.equal(round(205), AUTO_MAX);
  assert.equal(round(220), AUTO_MAX);
  assert.equal(round(600), 64);
  assert.equal(round(210), 64);
  assert.equal(round(210), 64);
  assert.equal(round(210), AUTO_MAX);
  for (let i=0; i<8; i++) round(900);
  assert.equal(w.width, 8);
});

test("reducing the window preserves outstanding data and fixed settings", () => {
  const w = new SendWindow(256);
  const ids = Array.from({length: 256}, () => w.take());
  w.configure(8);
  assert.equal(w.outstanding, 256);
  for (const id of ids.slice(1)) assert(w.acknowledge(id));
  assert.equal(w.available, false);
  assert(w.acknowledge(0));
  assert.equal(w.outstanding, 0);
  assert.equal(w.width, 8);
  w.configure("auto");
  assert.equal(w.width, 16);
  for (const window of [-1, 0, 257, 3.2, "64"]) {
    assert.throws(() => validate("srv_win", [{source:"srv_linux", port:80, mapped:3000, auto:true, window}]));
  }
});

test("extended test can run Auto first without reordering the results table", async () => {
  const calls = [];
  const metrics = await benchmark("", async (_, size, width, extended) => {
    if (extended) calls.push(width);
    return { ms: 1000, loadedMs: 200, peak: 64 };
  }, () => {}, true, true);
  assert.deepEqual(calls, ["auto",32,64,128,256]);
  assert.deepEqual(metrics.rates.map(r => r.width), [32,64,128,256,"auto"]);
  assert.ok(metrics.rates.every(r => r.kibPerSec === 32768));
});

test("budget releases blocked readers in FIFO order and skips closed sockets", async () => {
  const budget = new Budget(1);
  const order = [];
  function a() { if (budget.acquire(a)) order.push("a"); }
  function b() { if (budget.acquire(b)) order.push("b"); }
  function c() { if (budget.acquire(c)) order.push("c"); }
  a(); b(); c(); a(); budget.cancel(c);
  assert.deepEqual(order, ["a"]);
  budget.release(); await Promise.resolve();
  assert.deepEqual(order, ["a","b"]);
  budget.release(); await Promise.resolve();
  assert.deepEqual(order, ["a","b","a"]);
});
