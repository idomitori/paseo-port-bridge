import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { RoutePanel } from "./panel";
import type { Entry } from "./inventory";
import { hostInfo } from "./hosts";
import { conflict, portNumber, slot } from "../shared/routes";

type Props = {
  c: RoutePanel; entries: Entry[]; manage?(): void; theme: PluginScreenProps["theme"]; compact: boolean;
  close(): void; name(id: string): string;
};

export function Editor({ c, entries, manage, theme, compact, name, close }: Props) {
  const hosts = entries.filter(h => h.ready);
  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [choose, setChoose] = useState<"source" | "destination" | null>("source");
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
  const box = { borderWidth: 1, borderColor: color.border, borderRadius: 7,
    backgroundColor: color.surface0, paddingHorizontal: 10, paddingVertical: 9, minHeight: compact ? 44 : 40 };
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
  const visible = entries.filter(h => !(choose === "destination" && h.id === source) &&
    (name(h.id) + " " + h.id).toLowerCase().includes(filter.trim().toLowerCase()));
  function pick(id: string) {
    if (choose === "source") {
      setSource(id);
      if (destination === id || !to) setDestination("");
      const others = hosts.filter(h => h.id !== id);
      if (others.length === 1) setDestination(others[0]!.id);
    } else setDestination(id);
    setFilter("");
    setChoose(null);
  }
  function hostField(field: "source" | "destination", id: string) {
    return <View style={{ flex: 1.8, minWidth: 110, gap: 6 }}>
      <Text style={small}>{field === "source" ? "Source host" : "Destination host"}</Text>
      <Pressable accessibilityRole="button" onPress={() => {
        setChoose(choose === field ? null : field); setFilter("");
      }} style={{ ...box, ...row, borderColor: choose === field ? color.accent : color.border }}>
        <Text numberOfLines={1} style={{ ...text, flex: 1 }}>{id ? name(id) : "Select host"}</Text>
        <Text style={small}>{choose === field ? "−" : "⌄"}</Text>
      </Pressable>
    </View>;
  }
  function portField(out: boolean) {
    const label = out ? "Map to port" : "Port";
    return <View style={{ flex: 1, minWidth: out ? 110 : 85, gap: 6 }}>
      <Text style={small}>{label}</Text>
      <TextInput style={{ ...box, ...text }} accessibilityLabel={label} keyboardType="numeric"
        placeholder={out ? (route.port ? String(route.port) : "Same port") : "e.g. 3000"}
        placeholderTextColor={color.foregroundMuted} value={out ? mapped : port}
        onFocus={() => setChoose(null)} onChangeText={out ? setMapped : setPort} />
    </View>;
  }
  const found = discovery?.host === source ? discovery : undefined;
  const matches = (found?.ports ?? []).filter(n => String(n).includes(port.trim()) &&
    !routes.some(r => slot(r) === source + ":" + n));
  return <View style={{ gap: 14, padding: 16, backgroundColor: color.surface1,
    borderRadius: 12, borderWidth: 1, borderColor: color.border }}>
    <View style={{ ...row, flexDirection: compact ? "column" : "row", alignItems: "stretch" }}>
      <View style={{ ...row, flex: compact ? undefined : 1 }}>
        {hostField("source", source)}{portField(false)}
      </View>
      {!compact && <Text style={{ ...small, alignSelf: "center", paddingTop: 20 }}>→</Text>}
      <View style={{ ...row, flex: compact ? undefined : 1 }}>
        {hostField("destination", destination)}{portField(true)}
      </View>
    </View>
    {choose && <View style={{ gap: 6 }}>
      <TextInput style={{ ...box, ...text }} value={filter} onChangeText={setFilter}
        placeholder={choose === "source" ? "Search source hosts by name or ID" : "Search destination hosts by name or ID"}
        placeholderTextColor={color.foregroundMuted} />
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 190 }}>
        {visible.map(h => <Pressable key={h.id} accessibilityRole="button" disabled={!h.ready} onPress={() => pick(h.id)}
          style={{ ...row, padding: 9, flexWrap: "wrap", minHeight: compact ? 44 : 36 }}>
          <Text style={{ ...text, fontWeight: "600" }}>{name(h.id)}</Text>
          <Text style={small}>{hostInfo(h)}</Text>
        </Pressable>)}
        {!visible.length && <Text style={small}>No matching hosts.</Text>}
      </ScrollView>
      {manage && entries.some(h => !h.ready) && <Pressable accessibilityRole="button" onPress={manage}>
        <Text style={{ ...small, color: color.accent }}>Manage hosts and install Port Bridge</Text>
      </Pressable>}
    </View>}
    {from && !choose && <View style={{ gap: 8 }}>
      <View style={{ ...row, flexWrap: "wrap" }}>
        <Text style={{ ...small, flex: 1 }}>{!found ? "Finding TCP ports…" : found.failed ?
          "Port discovery is unavailable. Enter a port manually." : !matches.length ?
          "No matching ports. You can still enter a port manually." : "Select a detected TCP port or enter one manually."}</Text>
        <Pressable accessibilityRole="button" onPress={() => refresh(n => n + 1)}>
          <Text style={{ ...small, color: color.accent }}>Refresh</Text>
        </Pressable>
      </View>
      {!!matches.length && <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 116 }}
        contentContainerStyle={{ ...row, flexWrap: "wrap" }}>
        {matches.map(n => <Pressable key={n} accessibilityRole="button" onPress={() => setPort(String(n))}
          style={{ paddingHorizontal: 10, paddingVertical: compact ? 12 : 6, borderRadius: 6,
            backgroundColor: route.port === n ? color.accent : color.surface2 }}>
          <Text style={{ ...text, color: route.port === n ? color.accentForeground : color.foreground }}>{n}</Text>
        </Pressable>)}
      </ScrollView>}
    </View>}
    {!problem && !mapped.trim() && !!route.port && <Text style={small}>Leave “Map to port” blank to use port {route.port} on the destination host.</Text>}
    {!!problem && <Text style={{ ...small, color: color.statusWarning }}>{problem}</Text>}
    <View style={{ ...row, flexWrap: "wrap" }}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{checked: auto}}
        style={{ ...row, marginRight: "auto", paddingVertical: 8 }} onPress={() => setAuto(!auto)}>
        <Text style={{ ...text, color: auto ? color.accent : color.foregroundMuted }}>{auto ? "☑" : "☐"}</Text>
        <Text style={text}>Auto-connect</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={c.saving} onPress={close} style={{ padding: 10 }}>
        <Text style={text}>Cancel</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={!ready} onPress={async () => {
        if (ready && await c.addRoute(route)) close();
      }} style={{ padding: 11, backgroundColor: color.accent, borderRadius: 8, opacity: ready ? 1 : 0.45 }}>
        <Text style={{ ...text, color: color.accentForeground, fontWeight: "600" }}>Forward port</Text>
      </Pressable>
    </View>
  </View>;
}
