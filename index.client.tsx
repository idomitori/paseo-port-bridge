import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Platform } from "react-native";
import { hostApi, type Host } from "./client/tunnel";
import { Connections } from "./client/connections";
import { Ports } from "./client/ports";
import { control, getDistribution } from "./shared/contracts";

// Bump for incompatible in-memory contracts. A reloaded host supplies its
// own tunnel factory so an older sibling cannot pin the old transport code.
const scope = globalThis as typeof globalThis & { __portBridgeV1?: Connections };

export default function contribute(client: PluginClientContext) {
  if (Platform.OS !== "web") return () => {};
  const registry = scope.__portBridgeV1 ??= new Connections((l, r, rule) => l.createTunnel(l, r, rule));
  let self: Host | undefined;
  let error = "";
  let disposed = false;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let sub: ReturnType<typeof client.subscribe> | undefined;
  function unregister() {
    if (self) registry.remove(self);
    self = undefined;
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
        }
      }, { onClosed: event => lost(event.error) });
      void sub.ready.catch(lost);
    } catch (e) { lost(e); }
  }
  watch();

  function Screen(props: PluginScreenProps) {
    return <Ports {...props} getPackage={() => client.rpc(getDistribution, {})} connections={registry} hostError={() => error} />;
  }
  client.addScreen({ id: "bridge", title: "Port Bridge", Component: Screen });
  client.addSidebarHeaderItem({
    id: "bridge", title: "Port Bridge", Component: ({ currentScreen, openScreen }: PluginSidebarItemProps) =>
      <SidebarRow icon="Cable" active={currentScreen?.screenId === "bridge"}
        onPress={() => openScreen({ screenId: "bridge" })} />,
  });
  return () => {
    disposed = true;
    clearTimeout(reconnect);
    unregister();
    sub?.();
    if (!registry.hosts.size && scope.__portBridgeV1 === registry) delete scope.__portBridgeV1;
  };
}
