import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useState, useEffect } from "react";
import { View, Text, Pressable } from "react-native";
import { benchmark, type Sample } from "./client/benchmark";
import { TCP_WINDOW } from "./shared/window";
import { DATA, FIN, OPEN, RESET } from "./shared/wire";
import { link, measure, report, send } from "./shared/contracts";
import { pipe } from "./client/pipe";
import { sessionKey } from "./client/web";

type Host = PluginScreenProps["host"];
type Endpoint = {
  protocol: 2;
  sample: Sample;
  write(bytes: Uint8Array): Promise<boolean>;
  open(key: string, receive: (b: Uint8Array) => void, fail: (e: unknown) => void): Promise<void>;
  release(): void;
};
type Offer = {
  test?: () => Promise<void>;
  busy: boolean;
  result: string;
  stats(): string;
  host: Host; connect(local: Endpoint): void; stop(reason: string): void };

// Experimental: host-specific plugin entries must share a Desktop JS realm.
// Share only the selected tunnel, never the host SDK or arbitrary RPC access.
const scope = globalThis as typeof globalThis & { __relayPortsPoc?: Offer };

export default function contribute(client: PluginClientContext) {
  let owned: Offer | undefined, joined: Offer | undefined;
  let status = "Idle";
  function endpoint(side: "listen" | "connect"): Endpoint {
    let sub: ReturnType<typeof client.subscribe> | undefined;
    return {
      protocol: 2,
      sample: (key, size, width) => client.rpc(measure, { key, size, width }),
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
    const connections = new Map<number, number>();
    const totals = [0, 0] as [number, number];
    const observe = (direction: 0 | 1) => (id: number, op: number, size: number) => {
      if (op === DATA) totals[direction] += size;
      if (op === OPEN) connections.set(id, 0);
      if (op === RESET) connections.delete(id);
      if (op === FIN && connections.has(id)) {
        const mask = connections.get(id)! | (1 << direction);
        if (mask === 3) connections.delete(id);
        else connections.set(id, mask);
      }
    };
    const current: Offer = {
      host, busy: false, result: "",
      stats: () => "TCP: " + connections.size + "   ↓ " + (totals[0] / 1024).toFixed(1) +
        " KiB   ↑ " + (totals[1] / 1024).toFixed(1) + " KiB",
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
        if (windows.protocol !== 2) {
          current.stop("Update and reload the Windows plugin");
          return;
        }
        const fail = (e: unknown) => current.stop(String(e));
        status = "Connecting…";
        void (async () => {
          const key = sessionKey();
          const hex = Array.from(key, n => n.toString(16).padStart(2, "0")).join("");
          await remote.open(hex, pipe(key, windows.write, remote.write, fail, observe(0)), fail);
          if (owned !== current) return;
          await windows.open(hex, pipe(key, remote.write, windows.write, fail, observe(1)), fail);
          if (owned !== current) return;
          status = "Active: 127.0.0.1:18080";
          current.test = async () => {
            if (current.busy || owned !== current) return;
            current.busy = true;
            const run = (label: string, side: Endpoint) =>
              benchmark(hex, side.sample, n => {
                if (owned !== current) throw Error("Stopped");
                current.result = label + " · " + n;
              });
            try {
              const download = await run("Download", remote);
              const upload = await run("Upload", windows);
              const rows = download.rates.map(({ width, kibPerSec }, i) =>
                width + "   ·   ↓ " + kibPerSec + "   ·   ↑ " + upload.rates[i]!.kibPerSec + " KiB/s");
              current.result = ["ACK: ↓ " + download.ackMs + " ms · ↑ " + upload.ackMs + " ms",
                ...rows].join("\n");
              await client.rpc(report, { key: hex, download, upload }).catch(() => {
                current.result += "\nLinux log unavailable";
              });
            } catch (e) {
              current.result = "Test failed: " + String(e);
            } finally {
              current.busy = false;
            }
          };
        })().catch(fail);
      },
    };
    status = "Use the host picker at the top of this screen → Windows";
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
            protocol: local.protocol,
            sample: local.sample,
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
      {current?.test && <>
        <Text style={{ color }}>{current.stats()}</Text>
        <Text selectable style={{ color }}>{current.result || "TCP window " + TCP_WINDOW + " · test 1 / 4 / 8 / 16 · 16 MiB"}</Text>
        {!current.busy && button("Run speed test", () => void current.test?.())}
      </>}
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
