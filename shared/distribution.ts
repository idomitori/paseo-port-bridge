// Report the running build, not a possibly edited package.json on disk.
export const VERSION = "0.6.0";
export type Profile = "runtime" | "bundle";

// Only stable major.minor.patch releases can be compared or deployed.
export function compareVersions(a: string, b: string) {
  const valid = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
  if (!valid.test(a) || !valid.test(b)) throw Error("Unsupported release version.");
  const parts = b.split(".").map(Number);
  for (const [i, value] of a.split(".").entries()) {
    const difference = Number(value) - parts[i]!;
    if (difference) return Math.sign(difference);
  }
  return 0;
}

// Never glob a working tree or copy host settings, credentials or dependencies.
export const runtimeFiles = [
  "paseo-plugin.json", "package.json", "LICENSE", "README.md",
  "index.client.tsx", "index.server.ts",
  "client/benchmark.ts", "client/connections.ts", "client/editor.tsx",
  "client/hosts.tsx", "client/install.ts", "client/receiver.ts", "client/inventory.ts", "client/pipe.ts",
  "client/panel.ts", "client/mobile.ts", "client/mobile-screen.tsx",
  "client/ports.tsx", "client/tunnel.ts", "client/web.ts",
  "server/agents.ts", "server/coordinator.ts", "server/budget.ts", "server/diagnostics.ts", "server/distribution.ts",
  "server/endpoint.ts", "server/listeners.ts", "server/ordered.ts", "server/preference.ts",
  "shared/actions.ts", "shared/contracts.ts", "shared/distribution.ts", "shared/routes.ts", "shared/window.ts", "shared/wire.ts",
] as const;

// Preserve the complete development bundle only when updating an existing
// clean bundle. Fresh installs receive only runtime files.
export const bundleFiles = [...runtimeFiles, ".gitignore", "tsconfig.json", "package-lock.json",
  "test/agents.mjs", "test/control.mjs", "test/hosts.mjs", "test/mobile.mjs",
  "test/restore.mjs", "test/transport.mjs", "test/window.mjs", "test/updates.mjs"] as const;

export type Package = { source: string; version: string; sha256: string; payload: string };
