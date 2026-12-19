import type { Host, Tunnel } from "./tunnel";

type Factory = (local: Host, remote: Host) => Tunnel;

// Shared by the two host entries. No React mount, selected host or tab is
// required for restoration. Losing an entry invalidates its old RPC closures.
export class Connections {
  hosts = new Map<string, Host>();
  tunnel?: Tunnel;
  saving = false;
  error = "";
  retryAt = 0;
  private attempts = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private paused = false;
  private create: Factory;
  constructor(create: Factory) { this.create = create; }

  add(host: Host) {
    const old = this.hosts.get(host.id);
    if (old) this.remove(old);
    this.hosts.set(host.id, host);
    this.restore();
  }

  remove(host: Host) {
    if (this.hosts.get(host.id) !== host) return;
    this.hosts.delete(host.id);
    const t = this.tunnel;
    if (t && (host === t.local || host === t.remote)) {
      this.cancel();
      t.stop();
      this.tunnel = undefined;
    }
  }

  private cancel() {
    clearTimeout(this.timer);
    this.retryAt = 0;
  }
  private restore() {
    if (this.paused || this.saving || this.retryAt || (this.tunnel && !this.tunnel.stopped)) return;
    for (const local of this.hosts.values()) {
      if (local.platform !== "win32" || !local.target) continue;
      const remote = this.hosts.get(local.target);
      if (remote?.platform === "linux") {
        this.connect(local, remote);
        return;
      }
    }
  }

  connect(local: Host, remote: Host, test = false) {
    if (this.saving || local.platform !== "win32" || remote.platform !== "linux" ||
        this.hosts.get(local.id) !== local || this.hosts.get(remote.id) !== remote) return;
    if (local.target && local.target !== remote.id) return;
    const current = this.tunnel;
    if (current && !current.stopped) {
      if (test && current.local === local && current.remote === remote) void current.test();
      return;
    }
    this.cancel();
    this.paused = false;
    this.error = "";
    const session = this.create(local, remote);
    this.tunnel = session;
    session.onStop = () => {
      if (session !== this.tunnel || this.paused || local.target !== remote.id ||
          this.hosts.get(local.id) !== local || this.hosts.get(remote.id) !== remote) return;
      const ms = Math.min(30000, 2000 * 2 ** this.attempts++);
      this.retryAt = Date.now() + ms;
      this.timer = setTimeout(() => { this.retryAt = 0; this.restore(); }, ms);
    };
    void session.start(test).then(() => {
      if (this.tunnel === session && session.active) this.attempts = 0;
    });
  }

  preference(local: Host, target: string | null) {
    if (this.hosts.get(local.id) !== local) return;
    local.target = target;
    if (!target) this.cancel();
    else this.paused = false;
    this.restore();
  }

  async setAuto(local: Host, target: string | null) {
    if (this.saving) return;
    this.saving = true;
    this.error = "";
    try {
      await local.save(target);
      this.preference(local, target);
    } catch (e) {
      this.error = "Настройка не сохранена на Windows: " + String(e);
    } finally {
      this.saving = false;
      this.restore();
    }
  }

  async stop() {
    if (this.saving) return;
    this.paused = true;
    this.cancel();
    const t = this.tunnel;
    this.tunnel = undefined;
    t?.stop();
    if (t?.local.target) await this.setAuto(t.local, null);
  }
}
