import { randomUUID } from "node:crypto";
import type { Action, Query, State, Update } from "../shared/actions";
import { editRules } from "../shared/actions.ts";
import type { Rule } from "../shared/routes";

type Client = { peers: Set<string>; push(event: Update): Promise<void> };
type Pending = { client: string; finish(value?: string, error?: string): void };
type Move = { commit(): boolean; cancel(): void };
type PrepareMove = (from: number, to: number) => Promise<Move>;
type Store = { read(): Promise<Rule[]>; save(rules: Rule[]): Promise<void> };

// The destination owns the file and listener. A Desktop can own a route only
// while its control subscription can see the source. Never replay a mutation
// on a second Desktop if a response gets lost.
export class Coordinator {
  private clients = new Map<string, Client>();
  private owners = new Map<number, string>();
  private pending = new Map<string, Pending>();
  private revision = 0;
  private busy = false;
  private rules: Rule[] = [];
  private manual = new Set<number>();
  private active = new Set<number>();
  private initialized?: Promise<void>;
  private close: (port: number) => void;
  private prepareMove?: PrepareMove;
  constructor(close: (port: number) => void, prepareMove?: PrepareMove) {
    this.close = close;
    this.prepareMove = prepareMove;
  }

  async load(store: Store) {
    await (this.initialized ??= store.read().then(rules => { this.rules = rules; })
      .catch(e => { this.initialized = undefined; throw e; }));
  }
  join(id: string, push: Client["push"]) {
    if (this.clients.has(id)) throw Error("Duplicate Desktop session.");
    this.clients.set(id, { peers: new Set(), push });
    return this.state(id);
  }
  leave(id: string) {
    if (!this.clients.delete(id)) return;
    for (const p of this.pending.values()) if (p.client === id) p.finish(undefined, "Desktop disconnected. Check the route before retrying.");
    this.publish();
  }
  peers(id: string, peers: string[]) {
    const client = this.clients.get(id);
    if (!client) throw Error("Desktop subscription closed.");
    client.peers = new Set(peers);
    this.publish();
  }
  private select(required: string[]) {
    let best: string | undefined;
    for (const [id, c] of this.clients) {
      if (required.every(peer => c.peers.has(peer)) &&
          (!best || this.clients.get(best)!.peers.size < c.peers.size)) best = id;
    }
    return best;
  }
  private state(id: string): State {
    return { rules: this.rules, active: [...this.active], revision: this.revision,
      owned: [...this.owners].filter(([, owner]) => owner === id).map(([port]) => port) };
  }
  private publish(halt?: number, moved?: State["moved"]) {
    for (const [port, owner] of this.owners) {
      const rule = this.rules.find(r => r.mapped === port);
      if (!rule || !this.clients.get(owner)?.peers.has(rule.source)) {
        this.owners.delete(port);
        this.manual.delete(port);
        this.active.delete(port);
        this.close(port);
      }
    }
    for (const r of this.rules) {
      if (this.owners.has(r.mapped)) continue;
      const owner = this.select([r.source]);
      if (owner) this.owners.set(r.mapped, owner);
    }
    this.revision++;
    for (const [id, c] of this.clients)
      void c.push({ type: "state", ...this.state(id), halt, moved }).catch(() => this.leave(id));
  }
  binding(id: string, mapped: number, peer: string, port: number) {
    return this.owners.get(mapped) === id && this.rules.find(r =>
      r.mapped === mapped && r.source === peer && r.port === port && (r.auto || this.manual.has(mapped)));
  }
  listening(mapped: number, active: boolean, failed = false) {
    if (this.active.has(mapped) === active) return;
    if (active) this.active.add(mapped);
    else { this.manual.delete(mapped); this.active.delete(mapped); }
    this.publish(failed ? mapped : undefined);
  }
  reply(client: string, id: string, result?: string, error?: string) {
    const pending = this.pending.get(id);
    if (!pending || pending.client !== client) return false;
    pending.finish(result, error);
    return true;
  }
  request(query: Query, signal: AbortSignal, owner = false): Promise<string> {
    const target = owner && "mapped" in query ? this.owners.get(query.mapped) :
      this.select("destination" in query ?
        (query.op === "forward" || query.op === "start" ? [query.destination, query.source] : [query.destination])
        : "source" in query ? [query.source] : []);
    const client = target && this.clients.get(target);
    if (!target || !client) throw Error("No connected Paseo Desktop can reach the requested host.");
    if (signal.aborted || this.pending.size >= 32) throw Error("Canceled or too many pending commands.");
    const id = randomUUID();
    const timeout = query.op === "speed_test" ? 240000 : owner ? 15000 : 25000;
    return new Promise((resolve, reject) => {
      const finish = (value?: string, error?: string) => {
        if (!this.pending.delete(id)) return;
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        if (error || value === undefined) reject(Error(error || "Missing Desktop result."));
        else resolve(value);
      };
      const cancel = () => finish(undefined, "Command canceled. Check the current state.");
      const timer = setTimeout(() => finish(undefined, "Desktop timed out. Check the current state."), timeout);
      this.pending.set(id, { client: target, finish });
      signal.addEventListener("abort", cancel, { once: true });
      void client.push({ type: "job", owner, query, id, deadline: Date.now() + timeout })
        .catch(() => finish(undefined, "Unable to deliver command."));
    });
  }
  async command(a: Action, store: Store, signal: AbortSignal, checkNewPort?: (port: number) => Promise<void>) {
    if (this.busy) throw Error("Another command is in progress. Refresh and retry.");
    this.busy = true;
    let move: Move | undefined;
    try {
      await this.load(store);
      const next = editRules(this.rules, a);
      const start = a.op === "forward" || a.op === "start";
      if (start && !this.select([a.source])) throw Error("Source host unavailable.");
      // editRules validates both the old identity and the new port.
      const mapped = a.op === "remap" ? a.newMapped! : a.mapped;
      const moved = a.op === "remap" ? { from: a.mapped, to: mapped } : undefined;
      if (moved || next.length > this.rules.length) await checkNewPort?.(mapped);
      if (moved && this.active.has(a.mapped)) {
        if (!this.prepareMove) throw Error("Live remapping is unavailable on this host.");
        move = await this.prepareMove(a.mapped, mapped);
      }
      const current = await store.read();
      if (JSON.stringify(this.rules) !== JSON.stringify(current))
        throw Error("Settings changed on disk. Reload Port Bridge.");
      if (signal.aborted) throw Error("Command canceled.");
      if (JSON.stringify(next) !== JSON.stringify(current)) await store.save(next);
      this.rules = next;
      // No awaits between committing the socket and publishing its new
      // identity. If the owner disconnected, normal Auto election applies.
      if (moved && move?.commit()) {
        this.active.delete(a.mapped);
        this.active.add(mapped);
        const owner = this.owners.get(a.mapped)!;
        this.owners.delete(a.mapped);
        this.owners.set(mapped, owner);
      }
      const halt = a.op === "stop" || a.op === "remove";
      if (start && !this.active.has(a.mapped)) this.manual.add(a.mapped);
      if (halt) {
        this.manual.delete(a.mapped);
        this.active.delete(a.mapped);
        this.close(a.mapped);
      }
      this.publish(halt ? a.mapped : undefined, moved);
      if (a.op === "speed_test") return this.request(a, signal, true);
      if (start && !this.active.has(a.mapped)) {
        await this.request(a, signal, true);
        if (!this.active.has(a.mapped)) throw Error("Listener is not active. Check the saved route.");
      }
      return JSON.stringify({ destination: a.destination, mapped,
        address: this.active.has(mapped) ? "127.0.0.1:" + mapped : undefined,
        rule: next.find(r => r.mapped === mapped) ?? null, active: this.active.has(mapped) });
    } finally {
      move?.cancel();
      this.manual.delete(a.mapped);
      this.busy = false;
    }
  }
  dispose() {
    this.clients.clear();
    for (const p of this.pending.values()) p.finish(undefined, "Plugin stopped.");
  }
}
