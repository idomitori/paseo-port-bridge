import type { Host, Tunnel } from "./tunnel";
import { type Action, type State, type Job, type Overview } from "../shared/actions.ts";
import { conflict, same, slot, type Rule, type Route } from "../shared/routes.ts";

import { RoutePanel, type Row } from "./panel.ts";
export type { Row } from "./panel";
type Factory = (destination: Host, source: Host, route: Route) => Tunnel;

export const stableMs = 30_000;
export function retryDelay(failures: number) {
  return Math.min(30_000, 2_000 * (failures + 1) ** 2);
}

// Owned by one control subscription, including across shared-registry reloads.
// Only presence is replayable. At most one RPC and one latest snapshot.
export function presenceSender(send: (ids: string[]) => Promise<boolean>) {
  let latest: string[] | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false, disposed = false, failures = 0;
  async function flush(): Promise<boolean> {
    if (busy || disposed || !latest) return false;
    busy = true;
    const ids = latest;
    latest = undefined;
    try {
      if (!await send(ids)) throw Error("Presence rejected");
      failures = 0;
      return true;
    } catch {
      if (!disposed && !latest) {
        latest = ids;
        const ms = retryDelay(failures++);
        timer = setTimeout(() => { timer = undefined; void flush(); }, ms);
      }
      return false;
    } finally {
      busy = false;
      if (latest && !timer) void flush();
    }
  }
  return {
    announce(ids: string[]) {
      if (!disposed) latest = ids;
      clearTimeout(timer);
      timer = undefined;
      return flush();
    },
    get retrying() { return failures > 0; },
    dispose() { disposed = true; latest = undefined; clearTimeout(timer); },
  };
}

// Only Desktop entries join the shared registry and open tunnels.
export class Connections extends RoutePanel {
  hosts = new Map<string, Host>();
  private scans = new WeakMap<Host, { key: string; next: number; pending?: Promise<void> }>();
  private seen = new Set<string>();
  private create: Factory;
  constructor(create: Factory) { super(); this.create = create; }

