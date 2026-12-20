# Port Bridge

Port Bridge forwards TCP ports over the connections Paseo Desktop already
has to your hosts. You don't need SSH, a VPN or a separate tunneling
service, and no public URL is created.

For example, you can reach a Linux development server on port 5173 at
`127.0.0.1:3000` on a Windows workstation. This works with TCP clients,
not just browsers.

## How it works

The destination daemon listens on the chosen IPv4 loopback port. For each
connection, the source daemon connects to the service on its own loopback
interface. One Paseo Desktop window carries the byte streams between the
daemons over their existing Paseo connections, which may use Relay.
Closing the plugin screen is fine; closing the last eligible Desktop
window interrupts traffic. This design depends on the client entries
sharing a JavaScript context in Desktop, not a guaranteed cross-host API.

## Setup

Use Paseo 0.21.5 or later, with plugins enabled and the same Port Bridge
version on each trusted host. Keep both hosts connected in one Desktop
window. In **Hosts**, check that both are **Ready**. Choose **+ Add forward**,
select the host running the service, enter its port and choose a destination.
Leave **Map to port** blank to use the same number.

The transport has been exercised with Windows Desktop and a Linux daemon.
Port suggestions use Linux procfs, Windows netstat or macOS lsof. Manual
entry works without suggestions. macOS and Linux Desktop still need
on-device validation. The iOS and Android views are controllers, not
listeners or browsers; they have been tested with simulated devices.

## Controls and trust

- Select a destination port to change it. The **Forward** switch starts
  or stops the listener. Stopping disables auto-connect without deleting the
  row. Expand **+** for auto-connect, counters and diagnostics. Manual send
  window controls are optional in plugin settings. Diagnostics
  transfer about 60 or 320 MiB.
- The destination stores host IDs, ports and preferences in its user's
  home directory. Host status checks read Paseo configuration. The UI
  uses host names, versions, local TCP listeners, process or service
  names for source ports, and traffic counters.
  Payloads travel through Desktop; the plugin adds no analytics service.
- Interactive agent tools default to **Read only** for host, route and
  listening-port information. **Off** denies tool calls. **Manage** also
  allows route changes and speed tests across connected hosts. Information
  returned to an agent can reach its model provider. Pi requires Paseo
  0.22.0 or later on the agent host for plugin tools.
- Optional setup from a trusted directory installation uses Node.js and
  the Paseo CLI in a temporary terminal on the destination. It copies
  plugin code, not your workspace or saved forwards. Installation, updates
  and recovery require confirmation. Use Paseo for managed installations.
- Plugins run without a sandbox. Only connect trusted hosts and clients.
  Local processes can access the forwarded port. Keep service authentication
  enabled. Agent access settings do not restrict interactive plugin clients.

Only IPv4 loopback TCP is supported. There are up to 32 forwards per
destination and 24 concurrent connections per forward. Idle sockets close
after 120 seconds. Auto reconnects listeners, not existing TCP sessions.
