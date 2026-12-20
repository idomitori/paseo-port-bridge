# <img src="assets/icon.png" width="42" height="42" align="absmiddle" alt=""> Port Bridge

Forward TCP ports privately over the connections Paseo Desktop already
has to your hosts. No SSH, VPN, separate tunneling service or public URL
is needed.

Suppose a web app listens on `127.0.0.1:5173` on your Linux server.
With Port Bridge, you can open `http://127.0.0.1:3000/` on your Windows
workstation without changing how the app listens. This works for other
TCP services too.

```text
Workstation                 Paseo Desktop                  Dev server
127.0.0.1:3000  <-------->  existing connections  <------>  127.0.0.1:5173
(destination)               direct or via Relay             (source)
```

Install the same version of Port Bridge on both trusted hosts (Paseo
0.21.5 or later) and connect them in one Desktop window. Paseo chooses
the transport. Port Bridge does not open a separate connection between
the hosts. Any local process on the destination can use the forwarded
port, so keep service authentication enabled.

## Install from GitHub

**0.6.1 · Public beta.** Paseo plugins run without a sandbox. Review the
source first. With plugins enabled, run these commands on each host:

```sh
paseo plugin add git:idomitori/paseo-port-bridge --ref v0.6.1
paseo plugin ls port-bridge
```

