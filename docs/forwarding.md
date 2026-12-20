# Managing forwards

[Back to Port Bridge](../README.md)

## Create a forward

Open **Port Bridge** from any participating host. The host selected in the
screen header does not determine the source or destination. Select **+ Add forward**,
choose the source host running the service, enter its TCP port and choose
where to listen. With just two hosts the other endpoint is preselected.
Leave **Map to port** blank for the same port or enter a different one.
Select **Forward port** to start.

## Port suggestions and conflicts

On Desktop, host and port menus float over the table. Click outside or press
Escape to dismiss them. Use Tab to move through options and Enter to select.
After selecting an option or pressing Escape inside the menu, focus returns
to the host selector or the detected ports button.

Focus the empty **Port** field to see listening ports, or use its arrow to
open the suggestions.
Selecting a suggestion fills the field and closes the list. You can type any
valid port directly. The picker omits the current port and forwarded listeners.
It reads IPv4 loopback/wildcard listening ports on demand
from `/proc/net/tcp` on Linux, `netstat` on Windows or `lsof` on macOS. The list is advisory.
Manual source entry works if discovery fails, a Docker binding is missing,
or a service has not started yet.

The editor checks the effective destination
port (including **Map to port**) before enabling **Forward port**. If it is
occupied, change the mapping or free the port and select **Recheck**.
The destination repeats the check before saving a new rule. Discovery does
not reserve a port: the actual listener bind is authoritative. If the check
is unavailable you can still try forwarding.

**Active** means the tunnel is listening, not that the application is healthy.
The small circle below the row describes the **source** port. A filled
circle means a listener was found. Port Bridge shows the process name,
a system service name if available, or **Process unavailable** if the
owner is hidden. An empty circle means **Not listening**. **Listener
unknown** means no reliable snapshot is available yet.

While the list is open, Desktop checks configured ports about every ten
seconds per source using Linux `ss` (with a procfs fallback), Windows
`netstat` and `tasklist`, or macOS `lsof`. This is a best-effort view
of local sockets, not a connection test. The UI can receive short process
or service names, not command lines. Agent tools still list port numbers only.

The globe beside an active destination port opens an HTTP URL on the computer running Desktop. Use it only when this computer is the
destination; otherwise use the displayed address on the named destination.

## Saved forwards and auto-connect

Each destination saves up to 32 forwards in `~/.relay-ports-<serverId>.json`.
Each rule stores the source host ID, both ports, the Auto setting and an
optional transfer window.
The prior single-port 18080 config is read as one automatic row. Its file
is not rewritten until a change is saved. The same source can feed multiple
ports. Destination port collisions and routing through another configured
forward are rejected. Only TCP over 127.0.0.1, not UDP or IPv6.

The **Forward** switch starts or stops a forward. Switching it off also
disables auto-connect, but keeps the saved row. Switching it back on does
not change auto-connect.

Select **+** to see details. **Auto-connect** retries failed forwards after 2, 8, 18 and then 30 seconds per
attempt. A confirmed listener must stay up for 30 seconds to reset the
backoff. Starting a subscription alone does not reset it.
Desktop also retries a missed host availability update with the latest
host list, without repeating user commands.
Turning **Auto-connect** off leaves the current tunnel up. Details also
show the destination address and traffic counters when available.
To remove a forward, select the trash icon at the end of its row, then
**Delete**. Choose **Cancel** to keep it. On Desktop, Escape or clicking
outside the confirmation also cancels it. The manual
[send window](technical.md#transfer-window) is hidden by default.
Closing the screen does not stop forwarding. Reconnecting does not restore
in-flight TCP transfers.

## Change a destination port

On Desktop or mobile, select the port beside the destination host and type
a new number. Use the check mark or Enter to save; use the cross or Escape
to cancel. To return to a 1:1 mapping, enter
the source port. This changes neither the source nor the destination host.
Auto-connect and the transfer window are preserved. A stopped forward stays
stopped; a manual listener stays active without enabling Auto.

For a live forward, Port Bridge binds the replacement on the destination
before saving. If the bind or save fails, the old listener remains in place.
On success, new connections use the new port. Existing TCP connections
can finish on the original port without restarting the tunnel. Other
connected windows receive the new mapping. Use the same version on both hosts.

## Multiple windows

Keep both endpoints connected in at least one Desktop window. Each destination
assigns each port to one connected window that also sees the source. Other
windows show the destination's listener state and can change the route without
starting a second listener. Traffic counters and local diagnostics belong to
the owner. If that window disconnects, another eligible window can restore
auto-connect routes. Routes with Auto disabled stay stopped.
Use matching plugin versions on both hosts.

## Mobile controller

On iOS and Android, the phone controls forwards; it does not carry TCP traffic.

![Edit the destination port from a phone](../assets/mobile.png)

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

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| **Check failed** | Verify the host connection and select **Hosts → Refresh**. This is not evidence that the plugin is missing. |
| **Installed · not ready** | Check the plugin status and logs on that host. Use matching versions, reload the plugin if needed, and keep both hosts connected in the same Desktop window. |
| Port in use | Try a different **Map to port** or edit the port in the **To** row. A stopped row still reserves its mapping in Port Bridge. |
| **Active**, but the service does not respond | Test the service on the source's IPv4 loopback address. Check the protocol and the mapped port on the destination. The globe uses HTTP on the Desktop computer, not on a remote destination. |
| A command timed out | Refresh and check the saved rule and listener before trying again. A lost reply does not undo a change. |
| Host setup was interrupted | Wait for any active installer to finish. Use [**Hosts → Recovery…**](hosts.md#recover-interrupted-setup) from another trusted host. Do not remove the lock by hand. |

See also [transfer settings and diagnostics](technical.md#transfer-window).
