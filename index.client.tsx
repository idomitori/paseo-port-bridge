import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useState, useEffect } from "react";
import { View, Text, Pressable, ScrollView } from "react-native";
import { hostApi, Tunnel, type Host } from "./client/tunnel";
import { TCP_WINDOW, WINDOWS } from "./shared/window";
import { control } from "./shared/contracts";

// Desktop host entries share one JS realm. Expose only fixed-port operations.
type Registry = { hosts: Map<string, Host>; tunnel?: Tunnel };
const scope = globalThis as typeof globalThis & { __relayPortsV3?: Registry };
const registry: Registry = scope.__relayPortsV3 ??= { hosts: new Map() };

function start(local: Host, remote: Host, test = false) {
  const current = registry.tunnel;
  if (current && !current.stopped) {
    if (test && current.local === local && current.remote === remote) void current.test();
    return;
  }
  const session = new Tunnel(local, remote);
  registry.tunnel = session;
  void session.start(test);
}

export default function contribute(client: PluginClientContext) {
  let self: Host | undefined;
  let error = "";
  let retry: ReturnType<typeof setTimeout> | undefined;
  function unregister() {
    clearTimeout(retry);
    if (!self) return;
    const current = registry.tunnel;
    if (current && (current.local === self || current.remote === self)) current.stop("Disconnected");
    if (registry.hosts.get(self.id) === self) registry.hosts.delete(self.id);
    self = undefined;
  }
  function request(target: string, attempts = 30) {
    if (self?.platform !== "win32") return;
    const remote = registry.hosts.get(target);
    if (remote?.platform === "linux") start(self, remote, true);
    else if (attempts) retry = setTimeout(() => request(target, attempts - 1), 1000);
  }
  const sub = client.subscribe(control, {}, event => {
    if (event.type === "hello") {
      unregister();
      self = hostApi(client, event);
      registry.hosts.set(self.id, self);
      error = "";
    } else request(event.target);
  }, { onClosed: event => { unregister(); error = String(event.error ?? "Disconnected"); } });
  void sub.ready.catch(e => { error = String(e); });

  function Screen({ theme }: PluginScreenProps) {
    const [, refresh] = useState(0);
    useEffect(() => {
      const timer = setInterval(() => refresh(n => n + 1), 400);
      return () => clearInterval(timer);
    }, []);
    const hosts = [...registry.hosts.values()];
    const locals = hosts.filter(h => h.platform === "win32");
    const targets = hosts.filter(h => h.platform === "linux");
    const current = registry.tunnel;
    const color = theme.colors.foreground;
    const button = (label: string, action: () => void) => (
      <Pressable onPress={action} accessibilityRole="button"
        style={{ padding: 14, backgroundColor: theme.colors.surface1 }}>
        <Text style={{ color }}>{label}</Text>
      </Pressable>
    );
    return <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
      <Text selectable style={{ color }}>{error || current?.status || "Forward port 18080"}</Text>
      {(!current || current.stopped) && <>
        {(!locals.length || !targets.length) &&
          <Text style={{ color }}>Waiting for Windows and Linux plugins in this window…</Text>}
        {locals.flatMap(local => targets.map(target =>
          <View key={local.id + ":" + target.id} style={{ gap: 6 }}>
            <Text selectable style={{ color }}>{local.label} ({local.id}) → {target.label} ({target.id})</Text>
            {button("Forward 127.0.0.1:18080", () => start(local, target))}
          </View>))}
      </>}
      {current && !current.stopped && <>
        <Text style={{ color }}>{current.local.label} → {current.remote.label} · TCP window {TCP_WINDOW}</Text>
        {button("Stop", () => current.stop())}
        <Text style={{ color }}>{current.stats()}</Text>
        <Text selectable style={{ color }}>{current.result || "Windows " + WINDOWS.join(" / ") + " · 60 MiB test"}</Text>
        {current.active && !current.busy && button("Run speed test", () => void current.test())}
      </>}
    </ScrollView>;
  }
  client.addScreen({ id: "relay", title: "Relay Ports PoC", Component: Screen });
  client.addSidebarHeaderItem({
    id: "relay", title: "Relay Ports PoC", Component: ({ currentScreen, openScreen }: PluginSidebarItemProps) =>
      <SidebarRow icon="Cable" active={currentScreen?.screenId === "relay"}
        onPress={() => openScreen({ screenId: "relay" })} />,
  });
  return () => { unregister(); sub(); };
}