  add(host: Host) {
    const old = this.hosts.get(host.id);
    if (old) this.remove(old);
    this.hosts.set(host.id, host);
    this.labels.set(host.id, host.label);
    this.preference(host, host.rules);
    this.announce();
  }
  remove(host: Host) {
    if (this.hosts.get(host.id) !== host) return;
    this.hosts.delete(host.id);
    this.announce();
    for (const row of this.rows.values()) {
      if (row.route.source === host.id) row.listener = undefined;
      if ([row.route.source, row.route.destination].includes(host.id)) this.release(row);
    }
  }
  private announce() {
    const ids = [...this.hosts.keys()];
    for (const host of this.hosts.values()) {
      void host.announce(ids).catch(() => {
        if (this.hosts.get(host.id) === host) this.error = "Unable to update Desktop presence.";
      });
    }
  }
  update(host: Host, state: State) {
    if (this.hosts.get(host.id) !== host || state.revision <= host.revision) return;
    host.revision = state.revision;
    host.owned = state.owned;
    host.active = state.active;
    if (state.moved) {
      const { from, to } = state.moved;
      const key = host.id + ":" + from;
      const row = this.rows.get(key);
      const next = state.rules.find(r => r.mapped === to);
      if (row && next && row.route.source === next.source && row.route.port === next.port) {
        // Keep the live tunnel (including counters and existing sockets)
        // and preserve the row's position when the destination renames it.
        if (!state.active.includes(to) || !state.owned.includes(to)) this.release(row);
        this.cancel(row);
        row.attempts = 0;
        row.route = { ...row.route, mapped: to };
        if (row.tunnel) row.tunnel.route.mapped = to;
        this.rows = new Map([...this.rows].map(([id, value]) => [id === key ? slot(row.route) : id, value]));
      }
    }
    for (const row of this.rows.values()) {
      const r = row.route;
      if (r.destination !== host.id) continue;
      if (!state.owned.includes(r.mapped)) this.release(row);
      else if (state.halt === r.mapped) {
        // A listener failure also sends halt. Unlike a user Stop it keeps Auto.
        if (state.rules.some(rule => rule.mapped === r.mapped && rule.auto))
          row.tunnel?.stop("Destination listener closed.");
        else this.release(row);
      } else if (row.tunnel && !row.tunnel.stopped && state.active.includes(r.mapped)) {
        row.listeningSince ??= Date.now();
      }
    }
    this.preference(host, state.rules);
  }
  active(row: Row) {
    return !!this.hosts.get(row.route.destination)?.active.includes(row.route.mapped);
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
        if (!next.auto) { this.cancel(row); row.attempts = 0; }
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
  connect(row: Row) {
    const route = row.route;
    const destination = this.hosts.get(route.destination);
    const source = this.hosts.get(route.source);
    if (!destination?.owned.includes(route.mapped) || !source || this.rows.get(slot(route)) !== row) return;
    if (row.retryAt || (row.tunnel && !row.tunnel.stopped)) return;
    const problem = conflict(route, [...this.rows.values()].filter(r => r !== row).map(r => r.route));
    if (problem) { this.error = problem; return; }
    this.cancel(row);
    const t = this.create(destination, source, route);
    row.tunnel = t;
    row.listeningSince = undefined;
    t.onStop = () => {
      if (row.tunnel !== t || !row.route.auto) return;
      // Subscription readiness can precede a failed bind. Only a stable,
      // destination-confirmed listener earns a fresh retry sequence.
      if (row.listeningSince !== undefined && Date.now() - row.listeningSince >= stableMs)
        row.attempts = 0;
      const ms = retryDelay(row.attempts++);
      row.retryAt = Date.now() + ms;
      row.timer = setTimeout(() => { row.retryAt = 0; this.restore(); }, ms);
    };
    row.starting = t.start();
  }
  async execute(a: Action) {
    const dest = this.hosts.get(a.destination);
    if (!dest) throw Error("Destination host offline.");
    if (a.op === "forward" || a.op === "start") {
      if (!this.hosts.has(a.source)) throw Error("Source host offline.");
      const r: Route = { source: a.source, destination: a.destination, port: a.port, mapped: a.mapped, auto: a.auto ?? true };
      const problem = conflict(r, [...this.rows.values()].map(item => item.route).filter(x => !same(r, x)));
      if (problem) throw Error(problem);
    }
    if (a.op === "remap") {
      const old = this.rows.get(a.destination + ":" + a.mapped);
      if (!old || old.route.source !== a.source || old.route.port !== a.port)
        throw Error("Forward changed. Refresh and try again.");
      const problem = conflict({ ...old.route, mapped: a.newMapped! },
        [...this.rows.values()].filter(r => r !== old).map(r => r.route));
      if (problem) throw Error(problem);
    }
    return dest.command(a);
  }
  // Pull only while a screen is open or a phone requests a snapshot. Reuse
  // one scan per source across rows, panels and mobile controllers.
  refreshListeners() {
    const sources = new Map<Host, Set<number>>();
    for (const { route } of this.rows.values()) {
      const host = this.hosts.get(route.source);
      if (!host) continue;
      if (!sources.has(host)) sources.set(host, new Set());
      sources.get(host)!.add(route.port);
    }
    for (const [host, ports] of sources) {
      const key = [...ports].join(",");
      const last = this.scans.get(host);
      if (last?.pending || (last?.key === key && last.next > Date.now())) continue;
      const scan = { key, next: Date.now() + 10_000, pending: this.scan(host, [...ports]) };
      this.scans.set(host, scan);
      void scan.pending.finally(() => this.scans.set(host, { key, next: scan.next }));
    }
  }
  private async scan(host: Host, ports: number[]) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let result: Awaited<ReturnType<Host["inspectListeners"]>> = [];
    try {
      result = await Promise.race([
        host.inspectListeners(ports),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, 6000); }),
      ]);
    } catch { /* Older hosts and unavailable OS tables are not negative results. */ }
    finally { clearTimeout(timer); }
    if (this.hosts.get(host.id) !== host) return;
    for (const row of this.rows.values()) {
      if (row.route.source === host.id)
        row.listener = result.find(item => item.port === row.route.port);
    }
  }
  private overview(): Overview {
    this.refreshListeners();
    return {
      hosts: [...this.hosts.values()].map(({ id, label, platform, version }) => ({ id, label, platform, version })),
      forwards: [...this.rows.values()].map(row => {
        const t = row.tunnel;
        return { route: row.route, listener: row.listener, active: this.active(row), stats: t?.active ? t.stats() : undefined,
          retryMs: row.retryAt ? Math.max(0, row.retryAt - Date.now()) : undefined,
          starting: !!t && !t.active && !t.stopped,
          error: t?.stopped && t.status ? t.status.slice(0, 512) : undefined };
      }),
    };
  }
  private async perform(host: Host, job: Job): Promise<string> {
    const q = job.query;
    if (Date.now() > job.deadline) throw Error("Expired command.");
    if (q.op === "list_hosts") return JSON.stringify({ current: host.id,
      hosts: [...this.hosts.values()].map(h => ({ id: h.id, label: h.label, platform: h.platform, version: h.version })) });
    if (q.op === "list" && q.overview) return JSON.stringify(this.overview());
    if (q.op === "list") return JSON.stringify({ forwards: [...this.rows.values()].map(row => ({
      ...row.route, active: this.active(row), online: this.hosts.has(row.route.destination) })) });
    if (q.op === "discover") {
      const source = this.hosts.get(q.source);
      if (!source) throw Error("Source offline.");
      return JSON.stringify({ source: q.source, ports: await source.discover() });
    }
    if (!("destination" in q)) throw Error("Invalid command.");
    if (!job.owner) return this.execute(q);
    const row = this.rows.get(q.destination + ":" + q.mapped);
    if (!row || host.id !== q.destination || !host.owned.includes(q.mapped) ||
        row.route.source !== q.source || row.route.port !== q.port) throw Error("Listener ownership changed.");
    if (q.op === "speed_test") {
      const t = row.tunnel;
      if (!t?.active || t.busy) throw Error("Tunnel not active or test already running.");
      await t.test(q.extended);
      if (!t.measurements || !t.active) throw Error(t.result || "Test interrupted.");
      return JSON.stringify(t.measurements);
    }
    if (q.op !== "start" && q.op !== "forward") throw Error("Invalid transport operation.");
    this.connect(row);
    await row.starting;
    if (!row.tunnel?.active) throw Error(row.tunnel?.status || "Listener not active.");
    return "active";
  }
  async job(host: Host, job: Job) {
    if (this.hosts.get(host.id) !== host || this.seen.has(job.id)) return;
    this.seen.add(job.id);
    if (this.seen.size > 512) this.seen.delete(this.seen.values().next().value!);
    let result: string | undefined, error: string | undefined;
    try { result = await this.perform(host, job); }
    catch (e) { error = String(e).slice(0, 2048); }
    await host.respond(job.id, result, error).catch(() => {});
  }
}
