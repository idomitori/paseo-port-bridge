import type { getPaseoClient } from "@getpaseo/plugin/client";
import { runtimeFiles, bundleFiles, compareVersions, VERSION, type Package, type Profile } from "../shared/distribution.ts";
import { checkConfig } from "./inventory.ts";
import { receiver } from "./receiver.ts";

type Api = ReturnType<typeof getPaseoClient>;
type Terminal = Awaited<ReturnType<Api["terminals"]["create"]>>;
export type Checked = { dir: string; version: string; profile: Profile; hash: string };
export const minimum = "0.21.5";

const errors: Record<string, string> = {
  "wrong-host": "The CLI points to a different daemon.",
  exists: "Port Bridge or its prototype is already configured. Check Settings → Plugins.",
  checksum: "Transfer checksum mismatch.", package: "Unexpected plugin package.",
  "not-running": "Installed but not running. Check Settings → Plugins.",
  cli: "Setup failed. Check Node.js, the Paseo CLI and Settings → Plugins on the destination.",
  modified: "Local edits, extra files or an unverified installation. Update this folder manually.",
  changed: "Installation changed. Check the destination again.",
  version: "Only a newer stable Port Bridge release can be installed.",
  incompatible: "Update Paseo on the destination first. Requires " + minimum + " or newer.",
  "rolled-back": "Update failed. The previous installation was restored and reloaded.",
  "rollback-failed": "Recovery needs attention. Use Hosts → Check recovery… before retrying.",
  locked: "Setup is active or was interrupted. Wait for it to finish or use Check recovery…",
  "no-recovery": "No interrupted installation found.",
  "unknown-lock": "Unrecognized setup lock. Inspect the installation and backup manually.",
};

async function wait(t: Terminal, stage: "ready" | "checked" | "ok", finished: () => void) {
  const until = Date.now() + (stage === "ok" ? 120000 : 35000);
  while (Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 400));
    const { lines } = await t.capture({ stripAnsi: true });
    const output = lines.join("\n");
    const result = /PB_RESULT:([a-z-]+)/.exec(output)?.[1];
    if (result) {
      finished();
      if (result === stage) return output;
      throw Error(errors[result] ?? "Unexpected installer response.");
    }
    if (stage === "ready" && output.includes("PB_READY")) return output;
  }
  throw Error("Setup timed out. Check Settings → Plugins before retrying.");
}

async function destination(api: Api, id: string, update: boolean) {
  if (!/^srv_[\w-]{1,128}$/.test(id) || (await api.hosts.list()).self.serverId !== id)
    throw Error("Host or plugin status changed. Refresh the host list.");
  const { config } = await api.config.get();
  const entry = config.plugins?.["port-bridge"];
  if (update && config.pluginsEnabled && !config.plugins?.["relay-ports-poc"] &&
      entry?.source === "directory" && entry.enabled !== false && entry.path) return entry.path;
  if (!update && checkConfig(config) === "Not installed") return undefined;
  if (entry && entry.source !== "directory" && update) throw Error("Use Paseo’s plugin manager for managed installations.");
  throw Error("Host or plugin status changed. Refresh the host list.");
}

async function transfer(api: Api, id: string, workspaceId: string, pkg?: Package, checked?: Checked) {
  const mode = !pkg ? "inspect" : checked ? "update" : "install";
  const dir = await destination(api, id, mode !== "install");
  if (checked && (dir !== checked.dir || compareVersions(VERSION, checked.version) <= 0))
    throw Error(errors.changed);
  const profile = checked?.profile ?? "runtime";
  const options = { mode, dir, profile, minimum, version: VERSION, before: checked?.version, hash: checked?.hash };
  const t = await api.terminals.create({ workspaceId, name: "Port Bridge · " + mode,
    command: "node", args: ["-e", receiver, id, pkg?.sha256 ?? "-", String(pkg?.payload.length ?? 0),
      JSON.stringify(profile === "bundle" ? bundleFiles : runtimeFiles), JSON.stringify(options)],
    size: { rows: 24, cols: 150 } });
  let committing = false;
  const done = () => { committing = false; };
  try {
    if (!pkg) {
      const output = await wait(t, "checked", done);
      const match = /PB_CHECK:([\d.]+):(bundle|runtime):([a-f0-9]{64})/.exec(output);
      if (!dir || !match || compareVersions(VERSION, match[1]!) <= 0) throw Error(errors.version);
      return { dir, version: match[1]!, profile: match[2] as Profile, hash: match[3]! };
    }
    await wait(t, "ready", done);
    if (await destination(api, id, !!checked) !== dir) throw Error(errors.changed);
    for (let i = 0; i < pkg.payload.length; i += 2048) {
      const part = pkg.payload.slice(i, i + 2048);
      if (t.write(part) !== part.length) throw Error("Transfer interrupted.");
    }
    committing = true;
    await wait(t, "ok", done);
  } finally {
    // Losing the terminal connection during a swap must not kill rollback.
    // The receiver exits on its own after returning the result.
    if (!committing) await t.kill().catch(() => {});
  }
}

export type Repair = {
  action: "restore" | "rollback" | "reload" | "unlock";
  token: string; version: string; dir?: string;
};

// A broken destination may have no live plugin subscription. Use the same
// trusted workspace and daemon checks as setup, without sending a package.
export async function recovery(api: Api, id: string, workspaceId: string, confirm?: Repair): Promise<Repair> {
  const { config } = await api.config.get();
  const dir = await destination(api, id, !!config.plugins?.["port-bridge"]);
  if (confirm && confirm.dir !== dir) throw Error(errors.changed);
  const options = { mode: confirm ? "recover" : "review", dir, token: confirm?.token };
  const t = await api.terminals.create({ workspaceId, name: "Port Bridge · recovery",
    command: "node", args: ["-e", receiver, id, "-", "0", "[]", JSON.stringify(options)],
    size: { rows: 24, cols: 150 } });
  let committing = !!confirm;
  try {
    const output = await wait(t, confirm ? "ok" : "checked", () => { committing = false; });
    if (confirm) return confirm;
    const match = /PB_REPAIR:(restore|rollback|reload|unlock):([\d.]+):([a-f0-9]{64})/.exec(output);
    if (!match) throw Error(errors.changed);
    return { dir, action: match[1] as Repair["action"], version: match[2]!, token: match[3]! };
  } finally {
    if (!committing) await t.kill().catch(() => {});
  }
}

export async function inspectUpdate(api: Api, id: string, workspaceId: string): Promise<Checked> {
  const result = await transfer(api, id, workspaceId);
  if (!result) throw Error(errors.changed);
  return result;
}

export async function install(api: Api, id: string, workspaceId: string, pkg: Package, checked?: Checked) {
  if (id === pkg.source || pkg.version !== VERSION || !/^[a-f0-9]{64}$/.test(pkg.sha256)
      || pkg.payload.length > 800000 || !/^[A-Za-z0-9+/]+=*$/.test(pkg.payload)) throw Error("Invalid installation request.");
  await transfer(api, id, workspaceId, pkg, checked);
}
