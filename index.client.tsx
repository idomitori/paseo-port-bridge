import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Platform } from "react-native";
import { hostApi, type Host } from "./client/tunnel";
import { Connections } from "./client/connections";
import { Ports } from "./client/ports";
import { control } from "./shared/contracts";

// Bump for incompatible in-memory contracts. A reloaded host supplies its
// own tunnel factory so an older sibling cannot pin the old transport code.
const scope = globalThis as typeof globalThis & { __relayPortsV7?: Connections };

export default function contribute(client: PluginClientContext) {
  if (Platform.OS !== "web") return () => {};
  const registry = scope.__relayPortsV7 ??= new Connections((l, r, rule) => l.createTunnel(l, r, rule));
  let self: Host | undefined;
  let error = "";
  let disposed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let sub: ReturnType<typeof client.subscribe> | undefined;
  function unregister() {
    clearTimeout(retry);
    if (self) registry.remove(self);
    self = undefined;
  }
  function request(target: string, extended: boolean, attempts = 30) {
    if (self?.platform !== "win32") return;
    const row = registry.rows.get(self.id + ":18080");
    if (row && row.route.source === target && row.route.port === 18080 && registry.hosts.has(target))
      registry.connect(row, true, extended);
    else if (attempts) retry = setTimeout(() => request(target, extended, attempts - 1), 1000);
  }
  function watch() {
    let closed = false;
    function lost(reason: unknown) {
      if (disposed || closed) return;
      closed = true;
      unregister();
      error = String(reason ?? "Host disconnected");
      reconnect = setTimeout(watch, 5000);
    }
    try {
      sub = client.subscribe(control, {}, event => {
        if (closed || disposed) return;
        if (event.type === "hello") {
          unregister();
          self = hostApi(client, event);
          registry.add(self);
          error = "";
        } else if (event.type === "preference") {
          if (self) registry.preference(self, event.rules);
        } else request(event.target, event.extended);
      }, { onClosed: event => lost(event.error) });
      void sub.ready.catch(lost);
    } catch (e) { lost(e); }
  }
  watch();

  function Screen(props: PluginScreenProps) {
    return <Ports {...props} connections={registry} hostError={() => error} />;
  }
  client.addScreen({ id: "relay", title: "Ports", Component: Screen });
  client.addSidebarHeaderItem({
    id: "relay", title: "Ports", Component: ({ currentScreen, openScreen }: PluginSidebarItemProps) =>
      <SidebarRow icon="Cable" active={currentScreen?.screenId === "relay"}
        onPress={() => openScreen({ screenId: "relay" })} />,
  });
  return () => {
    disposed = true;
    clearTimeout(reconnect);
    unregister();
    sub?.();
    if (!registry.hosts.size && scope.__relayPortsV7 === registry) delete scope.__relayPortsV7;
  };
}
