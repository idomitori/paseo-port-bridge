# Changelog

## 0.6.5 — Public beta 2

Changes since [0.6.1](https://github.com/idomitori/paseo-port-bridge/releases/tag/v0.6.1):

- See whether the source port has a listener, independently of the destination's **Active** status. The list shows a process or service name when the source OS makes one available.
- Edit the destination port directly in the row. Select the globe to open the HTTP address on the computer running Desktop.
- Use the **Forward** switch to start or stop a forward. Stopping still disables auto-connect. Select **+** for auto-connect, statistics and diagnostics.
- Remove a forward with the trash icon and confirm in the same row. Cancel with Escape or a click outside on Desktop.
- Manual send window controls are hidden by default. Enable **Show transfer settings** in the plugin's settings to adjust the window in chunks. Existing overrides are preserved.
- Find setup, agent permissions and troubleshooting in the [guides](README.md#guides).

Update both hosts to the same version. Reloading interrupts active connections; only forwards with auto-connect enabled restart automatically. No manual migration of saved forwards is required.

## 0.6.1 — Public beta

Port Bridge forwards TCP ports over the connections Paseo Desktop already has to your hosts. The service stays on the source host. The destination listens on `127.0.0.1`, not a public interface.

- Create, stop, restart and remap forwards from Desktop or a mobile controller. Keep both hosts connected in one Desktop window.
- Move a live listener to a new port without dropping established connections. A failed bind or save leaves the original listener in place.
- Control forwards through agent tools with per-host **Off**, **Read only** and **Manage** access. Pi requires Paseo 0.22.0 or later on the agent host.
- Use the keyboard to select hosts and ports. Focus returns to the selector when you choose an option or dismiss its menu with Escape.
- Retry a timed-out host status check without restarting Desktop.

Tested with Windows Desktop and a Linux daemon. Physical mobile devices, macOS and Linux Desktop still need validation. See the [README](README.md) for setup, trust boundaries and known limitations.

## Development history

These are milestones from archived builds, not previous public releases. The first 21 Git commits reconstruct ten prototype snapshots and eleven versioned builds. Their author dates reflect archive timestamps. Each commit records the source archive name and SHA-256 digest.

| Build | Milestone |
| --- | --- |
| 0.6.0 | Edit a destination port while keeping the route and its settings. |
| 0.5.4 | Check destination ports before saving and back off failed reconnects. |
| 0.5.3 | Open host and port menus without shifting the table. |
| 0.5.2 | Align the compact editor with the forward list. |
| 0.5.1 | Recover interrupted updates, retry host announcements and settle canceled listener starts. |
| 0.5.0 | Show running versions and back up verified directory installations before updates. |
| 0.4.0 | Manage forwards from a phone without using it as a TCP relay. |
| 0.3.0 | Coordinate listener ownership across Desktop windows and expose agent tools. |
| 0.2.0 | Show host readiness and install on another trusted host with confirmation. |
| 0.1.0 | Package the standalone Port Bridge plugin after the Relay Ports prototype. |
