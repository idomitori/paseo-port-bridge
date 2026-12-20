import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, createConnection } from "node:net";
import { randomBytes } from "node:crypto";
import { Coordinator } from "../server/coordinator.ts";
import { endpoint } from "../server/endpoint.ts";
import { pipe } from "../client/pipe.ts";
import { diagnostics } from "../server/diagnostics.ts";
import { benchmark } from "../client/benchmark.ts";
import { setTimeout as delay } from "node:timers/promises";
import { SendWindow, MAX_WINDOW, WINDOWS, blocks } from "../shared/window.ts";
import { ACK, DATA, PROBE, frame, OPEN, OPEN_DATA, parse } from "../shared/wire.ts";

const host = "127.0.0.1";
test("loopback bridge: parallel binary echo, half-close, key, cleanup", { timeout: 8000 }, async t => {
  const echo = createServer({ allowHalfOpen: true }, s => s.pipe(s));
  echo.listen(0, host);
  await once(echo, "listening");
  const key = randomBytes(16);
  const errors = [];
  const fail = e => errors.push(e);
  // Only Paseo RPC/subscription transport is simulated.
  const local = endpoint("listen", key, async b => toLinux(structuredClone(b)), 0);
  const remote = endpoint("connect", key, async b => toWindows(structuredClone(b)), echo.address().port);
  const inFlight = new Map();
  let peak = 0, reordered = false;
  function jitter(receive, direction) {
    return async bytes => {
      const { id, seq, op } = parse(key, bytes);
      if (op !== DATA) return receive(bytes);
      const stream = direction + id;
      const active = inFlight.get(stream) ?? new Set();
      inFlight.set(stream, active);
      active.add(seq);
      peak = Math.max(peak, active.size);
      if (seq % 2 === 0) await delay(4);
      if (seq % 2 === 1 && active.has(seq - 1)) reordered = true;
      const result = await receive(bytes);
      active.delete(seq);
      return result;
    };
  }
  const toLinux = pipe(key, jitter(remote.receive, "up"), local.receive, fail);
  const toWindows = pipe(key, jitter(local.receive, "down"), remote.receive, fail);
  t.after(() => { local.stop(); remote.stop(); echo.close(); });
  await remote.start();
  await local.start();
  const { port, address } = local.address();
  assert.equal(address, host);
  await assert.rejects(remote.receive(frame(randomBytes(16), OPEN, 1)), /Invalid session/);
  const busy = endpoint("listen", key, async () => {}, port);
  await assert.rejects(busy.start(), { code: "EADDRINUSE" });
  await Promise.all([1, 1500, 65537, 1024 * 1024].map(async size => {
    const input = randomBytes(size);
    const socket = createConnection({ port, host });
    const chunks = [];
    socket.on("data", chunk => chunks.push(chunk));
    socket.end(input);
    await once(socket, "end");
    assert.deepEqual(Buffer.concat(chunks), input);
  }));
  assert.deepEqual(errors, []);
  assert.ok(reordered);
  assert.ok(peak > 1 && peak <= MAX_WINDOW);
  const socket = createConnection({ port, host });
  socket.write("ready");
  const [reply] = await once(socket, "data");
  assert.equal(reply.toString(), "ready");
  await assert.rejects(local.prepareMove(echo.address().port), { code: "EADDRINUSE" });
  assert.equal(local.address().port, port);
  const move = await local.prepareMove(0);
  assert.equal(move.commit(), true);
  move.cancel(); // coordinator cleanup must not close a committed listener
  assert.notEqual(local.address().port, port);
  const next = createConnection({ port:local.address().port, host });
  for (const s of [socket,next]) {
    s.write("still connected");
    assert.equal((await once(s,"data"))[0].toString(),"still connected");
  }
  next.destroy();
  const closed = once(socket, "close");
  local.stop();
  await closed;
  assert.equal(local.address(), null);
});

test("failed settings save releases the candidate but keeps the original listener", { timeout:5000 }, async t => {
  const make = port => endpoint("listen", randomBytes(16), async () => {}, port);
  const listener = make(0), spare = make(0);
  t.after(() => { listener.stop(); spare.stop(); });
  await listener.start();
  await spare.start();
  const mapped = listener.address().port, newMapped = spare.address().port;
  spare.stop();
  const rule = { source:"srv_linux", port:5173, mapped, auto:true };
  const signal = new AbortController().signal;
  const command = { op:"remap", destination:"srv_win", ...rule, newMapped };
  const hub = new Coordinator(() => listener.stop(), async (from,to) => {
    assert.equal(from,mapped);
    return listener.prepareMove(to);
  });
  const store = { read:async()=>[rule], save:async()=>{
    assert.equal(listener.address().port,mapped);
    await assert.rejects(make(newMapped).start(), {code:"EADDRINUSE"});
    await assert.rejects(hub.command(command,store,signal),/in progress/);
    throw Error("Disk full");
  }};
  await hub.load(store);
  hub.join("owner",async()=>{});
  hub.peers("owner",[rule.source]);
  hub.listening(mapped,true);
  await assert.rejects(hub.command(command,store,signal),/Disk full/);
  assert.equal(listener.address().port,mapped);
  assert.deepEqual(hub.join("observer",async()=>{}).active,[mapped]);
  const reclaimed = make(newMapped);
  t.after(()=>reclaimed.stop());
  await reclaimed.start();
});

