import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, createConnection } from "node:net";
import { randomBytes } from "node:crypto";
import { endpoint } from "../server/endpoint.ts";
import { pipe } from "../client/pipe.ts";
import { frame, OPEN } from "../shared/wire.ts";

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
  const toLinux = pipe(key, remote.receive, local.receive, fail);
  const toWindows = pipe(key, local.receive, remote.receive, fail);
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
  const socket = createConnection({ port, host });
  socket.write("ready");
  const [reply] = await once(socket, "data");
  assert.equal(reply.toString(), "ready");
  const closed = once(socket, "close");
  local.stop();
  await closed;
  assert.equal(local.address(), null);
});
