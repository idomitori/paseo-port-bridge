# <img src="assets/icon.png" width="42" height="42" align="absmiddle" alt=""> Port Bridge

Port Bridge forwards TCP ports between hosts over your existing Paseo connections.
No SSH, VPN or separate tunneling service is needed. No public URL is created.

For example, a web app runs at `127.0.0.1:5173` on **Dev server**. Map it to
port `3000` and open `http://127.0.0.1:3000/` on **Workstation**.

![Forward port 5173 on Dev server to port 3000 on Workstation](assets/desktop.png)

## Install

Use Paseo 0.21.5 or later with plugins enabled. Either host can run just the
Paseo daemon started from the CLI. You need one Paseo Desktop window connected
to both hosts to carry traffic.

Plugins run without a sandbox. Review the source, then install the same
version on **both trusted hosts**:

```sh
paseo plugin add git:idomitori/paseo-port-bridge --ref v0.6.5
```

## Quick start

1. Connect both hosts in the same Paseo Desktop window. In **Port Bridge → Hosts**,
   check that both are **Ready**.
2. Select **+ Add forward**. Choose the **source** where the service runs and
   enter its port, or pick one from the suggestions.
3. Choose the **destination** where you'll connect. Leave **Map to port** blank
   to keep the same port, or enter a different one. Select **Forward port**.
4. On the destination, connect your browser or TCP client to the displayed address.

**Keep Desktop open.** You can close the Port Bridge screen or manage forwards
from your phone, but Desktop carries the traffic. Forwarded ports listen only
on `127.0.0.1` (IPv4 TCP). Other local processes can connect, so keep service
authentication enabled.

The destination saves your forwards in your home directory. The UI can show
source process names. Interactive agents have read-only access by default;
review [agent access](docs/agents.md) before sharing host or port details.

## Guides

- [Manage forwards](docs/forwarding.md) — remapping, auto-connect, mobile controls and troubleshooting.
- [Host setup](docs/hosts.md) — local installation, remote updates and recovery.
- [Agent tools](docs/agents.md) — read-only by default. Host and port details may reach the model provider.
- [Technical notes](docs/technical.md) — transport, diagnostics and development.

**Public beta.** Tested with Windows Desktop and a Linux daemon. See
[platform coverage](docs/technical.md#platform-coverage) for what's still unverified.

[MIT license](LICENSE) · Port Bridge began as an exploration of
[Alessandro Cornacchia’s SSH port forwarding plugin](https://github.com/alessandrocornacchia/paseo-port-forward).
