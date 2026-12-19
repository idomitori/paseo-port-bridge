import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useState, useEffect } from "react";
import { View, Text, Pressable } from "react-native";
import { link, send } from "./shared/contracts";
import { pipe } from "./client/pipe";
import { sessionKey } from "./client/web";

type Host = PluginScreenProps["host"];
type Endpoint = {
  write(bytes: Uint8Array): Promise<boolean>;
  open(key: string, receive: (b: Uint8Array) => void, fail: (e: unknown) => void): Promise<void>;
  release(): void;
};
type Offer = { host: Host; connect(local: Endpoint): void; stop(reason: string): void };

// Experimental: host-specific plugin entries must share a Desktop JS realm.
// Share only the selected tunnel, never the host SDK or arbitrary RPC access.
const scope = globalThis as typeof globalThis & { __relayPortsPoc?: Offer };

export default function contribute(client: PluginClientContext) {
  let owned: Offer | undefined, joined: Offer | undefined;
  let status = "Idle";
  function endpoint(side: "listen" | "connect"): Endpoint {
    let sub: ReturnType<typeof client.subscribe> | undefined;
    return {
      write: bytes => client.rpc(send, bytes),
      async open(key, receive, fail) {
        sub = client.subscribe(link, { side, key }, receive, {
          onClosed: ({ error }) => fail(error ?? Error("Subscription closed")),
        });
        await sub.ready;
      },
      release() { sub?.(); },
    };
  }
  function offer(host: Host) {
    if (scope.__relayPortsPoc) return;
    const remote = endpoint("connect");
    let local: Endpoint | undefined;
    const current: Offer = {
      host,
      stop(reason) {
        if (owned !== current) return;
        delete scope.__relayPortsPoc;
        owned = undefined;
        status = reason;
        remote.release();
        local?.release();
      },
      connect(windows) {
        if (local || owned !== current) return;
        local = windows;
        const fail = (e: unknown) => current.stop(String(e));
        status = "Connecting…";
        void (async () => {
          const key = sessionKey();
          const hex = Array.from(key, n => n.toString(16).padStart(2, "0")).join("");
          await remote.open(hex, pipe(key, windows.write, remote.write, fail), fail);
          if (owned !== current) return;
          await windows.open(hex, pipe(key, remote.write, windows.write, fail), fail);
          if (owned === current) status = "Active: 127.0.0.1:18080";
        })().catch(fail);
      },
    };
    status = "Switch to the Windows host in this screen";
    owned = scope.__relayPortsPoc = current;
  }
  function Screen({ host, theme }: PluginScreenProps) {
    const [, refresh] = useState(0);
    useEffect(() => {
      const timer = setInterval(() => refresh(n => n + 1), 400);
      return () => clearInterval(timer);
    }, []);
    const current = scope.__relayPortsPoc;
    const same = current?.host.id === host.id;
    const color = theme.colors.foreground;
    const button = (label: string, action: () => void) => (
      <Pressable onPress={action} accessibilityRole="button"
        style={{ padding: 14, backgroundColor: theme.colors.surface1 }}>
        <Text style={{ color }}>{label}</Text>
      </Pressable>
    );
    return <View style={{ padding: 20, gap: 12 }}>
      <Text style={{ color }}>Host: {host.label} · {host.id}</Text>
      <Text selectable style={{ color }}>{status}</Text>
      {!current && button("1. Select this Linux target", () => offer(host))}
      {current && <Text style={{ color }}>Target: {current.host.label} · {current.host.id}</Text>}
      {current && !same && joined !== current &&
        button("2. Listen on Windows 127.0.0.1:18080", () => {
          joined = current;
          const local = endpoint("listen");
          status = "Connecting…";
          current.connect({
            write: local.write,
            async open(...args) {
              await local.open(...args);
              if (joined === current) status = "Active: http://127.0.0.1:18080";
            },
            release() {
              joined = undefined;
              status = "Stopped. Check the Linux host for details.";
              local.release();
            },
          });
        })}
      {current && button("Stop", () => current.stop("Stopped"))}
    </View>;
  }
  client.addScreen({ id: "relay", title: "Relay Ports PoC", Component: Screen });
  client.addSidebarHeaderItem({
    id: "relay", title: "Relay Ports PoC", Component: ({ currentScreen, openScreen }: PluginSidebarItemProps) =>
      <SidebarRow icon="Cable" active={currentScreen?.screenId === "relay"}
        onPress={() => openScreen({ screenId: "relay" })} />,
  });
  return () => (owned ?? joined)?.stop("Plugin unloaded");
}
