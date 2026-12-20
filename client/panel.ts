import type { Host, Tunnel } from "./tunnel";
import { action, type Action, type Listener, type Traffic } from "../shared/actions.ts";
import { slot, type Route } from "../shared/routes.ts";
import type { Mode } from "../shared/window";

export type PanelHost = Pick<Host, "id" | "label" | "platform" | "version" | "discover">;
export type Row = {
  route: Route; tunnel?: Tunnel; listener?: Listener; attempts: number; retryAt: number;
  timer?: ReturnType<typeof setTimeout>; starting?: Promise<void>; listeningSince?: number;
  remote?: { active: boolean; stats?: Traffic; error?: string; starting?: boolean };
};

// The UI issues the same route-bound commands on either platform. No
// transport methods are exposed by the mobile implementation.
export abstract class RoutePanel {
  abstract hosts: ReadonlyMap<string, PanelHost>;
  labels = new Map<string, string>();
  rows = new Map<string, Row>();
  saving = false;
  error = "";
  abstract active(row: Row): boolean;
  abstract execute(a: Action): Promise<unknown>;
  protected changed() {}
  // Mobile receives this information with its existing Desktop snapshot.
  refreshListeners() {}

  private async submit(a: Action) {
    if (this.saving) return false;
    this.saving = true;
    this.error = "";
    this.changed();
    try {
      await this.execute(a);
      return true;
    } catch (e) {
      this.error = String(e);
      return false;
    } finally { this.saving = false; this.changed(); }
  }
  addRoute(r: Route) {
    if (this.rows.has(slot(r))) { this.error = "Destination port already configured."; this.changed(); return false; }
    return this.submit({ ...action("forward", r), auto: r.auto, window: r.window });
  }
  remap(row: Row, newMapped: number) {
    return this.submit({ ...action("remap", row.route), newMapped });
  }
  setWindow(row: Row, window: Mode) {
    return this.submit({ ...action("configure", row.route), window });
  }
  change(row: Row, op: "auto" | "stop" | "delete" | "start") {
    if (op === "auto") return this.submit({ ...action("configure", row.route), auto: !row.route.auto });
    return this.submit(action(op === "delete" ? "remove" : op, row.route));
  }
}
