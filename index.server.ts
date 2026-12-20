import type { PluginServerContext } from "@getpaseo/plugin/server";
import { endpoint } from "./server/endpoint";
import { preference } from "./server/preference";
import { checkDestination, listeners } from "./server/listeners";
import { VERSION } from "./shared/distribution";
import { distribution } from "./server/distribution";
import { registerAgents } from "./server/agents";
import { Coordinator } from "./server/coordinator";
import { getDistribution, control, discover, link, measure, command, presence, reply, report,
  send, tune, overview, mobileDiscover, mobileCommand } from "./shared/contracts";
import type { Rule } from "./shared/routes";

export default function contribute(server: PluginServerContext) {
  type Session = { channel: ReturnType<typeof endpoint>; binding?: Rule };
  const sessions = new Map<string, Session>();
  const hub = new Coordinator(port => {
    for (const [key, s] of sessions) if (s.binding?.mapped === port) {
      sessions.delete(key);
      s.channel.stop();
    }
  });
  registerAgents(server, hub);
  function get(key: string) {
    const entry = sessions.get(key);
    if (!entry) throw Error("Session closed");
    return entry.channel;
  }
  server.handle(getDistribution, async ({ profile }, { paseo }) => {
    const { config } = await paseo.config.get();
    const entry = config.plugins?.["port-bridge"];
    if (entry?.source !== "directory") throw Error("A local Port Bridge installation is required as the source.");
    return distribution((await paseo.hosts.list()).self.serverId, entry.path, profile);
  });
  server.handle(discover, () => listeners());
  // A phone can reach a Desktop through the selected daemon. Do not join
  // the transport registry here, even when the phone knows both hosts.
  const lifetime = new AbortController();
  server.handle(overview, async () =>
    JSON.parse(await hub.request({ op: "list", overview: true }, lifetime.signal)));
  server.handle(mobileDiscover, async ({ source }) =>
    JSON.parse(await hub.request({ op: "discover", source }, lifetime.signal)).ports);
  server.handle(mobileCommand, async input => {
    const result = JSON.parse(await hub.request(input, lifetime.signal));
    if (result.destination !== input.destination || result.mapped !== input.mapped ||
        ((input.op === "forward" || input.op === "start") && !result.active))
      throw Error("Unexpected Desktop response. Refresh before retrying.");
    return true;
  });
  server.handle(presence, ({ client, peers }) => { hub.peers(client, peers); return true; });
  server.handle(reply, ({ client, id, result, error }) => hub.reply(client, id, result, error));
  server.handle(command, async (input, { paseo }) => {
    const { self } = await paseo.hosts.list();
    if (input.destination !== self.serverId) throw Error("Wrong destination.");
    return hub.command(input, preference(self.serverId), lifetime.signal, checkDestination);
  });
  server.handle(control, async ({ client }, { paseo, push, signal }) => {
    const { self } = await paseo.hosts.list();
    await hub.load(preference(self.serverId));
    if (signal.aborted) return;
    const state = hub.join(client, push);
    const cleanup = () => hub.leave(client);
    try {
      await push({ type: "hello", id: self.serverId, label: self.label, platform: process.platform, version: VERSION, ...state });
      if (signal.aborted) cleanup();
      return cleanup;
    } catch (e) { cleanup(); throw e; }
  });
  server.handle(link, async ({ client, side, key, port, peer, peerPort, window }, { push, signal }) => {
    let binding: Rule | undefined;
    if (side === "listen") {
      const rule = hub.binding(client, port, peer, peerPort);
      if (!rule) throw Error("This Desktop does not own this listener.");
      binding = rule;
    }
    if (sessions.has(key) || sessions.size >= 64) throw Error("Session limit");
    if (binding && [...sessions.values()].some(s => s.binding?.mapped === port))
      throw Error("Another session is active");
    const channel = endpoint(side, Buffer.from(key, "hex"), push, port, window, () => {
      if (sessions.get(key)?.channel === channel) {
        sessions.delete(key);
        hub.listening(port, false, true);
      }
    });
    sessions.set(key, { channel, binding });
    const cleanup = () => {
      if (sessions.get(key)?.channel === channel) {
        sessions.delete(key);
        if (binding) hub.listening(port, false);
      }
      channel.stop();
    };
    try {
      await channel.start(signal);
      if (signal.aborted || sessions.get(key)?.channel !== channel) cleanup();
      else {
        if (binding) hub.listening(port, true);
        console.log("[port-bridge]", side, port);
      }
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
  return () => { lifetime.abort(); hub.dispose(); for (const { channel } of sessions.values()) channel.stop(); };
}
