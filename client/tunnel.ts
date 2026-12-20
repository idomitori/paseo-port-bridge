import type { PluginClientContext } from "@getpaseo/plugin/client";
import { benchmark, type Sample } from "./benchmark";
import { presenceSender } from "./connections";
import { pipe } from "./pipe";
import { sessionKey } from "./web";
import type { Route } from "../shared/routes";
import type { Action, Listener, State } from "../shared/actions";
import type { Mode } from "../shared/window";
import { discover, inspectListeners, link, measure, command, presence, reply, report, send, tune } from "../shared/contracts";
import { DATA, FIN, OPEN, RESET } from "../shared/wire";

type Results = Awaited<ReturnType<typeof benchmark>>;
export type Host = State & {
  id: string; label: string; platform: string; version?: string;
  presence: ReturnType<typeof presenceSender>;
  announce(peers: string[]): Promise<boolean>;
  respond(id: string, result?: string, error?: string): Promise<boolean>;
  createTunnel(local: Host, remote: Host, route: Route): Tunnel;
  command(input: Action): Promise<string>;
  discover(): Promise<number[]>;
  inspectListeners(ports: number[]): Promise<(Listener & { port: number })[]>;
  configure(key: string, window: Mode): Promise<boolean>;
  sample: Sample;
  write(bytes: Uint8Array): Promise<boolean>;
  open(key: string, route: Route, receive: (b: Uint8Array) => void, fail: (e: unknown) => void):
    ReturnType<PluginClientContext["subscribe"]>;
  log(key: string, download: Results, upload: Results): Promise<boolean>;
};

export function hostApi(client: PluginClientContext,
  identity: Pick<Host, "id" | "label" | "platform" | "version"> & State, token: string): Host {
  const sender = presenceSender(peers => client.rpc(presence, { client: token, peers }));
  const host: Host = {
    ...identity,
    createTunnel: (local, remote, route) => new Tunnel(local, remote, route),
    presence: sender,
    announce: sender.announce,
    respond: (id, result, error) => client.rpc(reply, { client: token, id, result, error }),
    command: input => client.rpc(command, input),
    discover: () => client.rpc(discover, {}),
    inspectListeners: ports => client.rpc(inspectListeners, { ports }),
    configure: (key, window) => client.rpc(tune, { key, window }),
    sample: (key, size, width, extended) => client.rpc(measure, { key, size, width, extended }),
    write: bytes => client.rpc(send, bytes),
    open: (key, route, receive, fail) => client.subscribe(link, identity.id === route.destination ?
      { client: token, side: "listen", key, window: route.window ?? "auto", port: route.mapped, peer: route.source, peerPort: route.port } :
      { client: token, side: "connect", key, window: route.window ?? "auto", port: route.port, peer: route.destination, peerPort: route.mapped }, receive, {
      onClosed: ({ error }) => fail(error ?? Error("Subscription closed")),
    }),
    log: (key, download, upload) => client.rpc(report, { key, download, upload }),
  };
  return host;
}

export class Tunnel {
  readonly route: Route;
  readonly local: Host;
  readonly remote: Host;
  private connections = new Map<number, number>();
  private totals: [number, number] = [0, 0];
  private release: Array<() => void> = [];
  private key = "";
  private autoFirst = true;
  active = false;
  stopped = false;
  busy = false;
  result = "";
  measurements?: { download: Results; upload: Results };
  status = "Connecting…";
  onStop?: () => void;

  constructor(local: Host, remote: Host, route: Route) {
    this.route = route;
    this.local = local;
    this.remote = remote;
  }
  stats() {
    return { count: this.connections.size, down: this.totals[0], up: this.totals[1] };
  }
  private observe(direction: 0 | 1) {
    return (id: number, op: number, size: number) => {
      if (op === DATA) this.totals[direction] += size;
      if (op === OPEN) this.connections.set(id, 0);
      if (op === RESET) this.connections.delete(id);
      if (op === FIN && this.connections.has(id)) {
        const mask = this.connections.get(id)! | (1 << direction);
        if (mask === 3) this.connections.delete(id);
        else this.connections.set(id, mask);
      }
    };
  }
  stop(reason = "") {
    if (this.stopped) return;
    this.stopped = true;
    this.active = false;
    this.status = reason;
    for (const close of this.release.splice(0)) close();
    this.onStop?.();
  }
  async configure(window: Mode) {
    this.route.window = window;
    if (this.active) await Promise.all([this.local.configure(this.key, window), this.remote.configure(this.key, window)]);
  }
  async start() {
    const initial = this.route.window;
    const fail = (e: unknown) => this.stop(String(e));
    try {
      const key = sessionKey();
      this.key = Array.from(key, n => n.toString(16).padStart(2, "0")).join("");
      for (const direction of [0, 1] as const) {
        const from = direction ? this.local : this.remote;
        const to = direction ? this.remote : this.local;
        const sub = from.open(this.key, this.route, pipe(key, to.write, from.write, fail, this.observe(direction)), fail);
        this.release.push(sub);
        await sub.ready;
        if (this.stopped) return;
      }
      this.status = "Connected";
      this.active = true;
      if (initial !== this.route.window) await this.configure(this.route.window ?? "auto");
    } catch (e) { fail(e); }
  }
  async test(extended = false) {
    if (!this.active || this.busy) return;
    this.busy = true;
    this.measurements = undefined;
    const autoFirst = this.autoFirst;
    if (extended) this.autoFirst = !autoFirst;
    const run = (label: string, host: Host) => benchmark(this.key, host.sample, step => {
      if (!this.active) throw Error("Stopped");
      this.result = label + " · " + step;
    }, extended, autoFirst);
    try {
      const download = await run("Download", this.remote);
      const upload = await run("Upload", this.local);
      this.measurements = { download, upload };
      this.result = "";
      await this.remote.log(this.key, download, upload).catch(() => {
        this.result += "Couldn’t log the results on the source host.";
      });
    } catch (e) { this.result = "Speed test failed: " + String(e); }
    finally { this.busy = false; }
  }
}
