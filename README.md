# Relay Ports PoC

Experimental single TCP forward: Windows 127.0.0.1:18080 → Linux 127.0.0.1:18080.
No SSH, public link, auto-start, discovery, or additional WebSocket listener.
Requires trusted plugins on both daemons and both hosts in the same Paseo Desktop
window. The Linux daemon must see the service in its own network namespace.
Use only a non-sensitive test service: any local Windows process can access this
port while the listener is active. Only use with trusted hosts and plugins.

## Manual check (after approval)

Use this directory, not the parent SSH plugin, as the plugin root on each host.
Use matching Paseo versions >=0.21.5 with binary subscriptions. Confirm the
remote connection uses Relay; the plugin uses the host's current transport,
not necessarily Relay. Keep the Desktop window open.

1. Check the service on Linux and ensure port 18080 is free on Windows.
2. Open Relay Ports PoC, select the Linux host and press **1**. Switch the
   screen's host picker to the local Windows daemon. Verify target name and ID.
3. If only step 1 appears again, stop: the two client entries may not share
   globalThis or the first entry was unloaded. Return to Linux and press Stop.
4. Press **2** on Windows. Check for Active on both sides. On failure check
   the Linux screen for the error. Try curl.exe -v http://127.0.0.1:18080/
   and compare with the Linux response. Then try the browser.
5. Press Stop. Confirm the listener disappears. Stop before changing hosts
   or sleeping the machine. Recovery after reconnect is not implemented;
   start a fresh session if the connection drops.

## Transport

The Desktop entries rendezvous through an experimental in-memory offer, not
a documented cross-host SDK feature. Each entry uses only its own host's
subscription and RPC. The Linux entry creates a random session key. Each
binary frame carries the key, opcode, connection ID and optional data. This
guards against stale frames, not malicious plugins sharing the runtime.
The bridge preserves order per connection and acknowledges data after the
opposite socket write. Limit: 24 connections, 120s idle timeout. One chunk
in flight per direction per socket favors bounded memory over throughput.

## Diagnostics

Update both hosts to this build. With the tunnel active, press **Run speed test**
on either host. Five 32-byte samples per direction give median DATA-to-ACK
latency. Eight sequential 64 KiB samples per direction give estimated single-stream
KiB/s (512 KiB divided by summed ACK times). This includes Desktop and RPC
processing, not control RPC gaps. It is not ICMP ping, HTTP TTFB or raw Relay
capacity. Synthetic frames never reach the test site or the TCP counters.
The panel counts observed TCP payload bytes and open streams since Start.
Linux plugin logs receive only the aggregate numbers. A timeout ends the test;
Stop ends both the test and the tunnel.

## Development

Separate SDK version from the parent project. With this folder's devDependencies
available, run npm run typecheck. npm test requires Node 22.18+ and uses only
ephemeral loopback ports. It exercises TCP endpoints and framing with simulated
RPC/subscription delivery, not Desktop, the Paseo loader, or Relay.
