import type { PluginHostSummary } from "@getpaseo/plugin/client";
import { compareVersions, VERSION } from "../shared/distribution.ts";
import type { PanelHost } from "./panel";

export type Check = "Not installed" | "Plugins disabled" | "Plugin disabled" |
  "Installed · not ready" | "Check failed";
export type Entry = { id: string; label: string; platform?: string; version?: string; ready: boolean;
  status: Check | "Ready" | "Offline" | "Connecting" | "Checking…" };

export function canUpdate(h: Entry, sourceId: string) {
  if (h.id === sourceId) return false;
  // A previous Desktop registry cannot join this build. Allow only the
  // read-only version check; setup still verifies a running directory.
  if (!h.ready) return h.status === "Installed · not ready" && !h.version;
  if (!h.version) return true; // Pre-0.5: verify with a read-only check.
  try { return compareVersions(VERSION, h.version) > 0; }
  catch { return false; }
}

export function checkConfig(config: {
  pluginsEnabled?: boolean; plugins?: Record<string, { enabled?: boolean }>;
}): Check {
  if (config.pluginsEnabled !== true) return "Plugins disabled";
  if (config.plugins?.["relay-ports-poc"]) return "Installed · not ready";
  const plugin = config.plugins?.["port-bridge"];
  if (!plugin) return "Not installed";
  return plugin.enabled === false ? "Plugin disabled" : "Installed · not ready";
}

export function inventory(known: readonly PluginHostSummary[], live: ReadonlyMap<string, PanelHost>,
    checks: Map<string, Check>): Entry[] {
  const hosts = new Map(known.map(h => [h.serverId, h]));
  for (const host of live.values()) {
    if (!hosts.has(host.id)) hosts.set(host.id, { serverId: host.id, label: host.label, status: "online" });
  }
  return [...hosts.values()].map(({ serverId: id, label, status }) => {
    const host = live.get(id);
    const state = status === "connecting" ? "Connecting" : status !== "online" ? "Offline" :
      host ? "Ready" : checks.get(id) ?? "Checking…";
    return { id, label, platform: host?.platform, version: host?.version, status: state, ready: state === "Ready" };
  });
}
