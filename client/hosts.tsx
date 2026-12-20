import { permissions } from "../shared/contracts";
import { useSettings, getPaseoClient, type PluginHostSummary, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { VERSION, type Profile, type Package } from "../shared/distribution";
import type { RoutePanel } from "./panel";
import { checkConfig, canUpdate, inventory, type Check, type Entry } from "./inventory";
import { install, inspectUpdate, recovery, type Repair, type Checked } from "./install";

export function useInventory(hosts: readonly PluginHostSummary[], c: RoutePanel) {
  const [revision, refresh] = useState(0);
  const [checks, setChecks] = useState(new Map<string, Check>());
  const pending = JSON.stringify(hosts.filter(h => h.status === "online" && !c.hosts.has(h.serverId))
    .map(h => h.serverId).sort());
  useEffect(() => {
    let current = true;
    setChecks(new Map());
    const timers = (JSON.parse(pending) as string[]).map(id => {
      let pendingCheck = true;
      function finish(result: Check) {
        if (!current || !pendingCheck) return;
        pendingCheck = false;
        clearTimeout(timer);
        setChecks(previous => new Map(previous).set(id, result));
      }
      const timer = setTimeout(() => finish("Check failed"), 10000);
      void (async () => {
        try { finish(checkConfig((await getPaseoClient(id).config.get()).config)); }
        catch { finish("Check failed"); }
      })();
      return timer;
    });
    return () => { current = false; timers.forEach(t => clearTimeout(t)); };
  }, [pending, revision]);
  return { entries: inventory(hosts, c.hosts, checks), refresh: () => refresh(n => n + 1) };
}

export function hostInfo(h: Entry) {
  const platform = h.platform && ({ win32: "Windows", darwin: "macOS", linux: "Linux" }[h.platform] ?? h.platform);
  return [platform, h.status, h.ready ? h.version ? "v" + h.version : "Version unknown" : "", h.id].filter(Boolean).join(" · ");
}

type Workspace = { id: string; name: string };
type Plan = { target: string; workspaces: Workspace[] } & (
  { step: "review" } | { step: "recover"; repair: Repair; workspace: Workspace } |
  { step: "inspect" } | { step: "install"; pkg: Package } |
  { step: "update"; pkg: Package; checked: Checked; workspace: Workspace }
);
type Props = {
  onBusy(busy: boolean): void;
  sourceId: string; agentHost: string; entries: Entry[]; theme: PluginScreenProps["theme"]; refresh(): void;
  name(id: string): string; getPackage(profile?: Profile): Promise<Package>;
};
export function HostList({ onBusy, entries, theme, name, getPackage, refresh, agentHost, sourceId }: Props) {
  const settings = useSettings(permissions);
  const [plan, setPlan] = useState<Plan>();
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const colors = theme.colors;
  const muted = { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 13 };
  const row = { flexDirection: "row" as const, gap: 8, flexWrap: "wrap" as const, alignItems: "center" as const };
  const target = entries.find(h => h.id === plan?.target);
  const source = entries.find(h => h.id === sourceId);
  const available = !!source?.ready && source.version === VERSION;
  const repairable = (h: Entry) => h.id !== sourceId &&
    ["Not installed", "Installed · not ready", "Ready"].includes(h.status);
  const valid = available && !!target && !!plan &&
    (plan.step === "review" || plan.step === "recover" ? repairable(target) :
    (plan.step === "inspect" || plan.pkg.source === sourceId) &&
    (plan.step === "install" ? target.status === "Not installed" :
      canUpdate(target, sourceId) && (plan.step === "inspect" || !target.version || target.version === plan.checked.version)));

  async function run(label: string, action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    onBusy(true);
    setBusy(label);
    setMessage("");
    setPlan(undefined);
    try { await action(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not reach this host."); }
    finally { lock.current = false; setBusy(""); onBusy(false); }
  }
  function prepare(id: string, update = false, repair = false) {
    return run("Checking " + name(id) + "…", async () => {
      const api = getPaseoClient(id);
      if (update && (await api.config.get()).config.plugins?.["port-bridge"]?.source !== "directory")
        throw Error("Use Paseo’s plugin manager for managed installations.");
      const { entries: spaces } = await api.workspaces.list();
      const workspaces = spaces.filter(s => !s.background && !s.archivingAt)
        .map(s => ({ id: s.id, name: s.title || s.name || s.workspaceDirectory }));
      if (!workspaces.length) throw Error("Open a workspace on the destination first.");
      if (repair) setPlan({ step: "review", target: id, workspaces });
      else if (update) setPlan({ step: "inspect", target: id, workspaces });
      else setPlan({ step: "install", target: id, pkg: await getPackage("runtime"), workspaces });
    });
  }
  function confirm(p: Plan, workspace: Workspace) {
    if (!valid) return;
    if (p.step === "review") return run("Checking recovery…", async () => {
      const repair = await recovery(getPaseoClient(p.target), p.target, workspace.id);
      setPlan({ ...p, step: "recover", workspace, repair });
    });
    if (p.step === "recover") return run("Recovering…", async () => {
      try {
        await recovery(getPaseoClient(p.target), p.target, p.workspace.id, p.repair);
        setMessage(p.repair.action === "unlock" ? "Setup unlocked. No plugin was registered." :
          "Recovered " + name(p.target) + ". Wait for Ready and check the version.");
      } finally { refresh(); }
    });
    if (p.step === "inspect") return run("Verifying " + name(p.target) + "…", async () => {
      const checked = await inspectUpdate(getPaseoClient(p.target), p.target, workspace.id);
      if (target?.version && target.version !== checked.version)
        throw Error("The running version differs from the files. Reload the destination first.");
      const pkg = await getPackage(checked.profile).catch(e => {
        if (checked.profile === "bundle")
          throw Error("Updating a full bundle requires a complete source, including tests and the lockfile. " + String(e));
        throw e;
      });
      setPlan({ ...p, step: "update", workspace, checked, pkg });
    });
    const updating = p.step === "update";
    return run((updating ? "Updating " : "Installing on ") + name(p.target) + "…", async () => {
      try {
        await install(getPaseoClient(p.target), p.target, workspace.id, p.pkg, updating ? p.checked : undefined);
        setMessage((updating ? "Updated " : "Installed on ") + name(p.target) + " · v" +
          p.pkg.version + ". Wait for Ready before forwarding.");
      } finally { refresh(); }
    });
  }
  function action(label: string, click: () => void, key?: string, hostId?: string) {
    return <Pressable key={key} accessibilityRole="button" disabled={!!busy}
      accessibilityLabel={hostId ? label + " · " + name(hostId) : undefined}
      accessibilityState={{ disabled: !!busy }}
      onPress={click} style={{ padding: 8, opacity: busy ? 0.5 : 1 }}>
      <Text style={{ ...muted, color: colors.accent, fontWeight: "600" }}>{label}</Text>
    </Pressable>;
  }
  return <View style={{ padding: 12, gap: 6, backgroundColor: colors.surface1, borderRadius: 10 }}>
    <View style={{ ...row, justifyContent: "space-between" }}>
      <Text style={{ color: colors.foreground, fontWeight: "600" }}>Port Bridge hosts</Text>
      {action("Refresh", () => { setPlan(undefined); setMessage(""); refresh(); })}
    </View>
    <Text style={muted}>Source: {name(sourceId)} · v{VERSION}. Select another source in the screen header.</Text>
    {!available && <Text style={{ ...muted, color: colors.statusWarning }}>
      Setup unavailable. Select a ready host running v{VERSION} in the screen header.
    </Text>}
    {recoveryMode && <Text style={muted}>Choose a host to check for interrupted setup. No changes without confirmation.</Text>}
    {entries.map(h => <View key={h.id} style={{ ...row, paddingVertical: 5 }}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: colors.foreground }}>{name(h.id)}</Text>
        <Text selectable style={{ ...muted, color: h.ready ? colors.statusSuccess : muted.color }}>{hostInfo(h)}</Text>
      </View>
      {!recoveryMode && available && h.status === "Not installed" && action("Install…", () => void prepare(h.id), undefined, h.id)}
      {recoveryMode && available && repairable(h) && action("Check recovery…", () => void prepare(h.id, false, true), undefined, h.id)}
      {!recoveryMode && available && canUpdate(h, sourceId) &&
        action(h.version ? "Update…" : "Check version…", () => void prepare(h.id, true), undefined, h.id)}
    </View>)}
    {entries.some(h => h.status === "Check failed") &&
      <Text accessibilityLiveRegion="polite" style={muted}>Could not read host settings. Check the connection and select Refresh.</Text>}
    {entries.some(h => /disabled|not ready/i.test(h.status)) &&
      <Text style={muted}>Check Settings → Plugins on the affected host, then refresh.</Text>}
    <Text style={{ color: colors.foreground, fontWeight: "600", marginTop: 10 }}>Agent access · {agentHost}</Text>
    <Text style={muted}>Applies to interactive agents on the host selected in the screen header.
      Read only includes hosts, forwards and listening ports. Manage allows changing forwards
      across connected hosts and running data transfers. Only enable it for trusted agents.</Text>
    <View style={row}>
      {settings.status === "ready" ? <View accessibilityRole="radiogroup" accessibilityLabel={"Agent access on " + agentHost} style={row}>
        {(["off", "read", "manage"] as const).map(access =>
          <Pressable key={access} accessibilityRole="radio" aria-checked={settings.values.access === access}
            disabled={settings.saving || settings.values.access === access}
            onPress={() => void settings.save({ access }, settings.revision)}
            style={{ padding: 9, borderRadius: 6, backgroundColor: settings.values.access === access ? colors.accent : colors.surface2 }}>
            <Text style={{ ...muted, color: settings.values.access === access ? colors.accentForeground : colors.foreground }}>
              {access === "off" ? "Off" : access === "read" ? "Read only" : "Manage"}
            </Text>
          </Pressable>)}
      </View> : <Text style={muted}>{settings.status === "loading" ? "Loading…" : settings.error}</Text>}
      {available && entries.some(repairable) && <Pressable accessibilityRole="button"
        accessibilityHint="Check for an interrupted installation or update"
        aria-expanded={recoveryMode} disabled={!!busy}
        onPress={() => { setRecoveryMode(!recoveryMode); setPlan(undefined); setMessage(""); }}
        style={{ marginLeft: "auto", padding: 8, opacity: busy ? 0.5 : 1 }}>
        <Text style={muted}>{recoveryMode ? "Done" : "Recovery…"}</Text>
      </Pressable>}
    </View>
    {!!settings.saveError && <Text accessibilityRole="alert" style={{ ...muted, color: colors.statusDanger }}>{settings.saveError}</Text>}
    {!!busy && <Text accessibilityLiveRegion="polite" style={muted}>{busy}</Text>}
    {!!message && <Text selectable accessibilityLiveRegion="polite" style={muted}>{message}</Text>}
    {plan && (plan.step === "review" || plan.step === "recover" ? <View style={{ gap: 8, padding: 10 }}>
      <Text selectable style={{ color: colors.foreground }}>Recovery on {name(plan.target)} ({plan.target})</Text>
      {plan.step === "review" ? <Text style={muted}>
        Check for interrupted setup using Node.js and Paseo CLI in a trusted workspace. No changes yet.
      </Text> : <Text selectable style={muted}>
        {plan.repair.action === "unlock" ? "Clear the abandoned lock. Leave the unregistered files in place." :
          (plan.repair.action === "reload" ? "Reload the verified installation" :
          "Restore the previous installation and keep staged files") +
          " at " + plan.repair.dir + " (v" + plan.repair.version + "). This interrupts active sessions."}
        {" Via " + plan.workspace.name + "."}
      </Text>}
      {!valid ? <Text style={muted}>Host state changed. Check again.</Text> :
        plan.step === "recover" ? action("Confirm recovery", () => void confirm(plan, plan.workspace)) :
        plan.workspaces.map(w => action("Check via " + w.name, () => void confirm(plan, w), w.id))}
      {action("Cancel", () => setPlan(undefined))}
    </View> : <View style={{ gap: 6, padding: 10, backgroundColor: colors.surface0, borderRadius: 8 }}>
      <Text selectable style={{ color: colors.foreground }}>
        {plan.step === "inspect" ? "Check Port Bridge on " : plan.step === "update" ?
          "Update v" + plan.checked.version + " → v" + plan.pkg.version + " on " :
          "Install v" + plan.pkg.version + " on "}{name(plan.target)} ({plan.target})?
      </Text>
      {plan.step === "inspect" ?
        <Text style={muted}>Run a read-only check using Node.js and Paseo CLI in a temporary terminal.
          This checks the installed version, file integrity and compatibility. No update is applied.</Text> :
        <>
          <Text selectable style={muted}>From {name(plan.pkg.source)} ({plan.pkg.source}) · SHA-256 {plan.pkg.sha256}</Text>
          <Text style={muted}>Plugins run without a sandbox. Only continue if you trust this source and workspace.</Text>
          {plan.step === "update" ? <Text selectable style={muted}>
            Replace the verified {plan.checked.profile} at {plan.checked.dir} via {plan.workspace.name}.
            A backup is kept next to it. Reloading interrupts TCP sessions. Only Auto forwards reconnect.
          </Text> : <Text style={muted}>Copy runtime files into a new folder under the destination user’s home.
            A temporary terminal runs Node.js and Paseo CLI. No project files are changed.</Text>}
        </>}
      {valid ? (plan.step === "update" ?
        action("Back up and update", () => void confirm(plan, plan.workspace)) :
        plan.workspaces.map(w => action((plan.step === "inspect" ? "Check via " : "Install via ") + w.name,
          () => void confirm(plan, w), w.id))) :
        <Text style={muted}>Host state changed. Refresh and try again.</Text>}
      {action("Cancel", () => setPlan(undefined))}
    </View>)}
  </View>;
}
