import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { setTooltip, watchPicker } from "./web";
import { Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { PanelHost, RoutePanel, Row } from "./panel";
import type { Entry } from "./inventory";
import { conflict, portNumber, slot } from "../shared/routes";

export const actionsWidth = 362;
export const portWidth = 108;
const compactPortWidth = 104;

export function Toggle({ theme, checked, disabled, label, toggle, caption, height, hint }: {
  theme: PluginScreenProps["theme"]; checked: boolean; disabled: boolean; label: string;
  toggle(): void; caption?: string; height: number; hint?: string;
}) {
  const colors = theme.colors;
  return <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityHint={hint}
    ref={node => { if (hint) setTooltip(node, hint); }}
    aria-checked={checked} disabled={disabled} onPress={toggle}
    style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: height, opacity: disabled ? 0.5 : 1 }}>
    {caption && <Text style={{ color: colors.foreground, fontSize: theme.fontSize?.sm ?? 13,
      width: caption === "Auto-connect" ? 92 : undefined }}>{caption}</Text>}
    <View style={{ backgroundColor: checked ? colors.accent : colors.border, padding: 3,
      width: 34, borderRadius: 12, alignItems: checked ? "flex-end" : "flex-start" }}>
      <View style={{ width: 14, height: 14, borderRadius: 8,
        backgroundColor: checked ? colors.accentForeground : colors.foreground }} />
    </View>
  </Pressable>;
}

type Props = {
  viewport: RefObject<ScrollView | null>;
  inline: boolean;
  c: RoutePanel; entries: Entry[]; manage?(): void; theme: PluginScreenProps["theme"]; compact: boolean;
  close(): void; name(id: string): string;
};
type Side = "source" | "destination";

// Never probe by connecting or binding. Read only the destination's own
// listener table, and ignore results for a previous host or mapping.
function useDestinationPort(host: PanelHost | undefined, port: number) {
  const [revision, recheck] = useState(0);
  const [result, setResult] = useState<{
    host: PanelHost; port: number; revision: number; status: "busy" | "clear" | "unknown";
  }>();
  useEffect(() => {
    setResult(undefined);
    if (!host || !port) return;
    let live = true;
    const finish = (status: "busy" | "clear" | "unknown") => {
      if (!live) return;
      live = false;
      clearTimeout(limit);
      setResult({ host, port, revision, status });
    };
    const limit = setTimeout(() => finish("unknown"), 5000);
    const debounce = setTimeout(() => {
      void host.discover().then(ports => finish(ports.includes(port) ? "busy" : "clear"),
        () => finish("unknown"));
    }, 300);
    return () => { live = false; clearTimeout(debounce); clearTimeout(limit); };
  }, [host, port, revision]);
  const status = !host || !port ? "idle" :
    result && result.host === host && result.port === port && result.revision === revision ?
      result.status : "checking";
  return { status, refresh: () => recheck(n => n + 1) };
}

