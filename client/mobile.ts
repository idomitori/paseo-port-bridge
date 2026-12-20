import { RoutePanel, type PanelHost, type Row } from "./panel.ts";
import type { Action, Overview } from "../shared/actions";
import { slot } from "../shared/routes.ts";

export type MobileApi = {
  overview(): Promise<Overview>;
  discover(source: string): Promise<number[]>;
  command(a: Action): Promise<boolean>;
};

// Snapshot-only controller. Never restore a route locally, and never retry
// writes: a dropped reply can mean that the destination already saved it.
export class MobileController extends RoutePanel {
  hosts = new Map<string, PanelHost>();
  status: "loading" | "ready" | "offline" = "loading";
  refreshing = false;
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private notify?: () => void;
  private api: MobileApi;
  constructor(api: MobileApi) { super(); this.api = api; }
  protected changed() { this.notify?.(); }
  active(row: Row) { return !!row.remote?.active; }

  resume(notify: () => void) {
    this.notify = notify;
    void this.refresh();
  }
  private invalidate() {
    this.generation++;
    clearTimeout(this.timer);
    this.refreshing = false;
  }
  pause() {
    this.notify = undefined;
    this.invalidate();
    this.status = "loading";
    this.hosts.clear();
    this.rows.clear();
  }
  async refresh(afterWrite = false) {
    if (!this.notify || this.refreshing || (this.saving && !afterWrite)) return;
    this.invalidate();
    const generation = this.generation;
    this.refreshing = true;
    this.changed();
    try {
      const snapshot = await this.api.overview();
      if (generation !== this.generation) return;
      const hosts = new Map<string, PanelHost>();
      for (const h of snapshot.hosts) {
        const old = this.hosts.get(h.id);
        // Keep the host identity stable while editing so polling doesn't
        // repeatedly trigger listener discovery or reset typed ports.
        hosts.set(h.id, old && old.label === h.label && old.platform === h.platform && old.version === h.version ? old :
          { ...h, discover: () => this.api.discover(h.id) });
        this.labels.set(h.id, h.label);
      }
      this.hosts = hosts;
      this.rows.clear();
      for (const { route, listener, retryMs, ...remote } of snapshot.forwards) {
        this.rows.set(slot(route), { route, listener, remote, attempts: 0, retryAt: retryMs ? Date.now() + retryMs : 0 });
      }
      this.status = "ready";
    } catch {
      if (generation !== this.generation) return;
      this.status = "offline";
      this.rows.clear();
      this.hosts.clear();
    } finally {
      if (generation === this.generation) {
        this.refreshing = false;
        this.timer = setTimeout(() => void this.refresh(), this.status === "ready" ? 5000 : 10000);
        this.changed();
      }
    }
  }
  async execute(a: Action) {
    if (!this.notify || this.status !== "ready" || !this.hosts.has(a.destination))
      throw Error("Desktop unavailable. Refresh before retrying.");
    this.invalidate();
    try {
      if (!await this.api.command(a)) throw Error("Command not confirmed. Check the current route.");
    } finally {
      // Keep actions disabled until old rows have been reconciled, even
      // when the command reply was lost.
      await this.refresh(true);
    }
  }
}
