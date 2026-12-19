import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { mobileCommand, mobileDiscover, overview } from "../shared/contracts";
import { MobileController } from "./mobile";
import { Ports } from "./ports";

export function MobileScreen({ client, ...props }: PluginScreenProps & { client: PluginClientContext }) {
  const [, update] = useState(0);
  const [controller] = useState(() => new MobileController({
    overview: () => client.rpc(overview, {}),
    discover: source => client.rpc(mobileDiscover, { source }),
    command: a => {
      if (a.op === "speed_test") throw Error("Run diagnostics on Desktop.");
      return client.rpc(mobileCommand, { ...a, op: a.op });
    },
  }));
  useEffect(() => {
    const refresh = () => update(n => n + 1);
    const visibility = (state: string) => {
      if (state === "active") controller.resume(refresh);
      else { controller.pause(); refresh(); }
    };
    visibility(AppState?.currentState ?? "active");
    const listener = AppState?.addEventListener?.("change", visibility);
    return () => { listener?.remove(); controller.pause(); };
  }, [controller]);
  return <Ports {...props} connections={controller} mobile={controller} hostError={() => ""} />;
}
