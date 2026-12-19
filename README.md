# Ports

Windows 127.0.0.1:18080 → Linux 127.0.0.1:18080. No SSH or public URL.
Install this directory on both trusted daemons (Paseo >=0.21.5). Both host
entries must be running in one Desktop window. The Linux service must be
reachable from its daemon. The plugin uses Paseo's current connection,
not necessarily Relay. Local Windows processes can access the forwarded port.
Use only trusted hosts and a non-sensitive test service.

## Usage

Reload both plugins after updating. Open **Ports** on either host. Confirm
the target (IDs are under **Диагностика**), then use **Подключить** for a
temporary connection or enable **Автоподключение** to start and remember it.
**Открыть в браузере** opens the loopback address in the system browser.

Auto-connect stores only the two server IDs and fixed port in
`%USERPROFILE%\\.relay-ports-<Windows serverId>.json`. A new install has no
saved target. When both entries appear, the saved pair connects without
opening the panel. Failures retry after 2–30 seconds. Closing the panel does
not disconnect. Disabling auto-connect leaves the current session open;
**Остановить** closes it and removes the preference. Reconnecting creates
new TCP connections; in-progress transfers cannot be resumed automatically.
This requires a running Desktop client, not just the two daemons.

Under **Диагностика**, **Измерить скорость** sends about 60 MiB plus framing and ACKs.
It measures median DATA-to-ACK latency across five small packets each way,
then tests windows 1, 4, 8 (2 MiB each) and 16, 32, 64 (8 MiB each).
The rate is payload divided by elapsed time from first push to last ACK.
These probes use the same Desktop pipe and sender credit algorithm, but
never reach the HTTP server. Latency is not pure network RTT. The Linux
plugin logs aggregate timings. Repeat runs to check variability.

For a one-shot test without the UI, the Windows user can write a single
ASCII line containing the Windows and Linux daemon IDs separated by a space
to %USERPROFILE%\\.relay-ports-benchmark. The Windows plugin checks once a
second. It consumes a matching regular file less than 60 seconds old, starts
the named tunnel if idle and runs the test. This leaves the tunnel open
until Stop. A different active tunnel is never replaced. No shell commands,
custom ports or destination addresses are accepted. Use only one Desktop
window for this experimental feature.

## Transport

Host-specific entries share a registry in the Desktop JS realm. This is not
a documented cross-host SDK guarantee. Each entry uses only its own host's
subscription and RPC. The same 16-byte capability is checked for each frame;
this is not isolation from other trusted plugins. TCP uses 16 blocks of up
to 64 KiB in flight per direction per connection, up to 24 connections,
120 s idle timeout. Numbered blocks are written in order. Only contiguous
ACKs free slots. The listener waits up to 15 ms to combine OPEN with the
first data; server-first protocols still get a standalone OPEN.

## Development

Use this folder's devDependencies for npm run typecheck. npm test requires
Node 22.18+ and exercises loopback TCP and simulated RPC/subscribe delivery.
