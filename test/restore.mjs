import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preference } from "../server/preference.ts";
import { Connections } from "../client/connections.ts";

test("Windows preference is scoped, fails closed, survives reload and can be disabled", async t => {
  const dir = await mkdtemp(join(tmpdir(), "ports-prefs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = preference("srv_win", dir);
  assert.equal(await file.read(), null);
  await file.save("srv_linux");
  assert.equal(await preference("srv_win", dir).read(), "srv_linux");
  assert.equal(await preference("srv_other", dir).read(), null);
  await assert.rejects(file.save("../bad"));
  await assert.rejects(file.save("srv_win"));
  await writeFile(join(dir, ".relay-ports-srv_win.json"), '{"local":"srv_other","port":18080}');
  await assert.rejects(file.read());
  await file.save(null);
  assert.equal(await file.read(), null);
});

function setup() {
  const local = { id: "srv_win", platform: "win32", target: "srv_linux", save: async () => true };
  const remote = { id: "srv_linux", platform: "linux" };
  const sessions = [];
  const registry = new Connections((local, remote) => {
    const session = {
      local, remote, active: false, stopped: false,
      async start() { this.active = true; },
      stop() { if (this.stopped) return; this.stopped = true; this.active = false; this.onStop(); },
    };
    sessions.push(session);
    return session;
  });
  return { registry, local, remote, sessions };
}

for (const order of ["windows", "linux"]) test("restore only the selected host, first: " + order, async () => {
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
  c.remove(remote); // stale cleanup must not close replacement
  assert.ok(c.tunnel.active);
  await c.stop();
  assert.equal(local.target, null);
  c.add({ ...remote });
  assert.equal(sessions.length, 2);
});

test("retry backs off, stop cancels pending retry", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { registry: c, local, remote, sessions } = setup();
  c.add(local); c.add(remote);
  c.tunnel.stop();
  t.mock.timers.tick(1999);
  assert.equal(sessions.length, 1);
  t.mock.timers.tick(1);
  assert.equal(sessions.length, 2);
  c.tunnel.stop();
  await c.stop();
  t.mock.timers.tick(60000);
  assert.equal(sessions.length, 2);
});

test("disabling auto leaves an active tunnel open until stopped", async () => {
  const { registry: c, local, remote, sessions } = setup();
  c.add(local); c.add(remote);
  await c.setAuto(local, null);
  assert.ok(c.tunnel.active);
  c.remove(remote); c.add(remote);
  assert.equal(sessions.length, 1);
  await c.setAuto(local, remote.id);
  assert.equal(sessions.length, 2);
  local.save = async () => { throw Error("disk"); };
  await c.stop();
  assert.match(c.error, /disk/);
  assert.equal(c.tunnel, undefined);
});
