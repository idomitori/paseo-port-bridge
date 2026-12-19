import type { PluginServerContext } from "@getpaseo/plugin/server";
import { endpoint } from "./server/endpoint";
import { watchRequest } from "./server/control";
import { preference } from "./server/preference";
import { control, link, measure, remember, report, send } from "./shared/contracts";

export default function contribute(server: PluginServerContext) {
  let active: ReturnType<typeof endpoint> | undefined;
  const listeners = new Set<(target: string | null) => Promise<void>>();
  server.handle(remember, async ({ local, target }, { paseo }) => {
    const { self } = await paseo.hosts.list();
    if (process.platform !== "win32" || local !== self.serverId) throw Error("Wrong Windows host");
    await preference(local).save(target);
    await Promise.allSettled([...listeners].map(notify => notify(target)));
    return true;
  });
  server.handle(control, async (_, { paseo, push }) => {
    const { self } = await paseo.hosts.list();
    const target = process.platform === "win32" ? await preference(self.serverId).read() : null;
    await push({ type: "hello", id: self.serverId, label: self.label, platform: process.platform, target });
    if (process.platform !== "win32") return () => {};
    const notify = (target: string | null) => push({ type: "preference", target });
    listeners.add(notify);
    const stop = watchRequest(self.serverId, target => push({ type: "benchmark", target }));
    return () => { listeners.delete(notify); stop(); };
  });
  server.handle(link, async ({ side, key }, { push, signal }) => {
    if ((side === "listen" ? "win32" : "linux") !== process.platform)
      throw Error("Select Windows for Listen and Linux for Connect");
    if (active) throw Error("Another session is active");
    console.log("[ports] starting", side);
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