export function PortMapping({ c, row, name, compact, theme, globe, children }: {
  c: RoutePanel; row: Row; name: string; compact: boolean; theme: PluginScreenProps["theme"];
  globe: React.ReactNode; children(port: React.ReactNode): React.ReactNode;
}) {
  const { route } = row;
  const [draft, setDraft] = useState<string>();
  const trigger = useRef<View>(null);
  const submitAfterCheck = useRef(false);
  const mapped = portNumber(draft ?? String(route.mapped));
  const changed = mapped !== route.mapped;
  const destination = c.hosts.get(route.destination);
  const problem = !mapped ? "Enter a port between 1 and 65535." :
    !destination ? "Destination host offline." : changed ?
      conflict({ ...route, mapped }, [...c.rows.values()].filter(item => item !== row).map(item => item.route)) : "";
  const check = useDestinationPort(destination, changed && !problem ? mapped : 0);
  const warning = problem || (check.status === "busy" ? "Port " + mapped + " is in use on " + name + "." : "");
  const checking = check.status === "checking";
  const locked = c.saving || !!row.tunnel?.busy;
  const disabled = !changed || !!warning || checking || locked;
  const colors = theme.colors;
  const height = compact ? 44 : 32;
  const text = { color: colors.foreground, fontSize: theme.fontSize?.base ?? 14 };
  const context = route.mapped + " on " + name;
  const center = { minHeight: height, alignItems: "center" as const, justifyContent: "center" as const };
  const restore = useRef(false);
  function close() {
    submitAfterCheck.current = false;
    restore.current = true;
    setDraft(undefined);
  }
  useLayoutEffect(() => {
    if (draft === undefined && restore.current) {
      restore.current = false;
      trigger.current?.focus();
    }
  }, [draft]);
  function apply() {
    if (!disabled && !c.saving) void c.remap(row, mapped).then(ok => { if (ok) close(); });
  }
  // Enter can arrive before the debounce finishes. Never replay a command or
  // apply a different draft if the user types again while waiting.
  useEffect(() => {
    if (!submitAfterCheck.current || checking) return;
    submitAfterCheck.current = false;
    if (check.status === "clear") apply();
  });
  const control = draft === undefined ? <>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={"Edit destination port " + context}
      disabled={!destination || locked} onPress={() => setDraft(String(route.mapped))}
      style={({pressed}) => ({ ...center, flexDirection: "row", gap: 5, opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ ...text, width: Math.ceil(text.fontSize * 3.2), fontVariant: ["tabular-nums"] }}>{route.mapped}</Text>
      {!!destination && <Icon name="Pencil" size={13} color={colors.foregroundMuted} />}
    </Pressable>
    {globe}
  </> : <>
    <TextInput accessibilityLabel={"Destination port " + context} keyboardType="numeric" autoFocus
      value={draft} onChangeText={value => { submitAfterCheck.current = false; setDraft(value); }}
      onSubmitEditing={() => { if (checking) submitAfterCheck.current = true; else apply(); }}
      onKeyPress={e => { if (e.nativeEvent.key === "Escape" && !c.saving) { e.preventDefault(); close(); } }}
      selectTextOnFocus editable={!!destination && !locked} style={{ ...text, minHeight: height, width: 62,
        paddingHorizontal: 6, paddingVertical: 0, backgroundColor: colors.surface0, borderRadius: 6,
        borderWidth: 1, borderColor: warning ? colors.statusDanger : colors.accent }} />
    <Pressable accessibilityRole="button" accessibilityLabel={"Apply destination port " + context}
      disabled={disabled} accessibilityState={{ disabled, busy: checking }} onPress={apply}
      style={{ ...center, width: height, opacity: disabled ? 0.5 : 1 }}>
      <Icon name={checking ? "Clock" : "Check"} size={18} color={colors.accent} />
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={"Cancel port edit " + context} disabled={c.saving}
      style={{ ...center, width: height }} onPress={close}>
      <Icon name="X" size={17} color={colors.foregroundMuted} />
    </Pressable>
  </>;
  return <>
    {children(control)}
    {draft !== undefined && (!!warning || check.status === "unknown") &&
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text accessibilityLiveRegion="polite" style={{ ...text, flex: 1, color: warning ? colors.statusDanger : colors.statusWarning }}>
          {warning || "Port check unavailable. You can still try applying the change."}
        </Text>
        {(check.status === "busy" || check.status === "unknown") &&
          <Pressable accessibilityRole="button" disabled={c.saving} onPress={check.refresh} style={center}>
            <Text style={{ ...text, color: colors.accent }}>Recheck</Text>
          </Pressable>}
      </View>}
  </>;
}

export function Editor({ c, entries, manage, theme, compact, inline, name, close, viewport }: Props) {
  const hosts = entries.filter(h => h.ready);
  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [choose, setChoose] = useState<Side | "ports" | null>(null);
  const [filter, setFilter] = useState("");
  const [port, setPort] = useState("");
  const [mapped, setMapped] = useState("");
  const [auto, setAuto] = useState(true);
  const [revision, refresh] = useState(0);
  const [discovery, setDiscovery] = useState<{ host: string; ports: number[]; failed?: boolean }>();
  const from = hosts.some(h => h.id === source) ? c.hosts.get(source) : undefined;
  const to = hosts.some(h => h.id === destination) ? c.hosts.get(destination) : undefined;
  const trigger = useRef<View>(null);
  const popup = useRef<View>(null);
  const portButton = useRef<View>(null);
  function closePicker(restoreFocus: boolean) {
    // The port anchor contains both the field and the button. The anchor
    // itself cannot receive focus, and focusing the empty field reopens it.
    if (restoreFocus && Platform.OS === "web")
      (choose === "ports" ? portButton : trigger).current?.focus();
    setChoose(null);
  }
  const [placement, setPlacement] = useState({ above: false, room: 280 });
  useLayoutEffect(() => {
    if (!choose) return;
    if (choose === "ports" && !from) { setChoose(null); return; }
    if (Platform.OS !== "web") return;
    return watchPicker(trigger.current, popup.current, viewport.current?.getScrollableNode?.(),
      (above, room) => setPlacement({ above, room }), closePicker);
  }, [choose, compact, inline, viewport, from]);
  const color = theme.colors;
  const text = { color: color.foreground, fontSize: theme.fontSize?.base ?? 14 };
  const small = { color: color.foregroundMuted, fontSize: theme.fontSize?.sm ?? 13 };
  const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 };
  const height = compact ? 44 : 34;
  const box = { borderWidth: 1, borderColor: color.border, borderRadius: 6,
    backgroundColor: color.surface0, paddingHorizontal: 9, minHeight: height };
  useEffect(() => {
    let alive = true;
    setDiscovery(undefined);
    if (from) void from.discover().then(ports => {
      if (alive) setDiscovery({ host: from.id, ports });
    }).catch(() => {
      if (alive) setDiscovery({ host: from.id, ports: [], failed: true });
    });
    return () => { alive = false; };
  }, [from, revision]);

  const route = { source, destination, port: portNumber(port),
    mapped: portNumber(mapped.trim() || port), auto };
  const routes = [...c.rows.values()].map(r => r.route);
  const invalid = (port && !route.port) || (mapped.trim() && !route.mapped);
  const validation = invalid ? "Enter a whole number between 1 and 65535." :
    !from && source ? "Source host unavailable. Choose a ready host or check Hosts." :
    !to && destination ? "Destination host unavailable. Choose a ready host or check Hosts." :
    from && to && route.port ? conflict(route, routes) : "";
  const check = useDestinationPort(to, from && route.port && !validation ? route.mapped : 0);
  const busy = check.status === "busy";
  const checking = check.status === "checking";
  const problem = validation || (busy ?
    "Port " + route.mapped + " is in use on " + name(destination) + ". Choose another port in Map to port." : "");
  const ready = !!from && !!to && !!route.port && !problem && !checking && !c.saving;
  const found = discovery?.host === source ? discovery : undefined;
  const ports = (found?.ports ?? []).filter(n => n !== route.port &&
    !routes.some(r => slot(r) === source + ":" + n));
  const visible = entries.filter(h => !(choose === "destination" && h.id === source) &&
    (name(h.id) + " " + h.id).toLowerCase().includes(filter.trim().toLowerCase()));

  function pick(side: Side, id: string) {
    if (side === "source") {
      setSource(id);
      const others = hosts.filter(h => h.id !== id);
      if (others.length === 1) setDestination(others[0]!.id);
      else if (destination === id || !to) setDestination("");
    } else setDestination(id);
    setFilter("");
    closePicker(true);
  }
  function hostList(side: Side) {
    return <View style={{ ...box, padding: 5, gap: 4, flexShrink: 1 }}>
      {(entries.length > 4 || !!filter) && <TextInput style={{ ...box, ...text }} value={filter}
        accessibilityLabel="Search hosts" onChangeText={setFilter} placeholder="Search by name or ID"
        placeholderTextColor={color.foregroundMuted} />}
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 192 }}>
        {visible.map(h => {
          const selected = h.id === (side === "source" ? source : destination);
          return <Pressable key={h.id} accessibilityRole="button" disabled={!h.ready || c.saving}
            accessibilityState={{ selected, disabled: !h.ready || c.saving }}
            onPress={() => pick(side, h.id)} style={({ pressed }) => ({ ...row, paddingVertical: 5,
              paddingHorizontal: 4, minHeight: height, borderRadius: 5,
              backgroundColor: selected || pressed ? color.surface2 : undefined })}>
            <View style={{ width: 7, height: 7, borderRadius: 4,
              backgroundColor: h.ready ? color.statusSuccess : color.foregroundMuted }} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={{ ...text, fontWeight: "600" }}>{name(h.id)}</Text>
              <Text style={small}>{[h.platform === "win32" ? "Windows" : h.platform === "darwin" ? "macOS" : h.platform === "linux" ? "Linux" : h.platform, h.version && "v" + h.version, h.id].filter(Boolean).join(" · ")}</Text>
            </View>
            <Text style={{ ...small, color: selected ? color.accent : small.color }}>{selected && h.ready ? "Selected" : h.status}</Text>
          </Pressable>;
        })}
        {!visible.length && <Text style={small}>No matching hosts.</Text>}
      </ScrollView>
      {manage && entries.some(h => !h.ready) && <Pressable accessibilityRole="button" onPress={() => { setChoose(null); manage(); }}
        style={{ minHeight: height, justifyContent: "center" }}>
        <Text style={{ ...small, color: color.accent }}>Manage hosts</Text>
      </Pressable>}
    </View>;
  }
  function portList() {
    return <View style={{ ...box, paddingVertical: 4, flexShrink: 1 }}>
        <View style={row}>
          <Text style={{ ...small, flex: 1 }}>{!found ? "Finding TCP ports…" : found.failed ?
            "Discovery unavailable. Type a port." : !ports.length ?
            "No other ports detected. Type a port." : "Listening ports"}</Text>
          <Pressable accessibilityRole="button" disabled={!found} onPress={() => refresh(n => n + 1)}
            style={{ minHeight: height, justifyContent: "center" }}>
            <Text style={{ ...small, color: color.accent }}>Refresh</Text>
          </Pressable>
        </View>
        {!!ports.length && <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 100 }}
          contentContainerStyle={{ ...row, gap: 5, flexWrap: "wrap" }}>
          {ports.map(n => <Pressable key={n} accessibilityRole="button" disabled={c.saving}
            accessibilityLabel={"Use port " + n} onPress={() => { setPort(String(n)); closePicker(true); }}
            style={{ paddingHorizontal: 10, minHeight: compact ? 44 : 28, justifyContent: "center",
              borderRadius: 5, backgroundColor: color.surface2 }}>
            <Text style={text}>{n}</Text>
          </Pressable>)}
        </ScrollView>}
      </View>;
  }
  function picker(side: Side, showPorts: boolean) {
    const content = showPorts ? portList() : hostList(side);
    if (Platform.OS !== "web") {
      return <Modal open title={showPorts ? "Listening ports" : side === "source" ? "Source host" : "Destination host"}
        onOpenChange={open => { if (!open) setChoose(null); }}>
        <Modal.Content contentContainerStyle={{ padding: 10 }}>{content}</Modal.Content>
      </Modal>;
    }
    return <View ref={popup} style={{
      position: "absolute", zIndex: 2, maxHeight: placement.room,
      ...(placement.above ? { bottom: height + 4 } : { top: "100%", marginTop: 4 }),
      ...(showPorts ? { right: 0, width: "100%", maxWidth: 340 } :
        { left: 0, right: compact ? -(compactPortWidth + 8) : 0 }),
      borderRadius: 7, shadowColor: color.foreground, shadowOpacity: 0.15,
      shadowRadius: 12, shadowOffset: { width: 0, height: 4 },
    }}>{content}</View>;
  }
  function endpoint(side: Side) {
    const out = side === "destination";
    const id = out ? destination : source;
    const label = out ? "Destination host" : "Source host";
    const portLabel = out ? "Map to port" : "Port";
    const expanded = choose === side;
    const first = !out && !source && !choose;
    const showPorts = !out && !!from && choose === "ports";
    return <View style={{ flex: compact ? undefined : 1, zIndex: expanded || showPorts ? 1 : 0 }}>
      <View style={row}>
        <View style={{ flex: 1, gap: 4, zIndex: expanded ? 1 : 0 }}>
          <Text style={{ ...small, color: expanded || first ? color.accent : small.color }}>{label}</Text>
          <Pressable ref={expanded ? trigger : undefined} accessibilityRole="button" accessibilityLabel={label + ": " + (id ? name(id) : "Select host")}
            aria-expanded={expanded} disabled={c.saving} onPress={() => {
              setChoose(expanded ? null : side); setFilter("");
            }} style={{ ...box, ...row, borderColor: expanded || first ? color.accent : color.border }}>
            <Text numberOfLines={1} style={{ ...text, flex: 1, color: id ? color.foreground :
              first ? color.accent : color.foregroundMuted }}>{id ? name(id) : out ? "Select destination" : "Choose source host"}</Text>
            <Icon name={expanded ? "ChevronUp" : "ChevronDown"} size={16} color={expanded ? color.accent : small.color} />
          </Pressable>
          {expanded && picker(side, false)}
        </View>
        <View style={{ width: compact ? compactPortWidth : portWidth, gap: 4 }}>
          <Text style={small}>{portLabel}</Text>
          <View ref={showPorts ? trigger : undefined} style={{ ...row, ...box, gap: 0, paddingHorizontal: 0,
            borderColor: out && busy ? color.statusDanger : color.border }}>
            <TextInput style={{ ...text, flex: 1, minWidth: 0, minHeight: height - 2, paddingVertical: 0, paddingHorizontal: 7 }}
              accessibilityLabel={portLabel} keyboardType="numeric" editable={!c.saving}
              placeholder={out ? (route.port ? String(route.port) : "Same") : "e.g. 80"}
              placeholderTextColor={color.foregroundMuted} value={out ? mapped : port}
              onFocus={() => setChoose(Platform.OS === "web" && !out && from && !port ? "ports" : null)}
              onChangeText={v => {
                if (out) setMapped(v);
                else {
                  setPort(v);
                  setChoose(Platform.OS === "web" && from && !v ? "ports" : null);
                }
              }} />
            {!out && !!from && <Pressable ref={portButton} accessibilityRole="button" accessibilityLabel="Detected ports"
              aria-expanded={showPorts} disabled={c.saving}
              style={{ alignItems: "center", justifyContent: "center", width: compact ? 36 : 28, minHeight: height - 2 }}
              onPress={() => setChoose(showPorts ? null : "ports")}>
              <Icon name={showPorts ? "ChevronUp" : "ChevronDown"} size={16} color={showPorts ? color.accent : small.color} />
            </Pressable>}
          </View>
        </View>
      </View>
      {showPorts && picker(side, true)}
    </View>;
  }

  const actions = <View style={{ ...row, flexWrap: "wrap", width: inline ? actionsWidth : undefined, paddingTop: inline ? 21 : 0 }}>
      <Toggle theme={theme} checked={auto} disabled={c.saving} label="Auto-connect"
        caption={compact ? "Auto" : "Auto-connect"} height={height} toggle={() => setAuto(!auto)} />
      <View style={{ ...row, marginLeft: "auto" }}>
        <Pressable accessibilityRole="button" disabled={c.saving} onPress={close} style={{ paddingHorizontal: 8, minHeight: height, justifyContent: "center" }}>
          <Text style={text}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={!ready} accessibilityState={{ disabled: !ready }}
          onPress={async () => { if (ready && await c.addRoute(route)) close(); }}
          style={{ paddingHorizontal: 13, minWidth: 112, alignItems: "center", minHeight: height, justifyContent: "center",
            backgroundColor: color.accent, borderRadius: 6, opacity: ready ? 1 : 0.45 }}>
          <Text style={{ ...text, color: color.accentForeground, fontWeight: "600" }}>{checking ? "Checking…" : "Forward port"}</Text>
        </Pressable>
      </View>
    </View>;
  return <View style={{ gap: 10, padding: 12, zIndex: choose ? 1 : 0, backgroundColor: color.surface1,
    borderRadius: 9, borderWidth: 1, borderColor: color.border }}>
    <View style={{ ...row, zIndex: 1, flexDirection: compact ? "column" : "row", alignItems: compact ? "stretch" : "flex-start" }}>
      {endpoint("source")}
      {!compact && <View style={{ width: 18, height, alignSelf: "flex-end", alignItems: "center", justifyContent: "center" }}>
        <Icon name="ArrowRight" size={16} color={small.color} />
      </View>}
      {endpoint("destination")}
      {inline && actions}
    </View>
    {(!!problem || check.status === "unknown") && <View style={row}>
      <Text accessibilityLiveRegion="polite" style={{ ...small, flex: 1, color: busy ? color.statusDanger : color.statusWarning }}>
        {problem || "Could not check the destination port. You can still try forwarding."}
      </Text>
      {(busy || check.status === "unknown") && <Pressable accessibilityRole="button" onPress={check.refresh}
        disabled={c.saving} style={{ minHeight: compact ? 44 : 28, justifyContent: "center" }}>
        <Text style={{ ...small, color: color.accent }}>Recheck</Text>
      </Pressable>}
    </View>}
    {!inline && actions}
  </View>;
}
