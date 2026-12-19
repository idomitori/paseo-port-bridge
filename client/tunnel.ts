import type { PluginClientContext } from "@getpaseo/plugin/client";
import { benchmark, type Sample } from "./benchmark";
import { pipe } from "./pipe";
import { sessionKey } from "./web";
import { link, measure, remember, report, send } from "../shared/contracts";
import { DATA, FIN, OPEN, RESET } from "../shared/wire";

type Results = Awaited<ReturnType<typeof benchmark>>;
export type Host = {
  id: string; label: string; platform: string;
  target: string | null;
  save(target: string | null): Promise<boolean>;
  sample: Sample;
  write(bytes: Uint8Array): Promise<boolean>;
  open(key: string, receive: (b: Uint8Array) => void, fail: (e: unknown) => void):
    ReturnType<PluginClientContext["subscribe"]>;
  log(key: string, download: Results, upload: Results): Promise<boolean>;
};

export function hostApi(client: PluginClientContext,
  identity: Pick<Host, "id" | "label" | "platform" | "target">): Host {
  const side = identity.platform === "win32" ? "listen" : "connect";
  return {
    ...identity,
    save: target => client.rpc(remember, { local: identity.id, target }),
    sample: (key, size, width) => client.rpc(measure, { key, size, width }),
    write: bytes => client.rpc(send, bytes),
    open: (key, receive, fail) => client.subscribe(link, { side, key }, receive, {
      onClosed: ({ error }) => fail(error ?? Error("Subscription closed")),
    }),
    log: (key, download, upload) => client.rpc(report, { key, download, upload }),
  };
}

export class Tunnel {
  readonly local: Host;
  readonly remote: Host;
  private connections = new Map<number, number>();
  private totals: [number, number] = [0, 0];
  private release: Array<() => void> = [];
  private key = "";
  active = false;
  stopped = false;
  busy = false;
  result = "";
  measurements?: { download: Results; upload: Results };
  status = "Подключение…";
  onStop?: () => void;

  constructor(local: Host, remote: Host) {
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
  async start(test: boolean) {
    const fail = (e: unknown) => this.stop(String(e));
    try {
      const key = sessionKey();
      this.key = Array.from(key, n => n.toString(16).padStart(2, "0")).join("");
      for (const direction of [0, 1] as const) {
        const from = direction ? this.local : this.remote;
        const to = direction ? this.remote : this.local;
        const sub = from.open(this.key, pipe(key, to.write, from.write, fail, this.observe(direction)), fail);
        this.release.push(sub);
        await sub.ready;
        if (this.stopped) return;
      }
      this.status = "Подключено";
      this.active = true;
      if (test) await this.test();
    } catch (e) { fail(e); }
  }
  async test() {
    if (!this.active || this.busy) return;
    this.busy = true;
    this.measurements = undefined;
    const run = (label: string, host: Host) => benchmark(this.key, host.sample, step => {
      if (!this.active) throw Error("Stopped");
      this.result = label + " · " + step;
    });
    try {
      const download = await run("Скачивание", this.remote);
      const upload = await run("Отдача", this.local);
      this.measurements = { download, upload };
      this.result = "";
      await this.remote.log(this.key, download, upload).catch(() => {
        this.result += "Не удалось записать результат в лог Linux";
      });
    } catch (e) { this.result = "Ошибка теста: " + String(e); }
    finally { this.busy = false; }
  }
}
