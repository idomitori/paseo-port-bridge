# Transport, diagnostics and development

[Back to Port Bridge](../README.md)

## How traffic flows

```text
Workstation                 Paseo Desktop                  Dev server
127.0.0.1:3000  <-------->  existing connections  <------>  127.0.0.1:5173
(destination)               direct or via Relay             (source)
```

The destination listens on loopback. When a client connects, the source
opens a connection to its local service. Paseo Desktop carries the bytes
between the two hosts over its existing connections. Paseo chooses the
transport; Port Bridge does not force Relay.

Each host uses its own RPCs and subscriptions. The plugin instances share
a JavaScript context in Desktop to coordinate traffic. The Paseo SDK does
not guarantee this behavior. Random session keys identify tunnels but do
not isolate them from other trusted plugins.

Each tunnel supports up to 24 concurrent TCP connections. Port Bridge
transfers ordered chunks of up to 64 KiB and closes idle connections after
120 seconds. The opening message can include data received in the first 15 ms.

## Transfer window

The default is automatic. To tune it, open **Settings → Plugins → Port
Bridge** on the host selected in the screen header and enable **Show transfer
settings**. Then expand a forward with **+** and open **Transfer settings**.
Hiding the controls keeps existing overrides. To remove an override, select
**Auto** before hiding the controls.

The **Send window (chunks)** limits how many chunks can be awaiting confirmation per connection in
each direction. It does not change packet size or the operating system's
TCP window. A chunk holds up to 64 KiB, so a window of 16 allows up to
1 MiB per direction. Changes apply without restarting the tunnel.

Leave this on **Auto** unless you are tuning a specific forward. This is
independent of auto-connect. Auto starts at 16 chunks. When the stream fills its window,
stable median ACKs allow doubling up to 128; a sustained delay increase halves
the window (floor 8) and pauses growth for two rounds. Fixed choices range
from 8 to 256 chunks. The sender shares 1024 outbound slots across live TCP
streams (64 MiB of payload at full chunks, not a process memory limit).
Diagnostics have their own bounded sender, outside this TCP budget.

## Diagnostics

**+ → Run speed test** sends about 60 MiB plus framing and ACKs.
Five small samples give median ACK per direction; windows 1, 4 and 8
transfer 2 MiB each, 16, 32 and 64 transfer 8 MiB each. Rates use elapsed
time from first push to last ACK. Probes do not reach the service. They
are not raw network ping or capacity. The source logs aggregate timings.
**+ → Test limits** transfers 32 MiB for each of 32, 64, 128, 256 and Auto
in both directions (320 MiB total). Auto runs first and last on alternate
runs of the same tunnel to check for order effects. A separate 32-byte message every 32
chunks measures median ACK latency under load. This is a short synthetic
test, not a measurement of a specific website. Neither test changes settings.

## Development

For development, use Node 22.18+ and run:

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run test:sdk
```

## Platform coverage

GitHub Actions runs tests on Linux, Windows and macOS. These checks do
not exercise the Paseo desktop or mobile apps. We tested transfers with
Windows Desktop and a Linux daemon.
On macOS, CI checks discovery against a temporary loopback listener.
macOS and Linux Desktop, physical phones and full multi-window handoff still need
on-device checks. The example images in the source repository use the
plugin components with sample data, not a live Desktop or phone capture.
