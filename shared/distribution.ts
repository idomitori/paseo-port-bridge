// Only runtime files are eligible for a host-to-host install. Never glob
// a working tree or copy a host's settings, credentials or dependencies.
export const runtimeFiles = [
  "paseo-plugin.json", "package.json", "LICENSE", "README.md",
  "index.client.tsx", "index.server.ts",
  "client/benchmark.ts", "client/connections.ts", "client/editor.tsx",
  "client/hosts.tsx", "client/install.ts", "client/inventory.ts", "client/pipe.ts",
  "client/panel.ts", "client/mobile.ts", "client/mobile-screen.tsx",
  "client/ports.tsx", "client/tunnel.ts", "client/web.ts",
  "server/agents.ts", "server/coordinator.ts", "server/budget.ts", "server/diagnostics.ts", "server/distribution.ts",
  "server/endpoint.ts", "server/listeners.ts", "server/ordered.ts", "server/preference.ts",
  "shared/actions.ts", "shared/contracts.ts", "shared/distribution.ts", "shared/routes.ts", "shared/window.ts", "shared/wire.ts",
] as const;

export type Package = { source: string; version: string; sha256: string; payload: string };
