import type { PluginServerContext } from "@getpaseo/plugin/server";
import { endpoint } from "./server/endpoint";
import { link, measure, report, send } from "./shared/contracts";

export default function contribute(server: PluginServerContext) {
  let active: ReturnType<typeof endpoint> | undefined;
  server.handle(link, async ({ side, key }, { push, signal }) => {
    if ((side === "listen" ? "win32" : "linux") !== process.platform)
      throw Error("Select Windows for Listen and Linux for Connect");
    if (active) throw Error("Another session is active");
    const session = endpoint(side, Buffer.from(key, "hex"), push);
    active = session;
    const cleanup = () => {
      if (active === session) active = undefined;
      session.stop();
    };
    try {
      await session.start();
      if (signal.aborted) cleanup();
      return cleanup;
    } catch (error) {
      cleanup();
      throw error;
    }
  });
  server.handle(send, bytes => {
    if (!active) throw Error("No active session");
    return active.receive(bytes);
  });
  server.handle(measure, ({ key, size, width }) => {
    if (!active) throw Error("No active session");
    active.checkSession(key);
    return active.sample(size, width);
  });
  server.handle(report, ({ key, download, upload }) => {
    if (!active) throw Error("No active session");
    active.checkSession(key);
    console.log("[ports] diagnostic", JSON.stringify({ download, upload }));
    return true;
  });
  return () => active?.stop();
}
