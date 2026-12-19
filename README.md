# Ports

Private loopback TCP forwarding between two connected Paseo hosts. Install
the same plugin on each participating trusted daemon (Paseo >=0.21.5). Keep
the host entries connected in one Desktop window. Paseo chooses its active
transport; this does not force Relay. The plugin does not use SSH or publish
a URL. The source must be able to reach the service at 127.0.0.1. Any local
process on the destination can access its forwarded ports.

## Usage

Open **Ports** from any participating host. Paseo owns the screen header
and host picker; they do not choose either endpoint. Choose **+ Add forward**. Select the host running the service, enter its TCP port, choose
where to listen, and optionally enter a different port in **Map to port**.
Select **Forward port** to start. With
just two hosts the other endpoint is preselected. A blank port maps 1:1.

The source picker reads IPv4 loopback/wildcard listening ports on demand
from /proc/net/tcp on Linux or netstat on Windows. The list is advisory.
Manual entry works if discovery fails, a Docker binding is missing, or a
service has not started yet. A connected row means the tunnel is listening,
not that the application is healthy. The browser link opens HTTP on the
computer running Desktop. For other destinations use 127.0.0.1 on that host.

Each destination owns up to 32 rows, stored as server IDs, port numbers and
auto flags in .relay-ports-<serverId>.json in its user's home directory.
The prior single-port 18080 config is read as one automatic row. Its file
is not rewritten until a change is saved. The same source can feed multiple
ports. Destination port collisions and routing through another configured
forward are rejected. Only TCP over 127.0.0.1, not UDP or IPv6.

**Auto** restores a row after startup/disconnect with a 2–30 s backoff.
Disabling it leaves the current tunnel up. **Stop** closes only that row
and disables auto. **More → Delete** removes it after confirmation.
Closing the screen does not stop forwarding. Reconnect does not restore
in-flight TCP transfers. Use a single Desktop window for this prototype.

## Transfer window

**More → Transfer window** applies per forward to both directions without
restarting the tunnel. It is separate from auto-connect. Existing rows default
to Auto. Each stream starts at 16 blocks. When the stream fills its window,
stable median ACKs allow doubling up to 128; a sustained delay increase halves
the window (floor 8) and pauses growth for two rounds. Fixed choices range
from 8 to 256 blocks. The sender shares 1024 outbound slots across live TCP
streams (64 MiB of payload at full blocks, not a process memory limit).
Diagnostics have their own bounded sender, outside this TCP budget.

## Diagnostics

**More → Run speed test** sends about 60 MiB plus framing and ACKs.
Five small samples give median ACK per direction; windows 1, 4 and 8
transfer 2 MiB each, 16, 32 and 64 transfer 8 MiB each. Rates use elapsed
time from first push to last ACK. Probes do not reach the service. They
are not raw network ping or capacity. The source logs aggregate timings.
**More → Test limits** transfers 32 MiB for each of 32, 64, 128, 256 and Auto
in both directions (320 MiB total). Auto runs first and last on alternate
runs of the same tunnel to check for order effects. A separate 32-byte message every 32
blocks measures median ACK latency under load. This is a short synthetic
test, not a measurement of a specific website. Neither test changes settings.
The Windows one-shot .relay-ports-benchmark request accepts the Windows and
source server IDs (ASCII, separated by a space) for an existing 18080:18080
row only. A matching request less than 60 seconds old starts that row if
necessary and runs a test. Append a third word, `limits`, for the extended test.
It leaves the tunnel open until stopped.

## Transport and tests

Host entries share a registry in the Desktop JS realm, not a documented
cross-host SDK guarantee. Each entry uses only its own host's RPC and
subscriptions. Each tunnel uses a random session key, not isolation from
other trusted plugins. TCP uses ordered blocks of up to 64 KiB, 24 connections per tunnel and a 120s
idle timeout. OPEN may carry initial data within 15 ms. Use this folder's
devDependencies for npm run typecheck. npm test requires Node 22.18+.
