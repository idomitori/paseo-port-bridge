import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { RoutePanel } from "./panel";
import type { Entry } from "./inventory";
import { conflict, portNumber, slot } from "../shared/routes";

export const actionsWidth = 362;
export const portWidth = 108;

export function AutoSwitch({ theme, checked, disabled, label, toggle, caption, height }: {
  theme: PluginScreenProps["theme"]; checked: boolean; disabled: boolean; label: string;
  toggle(): void; caption?: string; height: number;
}) {
  const colors = theme.colors;
  return <Pressable accessibilityRole="switch" accessibilityLabel={label}
    accessibilityState={{ checked, disabled }} disabled={disabled} onPress={toggle}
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
  inline: boolean;
  c: RoutePanel; entries: Entry[]; manage?(): void; theme: PluginScreenProps["theme"]; compact: boolean;
  close(): void; name(id: string): string;
};
type Side = "source" | "destination";

export function Editor({ c, entries, manage, theme, compact, inline, name, close }: Props) {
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
  const problem = invalid ? "Enter a whole number between 1 and 65535." :
    !from && source ? "The source host is offline." : !to && destination ? "The destination host is offline." :
    from && to && route.port ? conflict(route, routes) : "";
  const ready = !!from && !!to && !!route.port && !problem && !c.saving;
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
    setChoose(null);
  }
  function hostList(side: Side) {
    return <View style={{ ...box, padding: 5, gap: 4 }}>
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
            <Text style={{ ...small, color: selected ? color.accent : small.color }}>{selected ? "✓" : h.status}</Text>
          </Pressable>;
        })}
        {!visible.length && <Text style={small}>No matching hosts.</Text>}
      </ScrollView>
      {manage && entries.some(h => !h.ready) && <Pressable accessibilityRole="button" onPress={manage}
        style={{ minHeight: height, justifyContent: "center" }}>
        <Text style={{ ...small, color: color.accent }}>Manage hosts</Text>
      </Pressable>}
    </View>;
  }
  function endpoint(side: Side) {
    const out = side === "destination";
    const id = out ? destination : source;
    const label = out ? "Destination host" : "Source host";
    const portLabel = out ? "Map to port" : "Port";
    const expanded = choose === side;
    const first = !out && !source && !choose;
    const showPorts = !out && !!from && choose === "ports";
    return <View style={{ flex: compact ? undefined : 1, gap: 5 }}>
      <View style={row}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ ...small, color: expanded || first ? color.accent : small.color }}>{label}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={label + ": " + (id ? name(id) : "Select host")}
            accessibilityState={{ expanded }} disabled={c.saving} onPress={() => {
              setChoose(expanded ? null : side); setFilter("");
            }} style={{ ...box, ...row, borderColor: expanded || first ? color.accent : color.border }}>
            <Text numberOfLines={1} style={{ ...text, flex: 1, color: id ? color.foreground :
              first ? color.accent : color.foregroundMuted }}>{id ? name(id) : out ? "Select destination" : "Choose source host"}</Text>
            <Text style={small}>{expanded ? "⌃" : "⌄"}</Text>
          </Pressable>
        </View>
        <View style={{ width: compact ? 104 : portWidth, gap: 4 }}>
          <Text style={small}>{portLabel}</Text>
          <View style={{ ...row, ...box, gap: 0, paddingHorizontal: 0 }}>
            <TextInput style={{ ...text, flex: 1, minWidth: 0, minHeight: height - 2, paddingVertical: 0, paddingHorizontal: 7 }}
              accessibilityLabel={portLabel} keyboardType="numeric" editable={!c.saving}
              placeholder={out ? (route.port ? String(route.port) : "Same") : "e.g. 80"}
              placeholderTextColor={color.foregroundMuted} value={out ? mapped : port}
              onFocus={() => setChoose(!out && from && !port ? "ports" : null)}
              onChangeText={v => {
                if (out) setMapped(v);
                else {
                  setPort(v);
                  setChoose(from && !v ? "ports" : null);
                }
              }} />
            {!out && !!from && <Pressable accessibilityRole="button" accessibilityLabel="Detected ports"
              accessibilityState={{ expanded: showPorts }} disabled={c.saving}
              style={{ alignItems: "center", justifyContent: "center", width: compact ? 36 : 28, minHeight: height - 2 }}
              onPress={() => setChoose(showPorts ? null : "ports")}>
              <Text style={small}>{showPorts ? "⌃" : "⌄"}</Text>
            </Pressable>}
          </View>
        </View>
      </View>
      {expanded && hostList(side)}
      {showPorts && <View style={{ ...box, paddingVertical: 4 }}>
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
            accessibilityLabel={"Use port " + n} onPress={() => { setPort(String(n)); setChoose(null); }}
            style={{ paddingHorizontal: 10, minHeight: compact ? 44 : 28, justifyContent: "center",
              borderRadius: 5, backgroundColor: color.surface2 }}>
            <Text style={text}>{n}</Text>
          </Pressable>)}
        </ScrollView>}
      </View>}
    </View>;
  }

  const actions = <View style={{ ...row, flexWrap: "wrap", width: inline ? actionsWidth : undefined, paddingTop: inline ? 21 : 0 }}>
      <AutoSwitch theme={theme} checked={auto} disabled={c.saving} label="Auto-connect"
        caption={compact ? "Auto" : "Auto-connect"} height={height} toggle={() => setAuto(!auto)} />
      <View style={{ ...row, marginLeft: "auto" }}>
        <Pressable accessibilityRole="button" disabled={c.saving} onPress={close} style={{ paddingHorizontal: 8, minHeight: height, justifyContent: "center" }}>
          <Text style={text}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={!ready} accessibilityState={{ disabled: !ready }}
          onPress={async () => { if (ready && await c.addRoute(route)) close(); }}
          style={{ paddingHorizontal: 13, minHeight: height, justifyContent: "center",
            backgroundColor: color.accent, borderRadius: 6, opacity: ready ? 1 : 0.45 }}>
          <Text style={{ ...text, color: color.accentForeground, fontWeight: "600" }}>Forward port</Text>
        </Pressable>
      </View>
    </View>;
  return <View style={{ gap: 10, padding: 12, backgroundColor: color.surface1,
    borderRadius: 9, borderWidth: 1, borderColor: color.border }}>
    <View style={{ ...row, flexDirection: compact ? "column" : "row", alignItems: compact ? "stretch" : "flex-start" }}>
      {endpoint("source")}
      {!compact && <Text style={{ ...small, paddingTop: 28, textAlign: "center", width: 18 }}>→</Text>}
      {endpoint("destination")}
      {inline && actions}
    </View>
    {!!problem && <Text accessibilityLiveRegion="polite" style={{ ...small, color: color.statusWarning }}>{problem}</Text>}
    {!inline && actions}
  </View>;
}
