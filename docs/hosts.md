# Host setup and recovery

[Back to Port Bridge](../README.md)

For a Git installation, follow the [quick start](../README.md) on each
host and use Paseo to update it. Use a local directory instead if you
want to develop the plugin or copy it to another host from **Hosts**.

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
