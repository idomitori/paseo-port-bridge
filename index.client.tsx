import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Platform } from "react-native";
import { hostApi, type Host } from "./client/tunnel";
import { sessionKey } from "./client/web";
import { Connections } from "./client/connections";
import { Ports } from "./client/ports";
import { MobileScreen } from "./client/mobile-screen";
import { control, getDistribution } from "./shared/contracts";

// Bump for incompatible in-memory contracts. A reloaded host supplies its
// own tunnel factory so an older sibling cannot pin the old transport code.
const scope = globalThis as typeof globalThis & { __portBridgeV3?: Connections };

export default function contribute(client: PluginClientContext) {
  function register(Component: (props: PluginScreenProps) => React.ReactElement) {
    client.addScreen({ id: "bridge", title: "Port Bridge", Component });
    client.addSidebarHeaderItem({
      id: "bridge", title: "Port Bridge", Component: ({ currentScreen, openScreen }: PluginSidebarItemProps) =>
        <SidebarRow icon="Cable" active={currentScreen?.screenId === "bridge"}
          onPress={() => openScreen({ screenId: "bridge" })} />,
    });
  }
  if (Platform.OS !== "web") {
    register(props => <MobileScreen key={props.host.id} {...props} client={client} />);
    return () => {};
  }
  const registry = scope.__portBridgeV3 ??= new Connections((l, r, rule) => l.createTunnel(l, r, rule));
  let self: Host | undefined;
  let error = "";
  let disposed = false;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let sub: ReturnType<typeof client.subscribe> | undefined;
  function unregister() {
    self?.presence.dispose();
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
      const token = Array.from(sessionKey(), n => n.toString(16).padStart(2, "0")).join("");
      sub = client.subscribe(control, { client: token }, event => {
        if (closed || disposed) return;
        if (event.type === "hello") {
          unregister();
          self = hostApi(client, event, token);
          registry.add(self);
          error = "";
        } else if (self && event.type === "state") registry.update(self, event);
        else if (self && event.type === "job") void registry.job(self, event);
      }, { onClosed: event => lost(event.error) });
      void sub.ready.catch(lost);
    } catch (e) { lost(e); }
  }
  watch();

  function Screen(props: PluginScreenProps) {
    return <Ports {...props} getSourceId={() => self?.id} getPackage={profile => client.rpc(getDistribution, { profile })} connections={registry} hostError={() => error || ([...registry.hosts.values()].some(h => h.presence?.retrying)
        ? "Retrying Desktop presence. Auto-connect may be delayed." : "")} />;
  }
  register(Screen);
  return () => {
    disposed = true;
    clearTimeout(reconnect);
    unregister();
    sub?.();
    if (!registry.hosts.size && scope.__portBridgeV3 === registry) delete scope.__portBridgeV3;
  };
}