Use Paseo to update Git installations. For development or to copy the
plugin to another host from the **Hosts** panel, use a
[local directory installation](#local-installation) instead.

## First forward: Linux to Windows

![Map port 5173 on Dev server to port 3000 on Workstation](assets/desktop.png)

1. Connect the two hosts in one Paseo Desktop window. Open **Port Bridge**
   and check that **Hosts** shows both as **Ready**.
2. Select **+ Add forward**. Set **Source host** to Dev server and **Port**
   to `5173`. Set **Destination host** to Workstation and **Map to port** to
   `3000`. Select **Forward port**.
3. On Workstation, visit `http://127.0.0.1:3000/`. For a non-HTTP service,
   point its usual client at the same host and port instead.
4. Select **Stop** to close the listener and disable automatic restart.
   **More → Delete** also removes the saved rule.

Keep Desktop open. Port Bridge uses a shared Desktop JavaScript context
that is not a guaranteed cross-host API. It is not a daemon-only tunnel.
The phone UI can control the forward but cannot open it on the phone.

## Local installation

On each trusted host, review the source and run the following from the
project root (PowerShell: use `$PWD.Path` instead of `"$PWD"`):

```sh
paseo plugin install "$PWD"
paseo plugin ls port-bridge
```

Paseo plugins run without a sandbox. Only bridge hosts and services you
trust. A loopback listener is not an authentication mechanism.

If upgrading from `relay-ports-poc`, back up the destination settings,
disable the old plugin on both hosts before switching, and remove it only
after checking the new forwards. Port Bridge reads the existing settings
without rewriting them. Do not run both versions at once.

## Install on another host

Open **Hosts** to see all hosts known to the Paseo app, including offline ones.
**Ready** means Port Bridge's control subscription is live. A configured plugin
is not necessarily ready. Status checks use the authenticated SDK, not a port
scan. Only ready hosts can be selected in **+ Add forward**.

For an online host with plugins enabled and no installation, choose **Install…**.
Review the source host, destination, version and SHA-256. Select a trusted
workspace on the destination to confirm, or cancel. The destination needs
Node.js and the Paseo CLI on PATH. The temporary terminal runs a fixed Node
receiver, checks the local daemon ID and package digest, writes only the listed
runtime files to a new `~/.port-bridge-XXXXXX` directory, then runs the CLI to
install and reload the plugin. No SSH, public registry or project edits are
needed. The source must be a directory installation. This copies the files
currently on disk, including local edits. A checksum verifies transfer integrity,
not the author's identity. Trust the source before installing.

A first-time install never enables plugins globally, replaces an installation or
applies updates automatically. If setup is interrupted, check **Settings → Plugins**
and refresh before retrying. Offline hosts cannot be inspected. An installed
host may need a plugin reload before it appears as ready.

## Versions and confirmed updates

**Hosts** shows the running Port Bridge version reported by each ready host
starting with 0.5.0. Mobile shows versions but cannot install code. Offline
hosts and builds without version metadata are not assumed to be up to date.

1. In Desktop, select a trusted, newer directory installation in the screen
   header. It is the **source** of the update, not necessarily a route endpoint.
2. In **Hosts**, choose **Update…** on an older host. Use **Check version…**
   for an unversioned build. Choose a trusted workspace for the read-only
   check. This uses a temporary terminal, Node.js and the local Paseo CLI.
3. Review both hosts, versions, package digest and destination directory.
   Only **Back up and update** replaces files. Reloading interrupts TCP
   sessions; only Auto forwards reconnect. Wait for the new version and
   **Ready**, then verify the application on the destination.

Updates require an enabled, running, clean directory installation and a
strictly newer stable version. The receiver checks the daemon ID, minimum
Paseo version and file fingerprint again just before switching. Managed
Git, npm and registry installs must use Paseo's own updater. Development
checkouts with extra files, local changes or symlinks are not replaced.
Port Bridge accepts its own installation receipts or the exact archived
0.4.0 runtime and complete bundle. A complete target requires a complete
source, including the allowlisted tests and lockfile. New runtime installs
never include these files. A receipt detects accidental edits; neither a
receipt nor a transfer hash authenticates the publisher.

The old directory stays in a sibling `.port-bridge-backup-*/previous`
folder. If reload or verification fails, the receiver attempts to restore
the previous directory and reload it. After an interruption or a failed
rollback, inspect the backup and **Settings → Plugins** before retrying.
Route settings are separate from the plugin directory and are not rewritten.

### Recover interrupted setup

Starting with a **0.5.1 or newer installer**, setup records the operation in
`~/.port-bridge-install.lock` on the destination before switching directories
or registering a plugin. If setup is interrupted, wait for the installer and
any Paseo CLI commands to exit. Do not delete the lock or move files by hand.

1. In Desktop, open **Hosts** from a working Port Bridge 0.5.1 or newer host.
   Choose **Recovery…** in the lower right, then **Check recovery…** on the affected host, even if its plugin is
   not ready. Select a trusted workspace for the read-only check.
2. Review the destination and proposed action. **Cancel** changes nothing.
   **Confirm recovery** repeats the checks and claims that specific operation.
   An interrupted update restores the verified previous version, retaining
   the replacement in the backup folder, or reloads the old version if
   already in place. A first install reloads a registered copy or clears
   the abandoned lock without registering or deleting staged files.
3. Check **Settings → Plugins**, the running version, **Ready** and each
   required service. Only Auto forwards reconnect after a reload.

A live or unverifiable owner, an unknown lock (including older installers),
a managed installation or unexpected file changes stop automated recovery.
Inspect the destination and backup manually in these cases. No recovery
is triggered by age alone. This handles process interruption, not disk loss.

## Usage

Open **Port Bridge** from any participating host. Paseo owns the screen header
and host picker; they do not choose either endpoint. Select **+ Add forward**,
choose the source host running the service, enter its TCP port and choose
where to listen. With just two hosts the other endpoint is preselected.
Leave **Map to port** blank for the same port or enter a different one.
Select **Forward port** to start.

On Desktop, host and port menus float over the table. Click outside or press
Escape to dismiss them. Use Tab to move through options and Enter to select.
After selecting an option or pressing Escape inside the menu, focus returns
to the host selector or the detected ports button. Focus the empty **Port** field to see listening ports.
On any device, use the arrow in the port field to open the suggestions.
Selecting a suggestion fills the field and closes the list. You can type any
valid port directly. The picker omits the current port and forwarded listeners.
It reads IPv4 loopback/wildcard listening ports on demand
from /proc/net/tcp on Linux, netstat on Windows or lsof on macOS. The list is advisory.
Manual source entry works if discovery fails, a Docker binding is missing,
or a service has not started yet. The editor checks the effective destination
port (including **Map to port**) before enabling **Forward port**. If it is
occupied, change the mapping or free the port and select **Recheck**.
The destination repeats the check before saving a new rule. Discovery does
not reserve a port: the actual listener bind is authoritative. If the check
is unavailable you can still try forwarding. A connected row means the tunnel is listening,
not that the application is healthy. **Open here** opens HTTP on the
computer running Desktop in one click. Use it only when this computer is the
destination; otherwise use the displayed address on the named destination.

Each destination owns up to 32 rows, stored as server IDs, port numbers and
auto flags and optional window sizes in `~/.relay-ports-<serverId>.json` in its user's home directory.
The prior single-port 18080 config is read as one automatic row. Its file
is not rewritten until a change is saved. The same source can feed multiple
ports. Destination port collisions and routing through another configured
forward are rejected. Only TCP over 127.0.0.1, not UDP or IPv6.

**Auto** retries failed forwards after 2, 8, 18 and then 30 seconds per
attempt. A confirmed listener must stay up for 30 seconds to reset the
backoff. Starting a subscription alone does not reset it.
Desktop also retries a missed host availability update with the latest
host list, without repeating user commands.
Turning **Auto** off leaves the current tunnel up. **Stop** closes only that row
and disables Auto. **More → Delete** removes it after confirmation.
**More** shows the destination address, traffic counters when available,
and transfer settings. Closing the screen does not stop forwarding. Reconnect does not restore
in-flight TCP transfers.

### Change a destination port

On Desktop or mobile, expand **More**, edit **Destination port** and select
**Apply**. **Reset** discards your draft. To return to a 1:1 mapping, enter
the source port. This changes neither the source nor the destination host.
Auto-connect and the transfer window are preserved. A stopped forward stays
stopped; a manual listener stays active without enabling Auto.

For a live forward, Port Bridge binds the replacement on the destination
before saving. If the bind or save fails, the old listener remains in place.
On success, new connections use the new port. Existing TCP connections
can finish on the original port without restarting the tunnel. Other
connected windows receive the new mapping. Use 0.6.0 or newer throughout.

## Multiple windows

Keep both endpoints connected in at least one Desktop window. Each destination
assigns each port to one connected window that also sees the source. Other
windows show the destination's listener state and can change the route without
starting a second listener. Traffic counters and local diagnostics belong to
the owner. If that window disconnects, another eligible window can restore
auto-connect routes. A manually started route is not automatically restarted.
Use matching plugin versions on both hosts.

## Mobile controller (iOS and Android)

<details>
<summary>Preview the mobile controls</summary>

![Edit the destination port from a phone](assets/mobile.png)

</details>

Open Port Bridge on a phone and select a trusted host that is also connected
in Paseo Desktop. That host relays control requests through a connected Desktop
window. The phone needs a connection to only that host, not to both endpoints.
Use the same plugin version on all participating daemons.

The list reflects the hosts visible to Desktop, not the phone's connection list.
You can create, map, start, stop, configure and delete forwards. A live Desktop
window is required. The controller refreshes about every five seconds when
open and after commands. A lost connection clears stale status and triggers
read-only retries. A command with a lost reply may already have applied.
No phone becomes a TCP relay or the owner of a listener. Installation, agent
permissions and synthetic transfers stay in the Desktop UI.

Only use this with trusted daemons and clients: authenticated plugin clients
on a participating host can control routes across the Desktop's connected
hosts. Agent tool grants are separate from interactive plugin access.

The displayed loopback address belongs to the **destination**, not the phone.
Paseo's [browser](https://paseo.sh/docs/browser) runs on Desktop.
The [plugin API](https://paseo.sh/docs/reference/plugins) exposes
`navigation.openBrowser` only in Electron. Native `DocumentFrame` accepts
local file URLs and disables scripts and navigation. There is no interactive
mobile HTTP preview or public URL fallback.

## Agent tools

Pi support for plugin tools requires Paseo 0.22.0 or later on the agent
host. Port Bridge has been tested with Pi on Paseo 0.22.1.

In **Port Bridge → Hosts → Agent access**, choose the agent's host in the
screen header. The setting is per daemon, not per workspace or per agent:

- **Off** rejects all Port Bridge tool calls.
- **Read only** (default) allows interactive agents to see connected bridge
  hosts, saved routes, listener state and local TCP port suggestions.
- **Manage** also permits these agents to change forwards across hosts visible
  to the connected Desktop and run speed tests. Only grant it on a trusted
  agent host. No tool installs plugins or changes access settings.

Tools use Paseo's native agent integration, subject to provider capabilities
and tool policy. They are not attached to background or history sessions.
Access is checked on each call; a listed tool can still be denied. After an
upgrade, start a new prompt in an idle session to pick up the definitions.

| Tool | Purpose |
| --- | --- |
| `port_bridge_list_hosts` | Ready hosts in a connected Desktop and the agent's own host ID |
| `port_bridge_discover` | IPv4 TCP suggestions on a source host |
| `port_bridge_list` | Saved routes and actual listener status |
| `port_bridge_forward` | Forward a port; defaults to the agent host as source, same destination port and auto-connect |
| `port_bridge_start` | Start a saved route without changing auto-connect |
| `port_bridge_stop` | Stop and disable auto-connect |
| `port_bridge_remove` | Remove a saved route |
| `port_bridge_configure` | Change auto-connect or transfer window |
| `port_bridge_speed_test` | Run a 60 MiB test or explicitly request a 320 MiB extended test |

Example: “Forward 5173 from this host to Windows.” The agent should first look
up server IDs and ask if the destination is ambiguous. Start and forward
require an active listener, not a healthy application. If a command times out
or is canceled after dispatch, inspect the route before retrying: a saved
change can survive a missing reply. A failed bind can leave a saved route.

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

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| **Check failed** | Verify the host connection and select **Hosts → Refresh**. This is not evidence that the plugin is missing. |
| **Installed · not ready** | Check the plugin status and logs on that host. Use matching versions, reload the plugin if needed, and keep both hosts connected in the same Desktop window. |
| Port in use | Try a different **Map to port** or change **More → Destination port**. A stopped row still reserves its mapping in Port Bridge. |
| **Active**, but the service does not respond | Test the service on the source's IPv4 loopback address. Check the protocol and the mapped port on the destination. **Open here** uses HTTP on the Desktop computer, not on a remote destination. |
| A command timed out | Refresh and check the saved rule and listener before trying again. A lost reply does not undo a change. |
| Host setup was interrupted | Wait for any active installer to finish. Use **Hosts → Recovery…** from another trusted host. Do not remove the lock by hand. |

## Transport and tests

Host entries share a registry in the Desktop JS realm, not a documented
cross-host SDK guarantee. Each entry uses only its own host's RPC and
subscriptions. Each tunnel uses a random session key, not isolation from
other trusted plugins. TCP uses ordered blocks of up to 64 KiB, 24 connections per tunnel and a 120s
idle timeout. OPEN may carry initial data within 15 ms. For development, use Node 22.18+ and run:

```sh
npm ci
npm run typecheck
npm test
npm run test:sdk
```

Windows and Linux have been exercised together with a Windows Desktop client.
macOS discovery is covered by parser fixtures, not a live macOS test.
Linux Desktop, physical phones and full multi-window handoff still need
on-device checks. The example images in the source repository use the
plugin components with sample data, not a live Desktop or phone capture.

## License

MIT. See [LICENSE](LICENSE). Port Bridge began as an exploration of
[Alessandro Cornacchia’s SSH port forwarding plugin](https://github.com/alessandrocornacchia/paseo-port-forward).
The original MIT notice is retained. Port Bridge uses Paseo connections,
not an SSH subprocess.
