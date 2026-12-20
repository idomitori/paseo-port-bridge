# Working on Port Bridge

Port Bridge is a Paseo plugin for private TCP forwarding over existing Paseo connections. Start with [README.md](README.md). [docs/agents.md](docs/agents.md) describes the tools the plugin exposes to users, not instructions for developing it.

## Before editing

- Check `git status -sb`. Keep changes focused and preserve unrelated work. Write UI strings, documentation and commit messages in English.
- A checkout can be a **live plugin installation**. Use `paseo plugin ls port-bridge` to check the source before live testing. Never edit a Paseo-managed Git, npm or registry installation. Use a disposable checkout or worktree for experiments.
- Local tests do not require a running daemon. Do not enable plugins, change agent access, edit real routes, reload installations or run traffic benchmarks without authorization. Reloading interrupts active connections.

## Where changes belong

- `index.client.tsx` and `index.server.ts` register the plugin. Keep UI and transport logic in `client/` and `server/`; put shared contracts, validation and wire formats in `shared/`.
- `client/connections.ts`, `client/tunnel.ts` and `client/pipe.ts` coordinate Desktop hosts and move bytes. `server/coordinator.ts` assigns ownership; `server/endpoint.ts` owns sockets. See [technical notes](docs/technical.md).
- `client/panel.ts` is shared by Desktop and mobile. Use Paseo UI components and icons. Keep Node APIs out of client code, except inside the standalone receiver program in `client/receiver.ts`.
- Check the installed SDK types and `paseo-plugin.json` minimum version before adopting an API. Use public exports, not Paseo internals. If an in-memory client contract becomes incompatible, review the versioned registry key in `index.client.tsx` for hot reloads.

## Invariants to preserve

- **Source** runs the service. **Destination** opens the listener and stores the rule. Both sockets use IPv4 loopback (`127.0.0.1`). Never silently fall back to a public interface, SSH or a separate relay.
- One Desktop window owns each active forward. Mobile and agent tools control routes; they do not carry TCP traffic. Only Auto routes may restart after owner loss.
- Turning Auto off keeps the listener running. Stop disables Auto but keeps the rule. Start does not change Auto. The transfer window is independent of auto-connect.
- Port discovery is advisory. Keep manual input available. A successful bind confirms a listener, not service health. On remap, bind before saving, preserve existing streams and leave the old mapping intact on failure.
- Preserve ordered delivery, backpressure, half-close and cleanup on cancellation. Do not replay mutations after a timeout; check the resulting state first.
- Check agent permissions on the agent's host at every call and fail closed on unreadable settings. Keep explicit confirmation, integrity checks, backup and recovery safeguards for remote setup. See [host setup](docs/hosts.md).

## Verification

Use Node.js 22.18+ and npm. In a fresh checkout, run `npm ci --ignore-scripts`. For code changes, add a focused regression test, then run:

```sh
npm run typecheck
npm test
npm run test:sdk
```

- `npm test` lists files explicitly. Register new suites in `package.json`. Use ephemeral loopback ports, temporary directories and fake CLI responses, never a developer's saved settings. Resolve temporary home paths with `realpathSync` before testing the installer.
- For UI changes, check narrow and wide layouts, light and dark themes, keyboard focus and the mobile controller where applicable. Distinguish mocks from real Desktop, Relay and device tests in your report.
- For packaging, dependency or file layout changes, run the same check as CI from the repository root:

```sh
npm pack --dry-run --json --ignore-scripts --offline | node .github/scripts/check-package.mjs
```

## Distribution and Git

- Git source, npm package contents and host-to-host installs differ. Review `runtimeFiles` and `bundleFiles` in `shared/distribution.ts` when adding files. The receiver expects an exact ordered list of UTF-8 files. Do not glob the checkout or require missing binary assets in the manifest.
- Keep `package.json`, the lockfile and `VERSION` in `shared/distribution.ts` aligned. Do not bump versions for routine edits. Update the relevant guide when behavior changes; keep the README short.
- Review the diff before committing. Keep private notes, host IDs, credentials, real screenshots, receipts and route settings out of Git. Use sample data in public examples. Push, tag publication and catalog submission require explicit approval.
