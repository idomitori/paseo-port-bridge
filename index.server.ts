import type { PluginServerContext } from "@getpaseo/plugin/server";
import { endpoint } from "./server/endpoint";
import { preference } from "./server/preference";
import { listeners } from "./server/listeners";
import { distribution } from "./server/distribution";
import { getDistribution, control, discover, link, measure, remember, report, send, tune } from "./shared/contracts";
import type { Rule } from "./shared/routes";

export default function contribute(server: PluginServerContext) {
  type Session = { channel: ReturnType<typeof endpoint>; binding?: Rule };
  const sessions = new Map<string, Session>();
  const observers = new Set<(rules: Rule[]) => Promise<void>>();
  let saving = false;
  function get(key: string) {
    const entry = sessions.get(key);
    if (!entry) throw Error("Session closed");
    return entry.channel;
  }
  server.handle(getDistribution, async (_, { paseo }) => {
    const { config } = await paseo.config.get();
    const entry = config.plugins?.["port-bridge"];
    if (entry?.source !== "directory") throw Error("A local Port Bridge installation is required as the source.");
    return distribution((await paseo.hosts.list()).self.serverId, entry.path);
  });
  server.handle(discover, () => listeners());
  server.handle(remember, async ({ local, before, rules }, { paseo }) => {
    if (saving) throw Error("A save is already in progress.");
    saving = true;
    try {
      const { self } = await paseo.hosts.list();
      if (local !== self.serverId) throw Error("Wrong destination");
      const store = preference(local);
      const previous = await store.read();
      if (previous.length !== before.length || previous.some((r,i) => {
        const b = before[i]!;
        return b.source !== r.source || b.port !== r.port || b.mapped !== r.mapped || b.auto !== r.auto || b.window !== r.window;
      })) throw Error("The list of forwards has changed. Refresh the panel and try again.");
      await store.save(rules);
      for (const [key, { channel, binding }] of sessions) {
        if (binding && !rules.some(r => r.mapped === binding.mapped &&
            r.source === binding.source && r.port === binding.port)) {
          channel.stop();
          sessions.delete(key);
        }
      }
      await Promise.allSettled([...observers].map(notify => notify(rules)));
      return true;
    } finally { saving = false; }
  });
  server.handle(control, async (_, { paseo, push }) => {
    const { self } = await paseo.hosts.list();
    const rules = await preference(self.serverId).read();
    await push({ type: "hello", id: self.serverId, label: self.label, platform: process.platform, rules });
    const notify = (rules: Rule[]) => push({ type: "preference", rules });
    observers.add(notify);
    return () => { observers.delete(notify); };
  });
  server.handle(link, async ({ side, key, port, peer, peerPort, window }, { push, signal, paseo }) => {
    let binding: Rule | undefined;
    if (side === "listen") {
      const { self } = await paseo.hosts.list();
      binding = (await preference(self.serverId).read()).find(r =>
        r.source === peer && r.port === peerPort && r.mapped === port);
      if (!binding) throw Error("This forward hasn’t been saved on the destination host.");
    }
    if (sessions.has(key) || sessions.size >= 64) throw Error("Session limit");
    if (binding && [...sessions.values()].some(s => s.binding?.mapped === port))
      throw Error("Another session is active");
    const channel = endpoint(side, Buffer.from(key, "hex"), push, port, window);
    sessions.set(key, { channel, binding });
    const cleanup = () => {
      if (sessions.get(key)?.channel === channel) sessions.delete(key);
      channel.stop();
    };
    try {
      await channel.start();
      if (signal.aborted) cleanup();
      else console.log("[port-bridge]", side, port);
      return cleanup;
    } catch (error) {
      cleanup();
      throw error;
    }
  });
  server.handle(send, bytes => get(Buffer.from(bytes.subarray(0, 16)).toString("hex")).receive(bytes));
  server.handle(tune, ({ key, window }) => { get(key).configure(window); return true; });
  let testing = false;
  server.handle(measure, async ({ key, size, width, extended }) => {
    if (testing) throw Error("Another speed test is running on this host.");
    testing = true;
    try {
      const result = await get(key).sample(size, width, extended);
      if (extended) console.log("[port-bridge] limit", width, JSON.stringify(result));
      return result;
    } finally { testing = false; }
  });
  server.handle(report, ({ key, download, upload }) => {
    get(key);
    console.log("[port-bridge] diagnostic", JSON.stringify({ download, upload }));
    return true;
  });
  return () => { for (const { channel } of sessions.values()) channel.stop(); };
}
