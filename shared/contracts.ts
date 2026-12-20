import { defineRpc, defineSubscription, defineSettings } from "@getpaseo/plugin";
import { MAX_WINDOW, LIMITS, WINDOWS } from "./window.ts";
import { z } from "zod";

const token = z.string().regex(/^[a-f0-9]{32}$/);
const port = z.number().int().min(1).max(65535);
const host = z.string().regex(/^srv_[\w-]{1,128}$/);
const mode = z.union([z.literal("auto"), z.number().int().min(1).max(MAX_WINDOW)]);
const width = z.union([z.literal(WINDOWS), z.literal(LIMITS)]);
const rule = z.object({ source: host, port, mapped: port, auto: z.boolean(), window: mode.optional() });
const rules = z.array(rule).max(32);
export const permissions = defineSettings({
  id: "agent-access", scope: "host", version: 1,
  schema: z.object({ access: z.enum(["off", "read", "manage"]).default("read") }),
});
export const displaySettings = defineSettings({
  id: "display", scope: "host", version: 1,
  schema: z.object({ manualWindow: z.boolean().default(false) }),
});
const listener = z.object({
  listening: z.boolean(), process: z.string().max(80).optional(), service: z.string().max(80).optional(),
});
export const inspectListeners = defineRpc({
  name: "ports.listeners", input: z.object({ ports: z.array(port).min(1).max(256) }),
  output: z.array(listener.extend({ port })).max(256),
});
export const getDistribution = defineRpc({
  name: "ports.distribution", input: z.object({ profile: z.enum(["runtime", "bundle"]).optional() }),
  output: z.object({ source: host, version: z.string().regex(/^\d+\.\d+\.\d+$/),
    sha256: z.string().regex(/^[0-9a-f]{64}$/), payload: z.string().max(800000) }),
});
export const discover = defineRpc({
  name: "ports.discover", input: z.object({}), output: z.array(port),
});
export const link = defineSubscription({
  name: "ports.adaptive.link",
  input: z.object({ client: token, key: token, side: z.enum(["listen", "connect"]), port, peer: host, peerPort: port, window: mode }),
  event: z.instanceof(Uint8Array),
});
export const send = defineRpc({
  name: "ports.fast.send", input: z.instanceof(Uint8Array), output: z.boolean(),
});

const action = z.object({
  op: z.enum(["forward", "start", "stop", "remove", "configure", "speed_test", "remap"]),
  source: host, destination: host, mapped: port, port, auto: z.boolean().optional(),
  window: mode.optional(), extended: z.boolean().optional(), newMapped: port.optional(),
});
const query = z.union([action, z.object({ op: z.enum(["list_hosts", "list"]), overview: z.boolean().optional() }),
  z.object({ op: z.literal("discover"), source: host })]);
const state = { rules, owned: z.array(port), active: z.array(port),
  revision: z.number().int(), halt: port.optional(), moved: z.object({ from: port, to: port }).optional() };
export const control = defineSubscription({
  name: "ports.control.v7", input: z.object({ client: token }),
  event: z.discriminatedUnion("type", [
    z.object({ type: z.literal("hello"), id: host, label: z.string(), platform: z.string(), version: z.string().optional(), ...state }),
    z.object({ type: z.literal("state"), ...state }),
    z.object({ type: z.literal("job"), id: z.string(), query, owner: z.boolean(), deadline: z.number() }),
  ]),
});
// Native controllers never register for Desktop election or receive stream keys.
const count = z.number().int().nonnegative();
export const overview = defineRpc({
  name: "ports.mobile.overview", input: z.object({}),
  output: z.object({
    hosts: z.array(z.object({ id: host, label: z.string(), platform: z.string(), version: z.string().optional() })).max(256),
    forwards: z.array(z.object({
      route: rule.extend({ destination: host }), active: z.boolean(), listener: listener.optional(),
      stats: z.object({ count, up: count, down: count }).optional(),
      retryMs: count.optional(), error: z.string().max(512).optional(), starting: z.boolean().optional(),
    })).max(8192),
  }),
});
export const mobileDiscover = defineRpc({
  name: "ports.mobile.discover", input: z.object({ source: host }), output: z.array(port),
});
export const mobileCommand = defineRpc({
  name: "ports.mobile.command",
  input: action.omit({ extended: true }).extend({ op: z.enum(["forward", "start", "stop", "remove", "configure", "remap"]) }),
  output: z.boolean(),
});
export const presence = defineRpc({
  name: "ports.peers", input: z.object({ client: token, peers: z.array(host).max(256) }), output: z.boolean(),
});
export const command = defineRpc({ name: "ports.command", input: action, output: z.string() });
export const reply = defineRpc({
  name: "ports.reply", input: z.object({ client: token, id: z.string(), result: z.string().max(512000).optional(),
    error: z.string().max(2048).optional() }), output: z.boolean(),
});
export const tune = defineRpc({
  name: "ports.tune", input: z.object({ key: token, window: mode }), output: z.boolean(),
});
export const measure = defineRpc({
  name: "ports.window.measure",
  input: z.object({ key: token, size: z.union([z.literal(32), z.literal(65536)]), width, extended: z.boolean() }),
  output: z.object({ ms: z.number().nonnegative(), loadedMs: z.number(), peak: z.number() }),
});
const timing = z.object({
  ackMs: z.number().nonnegative(),
  rates: z.array(z.object({ width, kibPerSec: z.number().nonnegative(),
    loadedMs: z.number(), peak: z.number() })).max(WINDOWS.length),
});
export const report = defineRpc({
  name: "ports.window.report",
  input: z.object({ key: token, download: timing, upload: timing }),
  output: z.boolean(),
});
