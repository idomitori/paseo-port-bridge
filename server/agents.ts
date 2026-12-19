import { defineAgentTool, type AgentToolDefinition, type PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import type { Coordinator } from "./coordinator";
import type { Query } from "../shared/actions";
import { permissions } from "../shared/contracts.ts";

const host = z.string().regex(/^srv_[\w-]{1,128}$/).describe("Exact server ID from port_bridge_list_hosts, never a label.");
const port = z.number().int().min(1).max(65535);
const route = { source: host, port, destination: host, mapped: port };
const windowSize = z.union([z.literal("auto"), z.literal([8, 16, 32, 64, 128, 256])]);
const identify = "Use all four fields from port_bridge_list. Ask if the route is ambiguous.";
export type Access = "off" | "read" | "manage";

export function agentTools(hub: Coordinator, access: () => Promise<Access>): AgentToolDefinition[] {
  function tool<S extends z.ZodType>(op: Query["op"], description: string, input: S,
      query: (args: z.output<S>, self: string) => Query) {
    const write = !["list_hosts", "list", "discover"].includes(op);
    return defineAgentTool({
      name: "port_bridge_" + op,
      description: description + (write ? " Requires Manage access on the agent host and an explicit user request." : ""),
      input,
      async execute(args, { paseo, signal }) {
        const mode = await access();
        if (mode === "off" || (write && mode !== "manage"))
          return { isError: true, text: "Not permitted. Review Port Bridge → Hosts → Agent access on the agent host." };
        const { self } = await paseo.hosts.list();
        const q = query(args, self.serverId);
        if ("destination" in q && q.source === q.destination) throw Error("Choose two different hosts.");
        const result = await hub.request(q, signal);
        return { structuredContent: JSON.parse(result) };
      },
    });
  }
  return [
    tool("list_hosts", "List ready Port Bridge hosts visible to a connected Desktop and the current agent host. Use IDs; ask if ambiguous.",
      z.object({}), () => ({ op: "list_hosts" })),
    tool("list", "List saved TCP forwards and actual listener status in the connected Desktop. Active does not imply a healthy application.",
      z.object({}), () => ({ op: "list" })),
    tool("discover", "Suggest local IPv4 TCP listeners on a ready source host (default: agent host). Manual ports need not appear.",
      z.object({ source: host.optional() }), (a, self) => ({ op: "discover", source: a.source ?? self })),
    tool("forward", "Forward a service port from source (default: agent host) to 127.0.0.1:mapped on destination. Default mapped=port, auto=true. Never guess a destination. Existing identical routes start without changing settings.",
      z.object({ ...route, source: host.optional(), mapped: port.optional(), auto: z.boolean().optional() }),
      (a, self) => ({ ...a, op: "forward", source: a.source ?? self, mapped: a.mapped ?? a.port })),
    tool("start", "Start a saved forward without changing auto-connect. " + identify,
      z.object(route), a => ({ ...a, op: "start" })),
    tool("stop", "Stop a listener and disable auto-connect without removing the row. " + identify,
      z.object(route), a => ({ ...a, op: "stop" })),
    tool("remove", "Permanently remove a saved forward only if deletion was requested. " + identify,
      z.object(route), a => ({ ...a, op: "remove" })),
    tool("configure", "Change auto-connect or transfer window without stopping the listener. " + identify,
      z.object({ ...route, auto: z.boolean().optional(), window: windowSize.optional() }),
      a => ({ ...a, op: "configure" })),
    tool("speed_test", "Run a synthetic 60 MiB transfer. Use extended (320 MiB) only with explicit approval. " + identify,
      z.object({ ...route, extended: z.boolean().optional() }), a => ({ ...a, op: "speed_test" })),
  ];
}

export function registerAgents(server: PluginServerContext, hub: Coordinator) {
  const settings = server.registerSettings(permissions);
  const access = async (): Promise<Access> => {
    const state = await settings.read();
    return state.status === "ready" ? state.values.access : "off";
  };
  const tools = agentTools(hub, access);
  server.addHook("agent.open.before", async ({ request }) => {
    if (request.purpose !== "interactive" || request.background || !request.capabilities.tools) return;
    const blocked = new Set([...request.capabilities.disabledTools, ...request.tools.map(t => t.name)]);
    return { ...request, tools: [...request.tools, ...tools.filter(t => !blocked.has(t.name))] };
  });
}
