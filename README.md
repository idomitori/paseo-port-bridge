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

## Diagnostics

**More → Run speed test** sends about 60 MiB plus framing and ACKs.
Five small samples give median ACK per direction; windows 1, 4 and 8
transfer 2 MiB each, 16, 32 and 64 transfer 8 MiB each. Rates use elapsed
time from first push to last ACK. Probes do not reach the service. They
are not raw network ping or capacity. The source logs aggregate timings.
The Windows one-shot .relay-ports-benchmark request accepts the Windows and
source server IDs (ASCII, separated by a space) for an existing 18080:18080
row only. A matching request less than 60 seconds old starts that row if
necessary and runs a test. It leaves the tunnel open until stopped.

## Transport and tests

Host entries share a registry in the Desktop JS realm, not a documented
cross-host SDK guarantee. Each entry uses only its own host's RPC and
subscriptions. Each tunnel uses a random session key, not isolation from
other trusted plugins. TCP permits 16 ordered blocks of up to 64 KiB in
flight per direction per connection, 24 connections per tunnel and a 120s
idle timeout. OPEN may carry initial data within 15 ms. Use this folder's
devDependencies for npm run typecheck. npm test requires Node 22.18+.
