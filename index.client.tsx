import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SidebarRow, SettingsSection, SettingsCard, SettingsSwitch, SettingsRow } from "@getpaseo/plugin/client/ui";
import { Platform } from "react-native";
import { hostApi, type Host } from "./client/tunnel";
import { sessionKey } from "./client/web";
import { Connections, retryDelay, stableMs } from "./client/connections";
import { Ports } from "./client/ports";
import { MobileScreen } from "./client/mobile-screen";
import { control, displaySettings, getDistribution } from "./shared/contracts";

// Bump for incompatible in-memory contracts. A reloaded host supplies its
// own tunnel factory so an older sibling cannot pin the old transport code.
const scope = globalThis as typeof globalThis & { __portBridgeV6?: Connections };

function DisplaySettings() {
  const settings = useSettings(displaySettings);
  return <SettingsSection title="Advanced">
    <SettingsCard>
      {settings.status === "ready" ? <SettingsSwitch label="Show transfer settings"
        hint="Show manual send window controls in forward details on this host. Hiding them keeps existing values."
        value={settings.values.manualWindow} disabled={settings.saving} error={settings.saveError}
        onValueChange={manualWindow => void settings.save({ manualWindow }, settings.revision)} />
        : <SettingsRow label="Show transfer settings" hint={settings.status === "loading" ? "Loading…" : settings.error} />}
    </SettingsCard>
  </SettingsSection>;
}

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({ id: "display", title: "Display", icon: "SlidersHorizontal", Component: DisplaySettings });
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
  const registry = scope.__portBridgeV6 ??= new Connections((l, r, rule) => l.createTunnel(l, r, rule));
  let self: Host | undefined;
  let error = "";
  let disposed = false;
  let failures = 0;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let sub: ReturnType<typeof client.subscribe> | undefined;
  function unregister() {
    self?.presence.dispose();
    if (self) registry.remove(self);
    self = undefined;
  }
  function watch() {
    let closed = false;
    let connectedAt: number | undefined;
    function lost(reason: unknown) {
      if (disposed || closed) return;
      closed = true;
      unregister();
      error = String(reason ?? "Host disconnected");
      if (connectedAt !== undefined && Date.now() - connectedAt >= stableMs) failures = 0;
      reconnect = setTimeout(watch, retryDelay(failures++));
    }
    try {
      const token = Array.from(sessionKey(), n => n.toString(16).padStart(2, "0")).join("");
      sub = client.subscribe(control, { client: token }, event => {
        if (closed || disposed) return;
        if (event.type === "hello") {
          unregister();
          self = hostApi(client, event, token);
          registry.add(self);
          connectedAt = Date.now();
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
    if (!registry.hosts.size && scope.__portBridgeV6 === registry) delete scope.__portBridgeV6;
  };
}
