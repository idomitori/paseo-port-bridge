# Agent tools

[Back to Port Bridge](../README.md)

By default, interactive agents can **read** host names, port suggestions
and saved routes. Information returned to an agent may reach its model
provider. Choose **Off** to deny access or **Manage** to allow changes.
These settings do not restrict people using the Port Bridge UI.

Pi support for plugin tools requires Paseo 0.22.0 or later on the agent
host. Port Bridge has been tested with Pi on Paseo 0.22.1.

## Access levels

Open **Port Bridge**, select the agent's host in the screen header, then
open **Hosts → Agent access**. The setting is per daemon, not per workspace or per agent:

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

## Available tools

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

Example: “Forward port 5173 from this host to port 3000 on Workstation.” The agent should first look
up server IDs and ask if the destination is ambiguous. Start and forward
require an active listener, not a healthy application. If a command times out
or is canceled after dispatch, inspect the route before retrying: a saved
change can survive a missing reply. A failed bind can leave a saved route.
