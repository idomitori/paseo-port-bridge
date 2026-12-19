import { permissions } from "../shared/contracts";
import { useSettings, getPaseoClient, type PluginHostSummary, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Package } from "../shared/distribution";
import type { Connections } from "./connections";
import { checkConfig, inventory, type Check, type Entry } from "./inventory";
import { install } from "./install";

export function useInventory(hosts: readonly PluginHostSummary[], c: Connections) {
  const [revision, refresh] = useState(0);
  const [checks, setChecks] = useState(new Map<string, Check>());
  const pending = JSON.stringify(hosts.filter(h => h.status === "online" && !c.hosts.has(h.serverId))
    .map(h => h.serverId).sort());
  useEffect(() => {
    let current = true;
    setChecks(new Map());
    for (const id of JSON.parse(pending) as string[]) {
      void (async () => {
        let result: Check;
        try { result = checkConfig((await getPaseoClient(id).config.get()).config); }
        catch { result = "Check failed"; }
        if (current) setChecks(previous => new Map(previous).set(id, result));
      })();
    }
    return () => { current = false; };
  }, [pending, revision]);
  return { entries: inventory(hosts, c.hosts, checks), refresh: () => refresh(n => n + 1) };
}

export function hostInfo(h: Entry) {
  const platform = h.platform && ({ win32: "Windows", darwin: "macOS", linux: "Linux" }[h.platform] ?? h.platform);
  return [platform, h.status, h.id].filter(Boolean).join(" · ");
}

type Plan = { target: string; pkg: Package; workspaces: { id: string; name: string }[] };
type Props = {
  agentHost: string; entries: Entry[]; theme: PluginScreenProps["theme"]; refresh(): void;
  name(id: string): string; getPackage(): Promise<Package>;
};
export function HostList({ entries, theme, name, getPackage, refresh, agentHost }: Props) {
  const settings = useSettings(permissions);
  const [plan, setPlan] = useState<Plan>();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const colors = theme.colors;
  const muted = { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 13 };
  const row = { flexDirection: "row" as const, gap: 8, flexWrap: "wrap" as const, alignItems: "center" as const };
  const target = entries.find(h => h.id === plan?.target);
  const source = entries.find(h => h.id === plan?.pkg.source);
  const valid = target?.status === "Not installed" && source?.ready;

  async function run(label: string, action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(label);
    setMessage("");
    setPlan(undefined);
    try { await action(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Could not reach this host."); }
    finally { lock.current = false; setBusy(""); }
  }
  function prepare(id: string) {
    return run("Checking " + name(id) + "…", async () => {
      const { entries: spaces } = await getPaseoClient(id).workspaces.list();
      const workspaces = spaces.filter(s => !s.background && !s.archivingAt)
        .map(s => ({ id: s.id, name: s.title || s.name || s.workspaceDirectory }));
      if (!workspaces.length) throw Error("Open a workspace on the destination first.");
      setPlan({ target: id, pkg: await getPackage(), workspaces });
    });
  }
  function confirm(p: Plan, workspaceId: string) {
    if (!valid) return;
    return run("Installing on " + name(p.target) + "…", async () => {
      try {
        await install(getPaseoClient(p.target), p.target, workspaceId, p.pkg);
        setMessage("Installed on " + name(p.target) + ". Wait for Ready before forwarding.");
      } finally { refresh(); }
    });
  }
  function action(label: string, click: () => void, key?: string) {
    return <Pressable key={key} accessibilityRole="button" disabled={!!busy}
      onPress={click} style={{ padding: 8, opacity: busy ? 0.5 : 1 }}>
      <Text style={{ ...muted, color: colors.accent, fontWeight: "600" }}>{label}</Text>
    </Pressable>;
  }
  return <View style={{ padding: 12, gap: 6, backgroundColor: colors.surface1, borderRadius: 10 }}>
    <View style={{ ...row, justifyContent: "space-between" }}>
      <Text style={{ color: colors.foreground, fontWeight: "600" }}>Port Bridge hosts</Text>
      {action("Refresh", () => { setPlan(undefined); setMessage(""); refresh(); })}
    </View>
    {entries.map(h => <View key={h.id} style={{ ...row, paddingVertical: 5 }}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: colors.foreground }}>{name(h.id)}</Text>
        <Text selectable style={{ ...muted, color: h.ready ? colors.statusSuccess : muted.color }}>{hostInfo(h)}</Text>
      </View>
      {h.status === "Not installed" && action("Install…", () => void prepare(h.id))}
    </View>)}
    {entries.some(h => /disabled|not ready|failed/i.test(h.status)) &&
      <Text style={muted}>Check Settings → Plugins on the affected host, then refresh.</Text>}
    <Text style={{ color: colors.foreground, fontWeight: "600", marginTop: 10 }}>Agent access · {agentHost}</Text>
    <Text style={muted}>Applies to interactive agents on the host selected in the screen header.
      Read only includes hosts, forwards and listening ports. Manage allows changing forwards
      across connected hosts and running data transfers. Only enable it for trusted agents.</Text>
    {settings.status === "ready" ? <View style={row}>
      {(["off", "read", "manage"] as const).map(access =>
        <Pressable key={access} accessibilityRole="radio" accessibilityState={{checked: settings.values.access === access}}
          disabled={settings.saving || settings.values.access === access}
          onPress={() => void settings.save({ access }, settings.revision)}
          style={{ padding: 9, borderRadius: 6, backgroundColor: settings.values.access === access ? colors.accent : colors.surface2 }}>
          <Text style={{ ...muted, color: settings.values.access === access ? colors.accentForeground : colors.foreground }}>
            {access === "off" ? "Off" : access === "read" ? "Read only" : "Manage"}
          </Text>
        </Pressable>)}
    </View> : <Text style={muted}>{settings.status === "loading" ? "Loading…" : settings.error}</Text>}
    {!!settings.saveError && <Text style={muted}>{settings.saveError}</Text>}
    {!!busy && <Text style={muted}>{busy}</Text>}
    {!!message && <Text selectable style={muted}>{message}</Text>}
    {plan && <View style={{ gap: 6, padding: 10, backgroundColor: colors.surface0, borderRadius: 8 }}>
      <Text selectable style={{ color: colors.foreground }}>Install Port Bridge {plan.pkg.version} on {name(plan.target)} ({plan.target})?</Text>
      <Text selectable style={muted}>From {name(plan.pkg.source)} ({plan.pkg.source}) · SHA-256 {plan.pkg.sha256}</Text>
      <Text style={muted}>Trust this source only if you trust its code. Plugins run without a sandbox.
        This copies the runtime files into a new folder under the destination user’s home and runs
        Node.js and the Paseo CLI in a temporary terminal. No project files are changed.</Text>
      {valid ? <>
        <Text style={muted}>Choose a workspace to confirm and install:</Text>
        {plan.workspaces.map(w => action("Install via " + w.name, () => void confirm(plan, w.id), w.id))}
      </> : <Text style={muted}>Host state changed. Refresh and try again.</Text>}
      {action("Cancel", () => setPlan(undefined))}
    </View>}
  </View>;
}
