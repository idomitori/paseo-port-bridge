import { openExternalUrl, useHosts, useSettings, type PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { RoutePanel, Row } from "./panel";
import type { MobileController } from "./mobile";
import { actionsWidth, Toggle, Editor, PortMapping, portWidth } from "./editor";
import { HostList, hostInfo, useInventory } from "./hosts";
import type { Package, Profile } from "../shared/distribution";
import { slot, origin } from "../shared/routes";
import { setTooltip, watchDismiss } from "./web";
import { displaySettings } from "../shared/contracts";
import { AUTO_MAX, MAX_WINDOW } from "../shared/window";

type Props = PluginScreenProps & { connections: RoutePanel; mobile?: MobileController; hostError(): string; getSourceId?(): string | undefined; getPackage?(profile?: Profile): Promise<Package> };
function volume(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KiB" : (bytes / 1048576).toFixed(1) + " MiB";
}
function explain(message: string, port: number) {
  if (/EADDRINUSE/i.test(message)) return "Port " + port + " is in use on the destination host. Choose another port.";
  if (/another session/i.test(message)) return "Another Paseo window is already using this port.";
  return message;
}

function TransferSettings({ theme, row, c, context, mobile }: {
  theme: PluginScreenProps["theme"]; row: Row; c: RoutePanel; context: string; mobile: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { colors } = theme;
  const muted = { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 13 };
  const current = row.route.window ?? "auto";
  const label = current === "auto" ? "Transfer settings" : "Transfer settings · " + current + " chunks";
  const disabled = c.saving || !c.hosts.has(row.route.destination) || !!row.tunnel?.busy;
  return <View style={{ gap: 8 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={label + " · " + context}
      aria-expanded={open} onPress={() => setOpen(value => !value)}
      style={({pressed}) => ({ flexDirection: "row", alignItems: "center", alignSelf: "flex-start",
        minHeight: mobile ? 44 : 32, gap: 5, opacity: pressed ? 0.7 : 1 })}>
      <Text style={{ ...muted, flexShrink: 1 }}>{label}</Text>
      <Icon name={open ? "ChevronUp" : "ChevronDown"} size={16} color={muted.color} />
    </Pressable>
    {open && <>
      <Text style={muted}>Send window (chunks)</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={"Send window (chunks) · " + context}
        style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {(["auto", 8, 16, 32, 64, 128, MAX_WINDOW] as const).map(mode => {
          const selected = current === mode;
          return <Pressable key={mode} accessibilityRole="radio" aria-checked={selected}
            disabled={selected || disabled} onPress={() => void c.setWindow(row, mode)}
            style={{ borderRadius: 7, minHeight: mobile ? 44 : 32, minWidth: mobile ? 44 : 32,
              paddingHorizontal: 10, justifyContent: "center", alignItems: "center",
              backgroundColor: selected ? colors.accent : colors.surface2 }}>
            <Text style={{ ...muted, color: selected ? colors.accentForeground : colors.foreground }}>
              {mode === "auto" ? "Auto" : mode}
            </Text>
          </Pressable>;
        })}
      </View>
      <Text style={muted}>How many chunks each connection can send before waiting for confirmation, in each direction.
        {" "}Each chunk is up to 64 KiB. {current === "auto" ?
          "Auto adjusts between 8 and " + AUTO_MAX + " chunks." :
          "Up to " + volume(current * 65536) + " at once. Larger windows can increase latency."}</Text>
    </>}
  </View>;
}

function RowActions({ theme, compact, context, available, saving, confirm, setConfirm, remove, children }: {
  theme: PluginScreenProps["theme"]; compact: boolean; context: string; available: boolean; saving: boolean;
  confirm: string; setConfirm(id: string): void; remove(): void; children: React.ReactNode;
}) {
  // A removed or remapped row must not leave a future row armed for deletion.
  const id = useId();
  const confirming = confirm === id;
  const { colors } = theme;
  const [hover, setHover] = useState(false);
  const area = useRef<View>(null);
  const cancel = useRef<View>(null);
  const trash = useRef<View>(null);
  const restore = useRef(false);
  const size = compact ? 44 : 32;
  const label = "Delete forward · " + context;
  useLayoutEffect(() => {
    if (!confirming) {
      if (restore.current) trash.current?.focus();
      restore.current = false;
      return;
    }
    if (!available) { setConfirm(""); return; }
    // A second click or Enter at the original button must never delete.
    cancel.current?.focus();
    return watchDismiss(area.current, focus => { restore.current = focus; setConfirm(""); });
  }, [confirming, available, setConfirm]);
  const action = { minHeight: size, justifyContent: "center" as const, alignItems: "center" as const };
  const text = { fontSize: theme.fontSize?.sm ?? 13, fontWeight: "600" as const };
  return <View ref={area} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 4 }}>
    {confirming ? <>
      <Pressable key="confirm" accessibilityRole="button" accessibilityLabel={"Confirm deletion · " + context}
        disabled={!available || saving} onPress={remove} style={{ ...action, flex: 1 }}>
        <Text style={{ ...text, color: colors.statusDanger }}>Delete</Text>
      </Pressable>
      <Pressable key="cancel" ref={cancel} accessibilityRole="button" accessibilityLabel={"Cancel deletion · " + context}
        onPress={() => { restore.current = true; setConfirm(""); }} style={{ ...action, flex: 1 }}>
        <Text style={{ ...text, color: colors.foreground }}>Cancel</Text>
      </Pressable>
    </> : <>
      {children}
      <Pressable key="delete" accessibilityRole="button" accessibilityLabel={label}
        ref={node => { trash.current = node; setTooltip(node, label); }}
        disabled={!available || saving} onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
        onPress={() => { setHover(false); setConfirm(id); }}
        style={{ ...action, width: size, opacity: !available || saving ? 0.35 : 1 }}>
        {({ pressed }) => <Icon name="Trash2" size={16}
          color={hover || pressed ? colors.statusDanger : colors.foregroundMuted} />}
      </Pressable>
    </>}
  </View>;
}

export function Ports({ theme, layout, host, connections: c, mobile, hostError, getSourceId, getPackage }: Props) {
  const [, update] = useState(0);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState("");
  const [confirm, setConfirm] = useState("");
  const viewport = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const hosts = useHosts();
  const settings = useSettings(displaySettings);
  const manual = settings.status === "ready" && settings.values.manualWindow;
  // A phone can be paired to only one daemon. Reachability is determined
  // by Desktop's snapshot, not by the set of connections on the phone.
  const { entries, refresh } = useInventory(mobile ? [] : hosts, c);
  const connected = !mobile || mobile.status === "ready";
  const [showHosts, setShowHosts] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const ready = entries.filter(h => h.ready).length;
  useEffect(() => {
    if (mobile) return;
    c.refreshListeners();
    const timer = setInterval(() => { c.refreshListeners(); update(n => n + 1); }, 700);
    return () => clearInterval(timer);
  }, [mobile, c]);
  const rows = [...c.rows.values()];
  const count = rows.filter(r => c.active(r)).length;
  const compact = !!mobile || layout.compact || (width > 0 && width < 880);
  const inline = !compact && width >= 1080;
  const colors = theme.colors;
  const text = { color: colors.foreground, fontSize: theme.fontSize?.base ?? 14 };
  const muted = { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 13 };
  const line = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 };
  const border = { borderTopWidth: 1, borderTopColor: colors.border };
  const issue = c.error || hostError();
  const label = (id: string) => hosts.find(h => h.serverId === id)?.label || c.labels.get(id) || id;
  const name = (id: string) => entries.some(h => h.id !== id && label(h.id) === label(id))
    ? label(id) + " · " + id.slice(-5) : label(id);
  function button(title: string, action: () => void, kind: "primary" | "quiet" | "normal" = "normal",
      context?: string, expanded?: boolean, disabled = c.saving) {
    return <Pressable accessibilityRole="button" disabled={disabled}
      accessibilityLabel={context ? title + " · " + context : undefined}
      aria-expanded={expanded}
      onPress={() => { action(); update(n => n + 1); }}
      style={({pressed}) => ({ borderRadius: 7, minHeight: mobile ? 44 : undefined, justifyContent: "center", paddingVertical: 7, paddingHorizontal: 10,
        opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
        backgroundColor: kind === "primary" ? colors.accent : kind === "normal" ? colors.surface2 : undefined })}>
      <Text style={{ ...muted, textAlign: "center", fontWeight: "600",
        color: kind === "primary" ? colors.accentForeground : colors.foreground }}>
        {title}
      </Text>
    </Pressable>;
  }
  const actions = 238;
  function cells(source: string, port: string, destination: string, mapped: React.ReactNode, header = false) {
    const hostStyle = { ...(header ? muted : text), flex: 1 };
    const numberStyle = { ...(header ? muted : text), width: inline ? portWidth : 62 };
    const extra = inline ? actionsWidth - actions : 0;
    return <View style={{ ...line, flex: compact ? undefined : 1, flexDirection: compact ? "column" : "row", alignItems: "stretch" }}>
      <View style={{ ...line, flex: compact ? undefined : 1 }}>
        {compact && <Text style={{ ...muted, width: 36 }}>From</Text>}
        <Text style={hostStyle} numberOfLines={1} selectable>{source}</Text>
        <Text style={numberStyle} selectable>{port}</Text>
      </View>
      {!compact && <View style={{ width: 18, alignItems: "center", justifyContent: "center" }}>
        {!header && <Icon name="ArrowRight" size={16} color={muted.color} />}
      </View>}
      <View style={{ ...line, flex: compact ? undefined : 1, flexBasis: compact ? undefined : extra }}>
        {compact && <Text style={{ ...muted, width: 36 }}>To</Text>}
        <Text style={hostStyle} numberOfLines={1} selectable>{destination}</Text>
        <View style={{ ...line, width: compact ? undefined : inline ? portWidth + extra : 132, gap: compact ? 0 : 3 }}>
          {header ? <Text style={muted}>Port</Text> : mapped}
        </View>
      </View>
    </View>;
  }
  function render(row: Row) {
    const {route, tunnel: t} = row;
    const id = slot(route) + "/" + origin(route);
    const dest = c.hosts.get(route.destination);
    const online = dest && c.hosts.has(route.source);
    const active = c.active(row);
    const running = active || row.remote?.starting || (t && !t.stopped);
    const failure = row.remote?.error ?? (t?.stopped ? t.status : "");
    const metrics = t?.measurements;
    const stats = row.remote?.stats ?? t?.stats();
    const address = "127.0.0.1:" + route.mapped;
    const retry = row.retryAt ? Math.max(1, Math.ceil((row.retryAt - Date.now()) / 1000)) : 0;
    const state = active ? "Active" : !online ? "Offline" : running ? "Starting…" :
      retry ? (mobile ? "Retrying" : "Retry in " + retry + "s") : failure ? "Error" : "Stopped";
    const tone = active ? colors.statusSuccess : running || retry || !online ? colors.statusWarning :
      failure ? colors.statusDanger : colors.foregroundMuted;
    const show = expanded === id;
    const enabled = !!(running || retry);
    const listener = row.listener;
    const description = !c.hosts.has(route.source) ? "Source offline" :
      !listener ? "Listener unknown" : !listener.listening ? "Not listening" :
      listener.process || listener.service || "Process unavailable";
    const title = "Open http://" + address + "/ in this computer’s browser";
    const context = address + " on " + name(route.destination);
    function remove() {
      if (c.saving || !c.hosts.has(route.destination) || c.rows.get(slot(route)) !== row ||
          slot(row.route) !== slot(route)) return;
      setConfirm("");
      if (show) setExpanded("");
      void c.change(row, "delete");
    }
    return <View key={id} style={{ ...border, borderTopWidth: compact && rows[0] === row ? 0 : 1, gap: compact || show ? 8 : 2, paddingHorizontal: 12, paddingVertical: compact ? 10 : 7 }}>
      <PortMapping c={c} row={row} name={name(route.destination)} compact={compact} theme={theme}
        globe={active && !mobile && <Pressable accessibilityRole="button" accessibilityLabel={title}
          ref={node => setTooltip(node, title)}
          style={({pressed}) => ({ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}
          onPress={() => void openExternalUrl("http://" + address + "/").catch(() => {
            c.error = "Open " + address + " on the destination host.";
          })}>
          <Icon name="Globe" size={17} color={colors.accent} />
        </Pressable>}>
        {control => <View style={{ ...line, gap: compact ? 2 : 8, flexDirection: compact ? "column" : "row",
          alignItems: compact ? "stretch" : "center" }}>
          {cells(name(route.source), String(route.port), name(route.destination), control)}
          <View style={{ ...line, width: compact ? undefined : actions }}>
            <Text style={{ ...muted, color: tone, width: 100 }}>{state}</Text>
            <RowActions theme={theme} compact={compact} context={context}
              available={!!dest} saving={c.saving} confirm={confirm} setConfirm={setConfirm} remove={remove}>
              <Toggle theme={theme} label={"Forward " + context}
                hint={enabled ? "Stop forwarding and disable auto-connect" : "Start forwarding"}
                checked={enabled} disabled={!dest || (!enabled && !online) || c.saving} height={compact ? 44 : 32}
                toggle={() => void c.change(row, enabled ? "stop" : "start")} />
              <Pressable accessibilityRole="button" accessibilityLabel={(show ? "Collapse" : "Expand") + " details · " + context}
                aria-expanded={show} onPress={() => { setExpanded(show ? "" : id); setConfirm(""); }}
                style={({pressed}) => ({ marginLeft: "auto", width: compact ? 44 : 32, minHeight: compact ? 44 : 32,
                  alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
                <Icon name={show ? "Minus" : "Plus"} size={18} color={colors.foreground} />
              </Pressable>
            </RowActions>
          </View>
        </View>}
      </PortMapping>
      <View style={{ ...line, gap: 6 }}>
        {listener && <View style={{ width: 9, height: 9, borderRadius: 5, borderWidth: 1,
          borderColor: listener.listening ? colors.statusSuccess : muted.color,
          backgroundColor: listener.listening ? colors.statusSuccess : "transparent" }} />}
        <Text selectable numberOfLines={1} accessibilityLabel={"Source port " + route.port + ": " +
          (listener?.listening ? "listening, " : "") + description}
          style={{ ...muted, flex: 1, fontSize: 12 }}>{description}</Text>
      </View>
      {active && (show || !!mobile) && <View style={{ ...line, flexWrap: "wrap", gap: 10 }}>
        <Text selectable style={muted}>{address} on {name(route.destination)}</Text>
        {show && stats && <Text style={muted}>TCP: {stats.count}    ↓ {volume(stats.down)}    ↑ {volume(stats.up)}</Text>}
      </View>}
      {!!failure && <Text selectable accessibilityLiveRegion="polite" style={{ ...muted, color: colors.statusWarning }}>
        {explain(failure, route.mapped)}
      </Text>}
      {show && <View style={{ backgroundColor: colors.surface0, borderRadius: 8, padding: 12, gap: 12 }}>
        <Text selectable style={muted}>{name(route.source)} · {route.source}{"\n"}{name(route.destination)} · {route.destination}</Text>
        <Toggle theme={theme} label={"Auto-connect " + context} caption="Auto-connect"
          checked={route.auto} disabled={!dest || c.saving} height={mobile ? 44 : 32}
          toggle={() => void c.change(row, "auto")} />
        {manual ? <TransferSettings theme={theme} row={row} c={c} context={context} mobile={!!mobile} />
          : typeof route.window === "number" && <Text style={muted}>Send window: {route.window} chunks · Enable transfer settings in Settings → Plugins to change it.</Text>}
        {metrics && active && <>
          <Text style={text}>ACK ↓ {metrics.download.ackMs} ms · ↑ {metrics.upload.ackMs} ms</Text>
          {!!metrics.download.rates[0]?.loadedMs && <Text style={muted}>Values in parentheses: median small-message ACK under load (ms).</Text>}
          {[["Window", "↓ KiB/s", "↑ KiB/s"], ...metrics.download.rates.map((m, i) => {
            const format = (r: typeof m) => r.kibPerSec.toLocaleString("en-US") +
              (r.loadedMs ? " (" + r.loadedMs + ")" : "");
            return [m.width === "auto" ? "Auto" : String(m.width), format(m), format(metrics.upload.rates[i]!)];
          })].map(cells =>
            <View key={cells[0]} style={line}>{cells.map((v, i) =>
              <Text key={i} style={{ ...text, flex: 1, textAlign: i ? "right" : "left",
                fontWeight: cells[0] === (typeof route.window === "number" ? String(route.window) : "Auto") ? "700" : "400" }}>{v}</Text>)}</View>)}
        </>}
        {active && !t && <Text style={muted}>{mobile ? "Use the address on the destination host, not on this phone." :
          "Traffic is handled by another Desktop client."}</Text>}
        {active && !!t?.result && <Text style={muted}>{t.result}</Text>}
        {active && t && !t.busy && <View style={{ ...line, flexWrap: "wrap" }}>
          {button("Run speed test · 60 MiB", () => void t.test(), "normal", context)}
          {button("Test limits · 320 MiB", () => void t.test(true), "normal", context)}
        </View>}
      </View>}
    </View>;
  }
  return <ScrollView ref={viewport} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
    style={{ backgroundColor: colors.surface0 }} onLayout={e => setWidth(e.nativeEvent.layout.width)}
    contentContainerStyle={{ padding: compact ? 10 : 20, alignItems: "center" }}>
    <View style={{ width: "100%", maxWidth: 1320, gap: 10 }}>
      <View style={{ ...line, flexWrap: "wrap", justifyContent: "space-between" }}>
        <View style={{ ...line, maxWidth: "100%", flexWrap: "wrap", gap: compact ? 4 : 10, flexDirection: compact ? "column" : "row", alignItems: compact ? "flex-start" : "center" }}>
          <Text style={{ ...text, fontSize: theme.fontSize?.lg ?? 18, fontWeight: "700" }}>Port forwarding</Text>
          {connected && <Text style={muted}>{count} of {rows.length} active · {ready} of {entries.length} hosts ready</Text>}
          {mobile && <Text numberOfLines={1} style={muted}>Desktop control via {host.label}</Text>}
        </View>
        <View style={{ ...line, flexWrap: "wrap" }}>
          {mobile && button(mobile.refreshing ? "Checking…" : "Refresh", () => void mobile.refresh(), "quiet")}
          {connected && button(showHosts ? "Hide hosts" : "Hosts", () => setShowHosts(!showHosts), "normal", undefined, showHosts, c.saving || setupBusy)}
          {connected && !adding && button("+ Add forward", () => { c.error = ""; setAdding(true); }, "primary")}
        </View>
      </View>
      {!!issue && <Text selectable accessibilityRole="alert" style={{ ...text, color: colors.statusDanger }}>{issue}</Text>}
      {!connected && <Text accessibilityLiveRegion="polite" style={muted}>{mobile?.status === "loading" ? "Connecting to Desktop…" :
        "Desktop unavailable. Keep Paseo Desktop open with Port Bridge connected to this host and the other endpoint. Retrying automatically."}</Text>}
      {mobile && c.saving && <Text style={muted}>Applying changes…</Text>}
      {connected && ready < 2 && <Text style={muted}>{mobile ? "Connect both hosts in Paseo Desktop to add a forward." :
        "Two ready hosts are required. Open Hosts to check or install Port Bridge."}</Text>}
      {connected && showHosts && (mobile ? <View style={{ backgroundColor: colors.surface1, borderRadius: 10, padding: 12, gap: 10 }}>
        <Text style={text}>Connected in Desktop</Text>
        {entries.map(h => <View key={h.id}>
          <Text style={text}>{name(h.id)}</Text>
          <Text selectable style={muted}>{hostInfo(h)}</Text>
        </View>)}
      </View> : getPackage && <HostList onBusy={setSetupBusy} sourceId={getSourceId?.() ?? host.id} agentHost={host.label} entries={entries} theme={theme} refresh={refresh} name={name} getPackage={getPackage} />)}
      {adding && <Editor viewport={viewport} c={c} entries={entries} manage={mobile ? undefined : () => setShowHosts(true)}
        compact={compact} inline={inline} name={name} theme={theme} close={() => setAdding(false)} />}
      {connected && (!adding || rows.length > 0) && <View style={{ borderWidth: 1, borderRadius: 10, borderColor: colors.border, backgroundColor: colors.surface1 }}>
        {!compact && <View style={{ ...line, paddingHorizontal: 12, paddingVertical: 8 }}>
          {cells("From", "Port", "To", null, true)}
          <View style={{ ...line, width: actions }}>
            <Text style={{ ...muted, width: 100 }}>Status</Text>
            <Text style={muted}>Forward</Text>
          </View>
        </View>}
        {rows.length ? rows.map(render) :
          <Text style={{ ...muted, padding: 20 }}>Add a forward to access a service from another host.</Text>}
      </View>}
      {expanded !== "" && c.rows.size > 0 && <Text style={muted}>Auto-connect retries when both hosts are online. Switching a forward off also disables auto-connect.</Text>}
    </View>
  </ScrollView>;
}
