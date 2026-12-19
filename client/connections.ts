import type { Host, Tunnel } from "./tunnel";
import { conflict, same, slot, validate, type Rule, type Route } from "../shared/routes.ts";

import type { Mode } from "../shared/window";
type Factory = (destination: Host, source: Host, route: Route) => Tunnel;
export type Row = {
  route: Route; tunnel?: Tunnel; attempts: number; retryAt: number;
  timer?: ReturnType<typeof setTimeout>;
};

// Entries share the same Desktop realm. A destination + port has one owner.
// Keep rows when a host goes offline; never reuse an old host's RPC closures.
export class Connections {
  hosts = new Map<string, Host>();
  labels = new Map<string, string>();
  rows = new Map<string, Row>();
  saving = false;
  error = "";
  private create: Factory;
  constructor(create: Factory) { this.create = create; }

  add(host: Host) {
    const old = this.hosts.get(host.id);
    if (old) this.remove(old);
    this.hosts.set(host.id, host);
    this.labels.set(host.id, host.label);
    this.preference(host, host.rules);
  }
  remove(host: Host) {
    if (this.hosts.get(host.id) !== host) return;
    this.hosts.delete(host.id);
    for (const row of this.rows.values()) {
      if ([row.route.source, row.route.destination].includes(host.id)) this.release(row);
    }
  }
  preference(host: Host, rules: Rule[]) {
    if (this.hosts.get(host.id) !== host) return;
    host.rules = rules;
    const incoming = rules.map(rule => ({ ...rule, destination: host.id }));
    for (const [id, row] of this.rows) {
      if (row.route.destination !== host.id) continue;
      const next = incoming.find(r => same(r, row.route));
      if (!next) {
        this.release(row);
        this.rows.delete(id);
      } else {
        if (!next.auto) this.cancel(row);
        const changed = (row.route.window ?? "auto") !== (next.window ?? "auto");
        row.route = next;
        if (changed && row.tunnel && !row.tunnel.stopped) {
          const t = row.tunnel;
          void t.configure(next.window ?? "auto").catch(e => {
            if (row.tunnel === t) t.stop("Failed to apply window: " + String(e));
          });
        }
      }
    }
    for (const route of incoming) {
      if (!this.rows.has(slot(route))) this.rows.set(slot(route), { route, retryAt: 0, attempts: 0 });
    }
    this.restore();
  }
  private restore() {
    for (const row of this.rows.values()) {
      if (row.route.auto && !row.retryAt && (!row.tunnel || row.tunnel.stopped)) this.connect(row);
    }
  }
  private cancel(row: Row) {
    clearTimeout(row.timer);
    row.retryAt = 0;
  }
  private release(row: Row) {
    this.cancel(row);
    const t = row.tunnel;
    row.tunnel = undefined;
    t?.stop();
  }
  connect(row: Row, test = false, extended = false) {
    const route = row.route;
    const destination = this.hosts.get(route.destination);
    const source = this.hosts.get(route.source);
    if (!destination || !source || this.rows.get(slot(route)) !== row) return;
    if (row.tunnel && !row.tunnel.stopped) {
      if (test) void row.tunnel.test(extended);
      return;
    }
    const problem = conflict(route, [...this.rows.values()].filter(r => r !== row).map(r => r.route));
    if (problem) { this.error = problem; return; }
    this.cancel(row);
    const t = this.create(destination, source, route);
    row.tunnel = t;
    t.onStop = () => {
      if (row.tunnel !== t || !row.route.auto) return;
      const ms = Math.min(30000, 2000 * 2 ** row.attempts++);
      row.retryAt = Date.now() + ms;
      row.timer = setTimeout(() => { row.retryAt = 0; this.restore(); }, ms);
    };
    void t.start(test, extended).then(() => { if (row.tunnel === t && t.active) row.attempts = 0; });
  }
  private async save(destination: Host, rules: Rule[]) {
    if (this.saving) return false;
    this.saving = true;
    this.error = "";
    try {
      validate(destination.id, rules);
      await destination.save(rules);
      this.preference(destination, rules);
      return true;
    } catch (e) {
      this.error = "Couldn’t save the forward: " + String(e);
      return false;
    } finally { this.saving = false; }
  }
  async addRoute(route: Route) {
    const dest = this.hosts.get(route.destination);
    const problem = conflict(route, [...this.rows.values()].map(r => r.route));
    if (!dest || !this.hosts.has(route.source) || problem) {
      this.error = problem || "One of the hosts is offline.";
      return false;
    }
    const { destination, ...rule } = route;
    if (!await this.save(dest, [...dest.rules, rule])) return false;
    const added = this.rows.get(slot(route));
    if (added && !route.auto) this.connect(added);
    return true;
  }
  async setWindow(row: Row, window: Mode) {
    const host = this.hosts.get(row.route.destination);
    if (!host || this.rows.get(slot(row.route)) !== row) return;
    await this.save(host, host.rules.map(r => r.mapped === row.route.mapped ? { ...r, window } : r));
  }
  async change(row: Row, action: "auto" | "stop" | "delete") {
    const { destination, mapped, auto } = row.route;
    const host = this.hosts.get(destination);
    if (!host || this.saving || this.rows.get(slot(row.route)) !== row) return;
    if (action !== "stop" || auto) {
      const rules = action === "delete" ? host.rules.filter(r => r.mapped !== mapped) :
        host.rules.map(r => r.mapped === mapped ? { ...r, auto: !auto } : r);
      if (!await this.save(host, rules)) return;
    }
    if (action !== "auto") this.release(row);
  }
}