test("immediate stop or abort settles bind and releases the port", { timeout: 2000 }, async () => {
  const make = port => endpoint("listen", randomBytes(16), async () => {}, port);
  const initial = make(0);
  await initial.start();
  const { port } = initial.address();
  initial.stop();
  for (const mode of ["stop", "abort", "already aborted"]) {
    const e = make(port), controller = new AbortController();
    if (mode === "already aborted") controller.abort();
    const pending = e.start(controller.signal);
    if (mode === "stop") { e.stop(); e.stop(); } else controller.abort();
    await assert.rejects(pending, /canceled/);
    assert.equal(e.address(), null);
    await assert.rejects(e.start(), /canceled/);
    const next = make(port);
    await next.start();
    next.stop();
  }
});

test("first payload travels with OPEN; server-first connection opens without data", { timeout: 3000 }, async t => {
  const key = randomBytes(16);
  const frames = [];
  const local = endpoint("listen", key, async b => frames.push(parse(key, b)), 0);
  await local.start();
  t.after(() => local.stop());
  const port = local.address().port;
  const first = createConnection({ port, host });
  first.write("GET /");
  const second = createConnection({ port, host });
  t.after(() => { first.destroy(); second.destroy(); });
  await once(second, "connect");
  await delay(50);
  assert.equal(frames.length, 2);
  assert.equal(frames[0].op, OPEN_DATA);
  assert.equal(Buffer.from(frames[0].data).toString(), "GET /");
  assert.equal(frames[1].op, OPEN);
});

test("benchmark in both directions: no TCP or traffic counters", async t => {
  const key = randomBytes(16);
  const errors = [];
  let counted = 0;
  const observe = () => counted++;
  const fail = e => errors.push(e);
  const a = endpoint("connect", key, async b => ab(b));
  const b = endpoint("listen", key, async b => ba(b), 0);
  const ab = pipe(key, b.receive, a.receive, fail, observe);
  const ba = pipe(key, a.receive, b.receive, fail, observe);
  t.after(() => { a.stop(); b.stop(); });
  for (const sender of [a, b]) {
    const sizes = [];
    const metrics = await benchmark(key.toString("hex"), async (hex, size, width) => {
      sender.checkSession(hex);
      sizes.push([size, width]);
      return sender.sample(size, width);
    }, () => {});
    assert.deepEqual(sizes, [...Array(5).fill([32, 1]), ...WINDOWS.map(w => [65536, w])]);
    assert.ok(metrics.rates.every(m => m.kibPerSec > 0));
    assert.throws(() => sender.checkSession("wrong"), /Session changed/);
  }
  const extended = await benchmark("", (_, size, width, full) => a.sample(size, width, full), () => {}, true);
  assert.deepEqual(extended.rates.map(r => r.width), [32,64,128,256,"auto"]);
  assert.equal(extended.rates[3].peak, 256);
  assert.ok(extended.rates[4].peak >= 16);
  assert.equal(counted, 0);
  assert.deepEqual(errors, []);
});

test("median and throughput exclude control RPC and small packets", async () => {
  const ms = [500, 300, 100, 400, 200];
  const result = await benchmark("", async () => ({ ms: ms.shift() ?? 125, loadedMs: 0, peak: 0 }), () => {});
  assert.equal(result.ackMs, 300);
  assert.deepEqual(result.rates, WINDOWS.map(width => ({ width, kibPerSec: blocks(width) * 512, loadedMs: 0, peak: 0 })));
});

test("timeout, late ACK, concurrent run and stop", async () => {
  const probe = diagnostics(randomBytes(16), async () => {}, 30);
  await assert.rejects(probe.sample(32), /timeout/);
  const next = probe.sample(32);
  probe.receive(PROBE + 1, ACK, 0);
  await assert.rejects(probe.sample(32), /already running/);
  probe.stop();
  await assert.rejects(next, /stopped/);
});

test("ACK gaps, duplicates and invalid ACKs never inflate credit", () => {
  const w = new SendWindow(4);
  for (let i = 0; i < 4; i++) assert.equal(w.take(), i);
  assert.equal(w.acknowledge(2), true);
  assert.equal(w.acknowledge(2), false);
  assert.equal(w.acknowledge(4), false);
  assert.throws(() => w.take(), /full/);
  w.acknowledge(0);
  assert.equal(w.take(), 4);
  assert.equal(w.available, false);
  w.acknowledge(1);
  assert.equal(w.take(), 5);
  assert.equal(w.take(), 6);
  assert.equal(w.available, false);
});

test("each benchmark fills but never exceeds its chosen window", async () => {
  const key = randomBytes(16);
  for (const width of WINDOWS) {
    let count = 0, active = 0, peak = 0;
    const probe = diagnostics(key, async bytes => {
      const { id, seq, data } = parse(key, bytes);
      assert.equal(data.length, 65536);
      count++;
      peak = Math.max(peak, ++active);
      await delay(seq % 2 ? 1 : 3);
      active--;
      probe.receive(id, ACK, seq);
    });
    await probe.sample(65536, width);
    assert.equal(count, blocks(width));
    assert.equal(peak, width);
    assert.equal(active, 0);
  }
});
