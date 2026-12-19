import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { MAX_WINDOW, LIMITS, WINDOWS } from "./window";
import { z } from "zod";

const port = z.number().int().min(1).max(65535);
const host = z.string().regex(/^srv_[\w-]{1,128}$/);
const mode = z.union([z.literal("auto"), z.number().int().min(1).max(MAX_WINDOW)]);
const width = z.union([z.literal(WINDOWS), z.literal(LIMITS)]);
const rules = z.array(z.object({ source: host, port, mapped: port, auto: z.boolean(), window: mode.optional() })).max(32);
export const getDistribution = defineRpc({
  name: "ports.distribution", input: z.object({}),
  output: z.object({ source: host, version: z.string().regex(/^\d+\.\d+\.\d+$/),
    sha256: z.string().regex(/^[0-9a-f]{64}$/), payload: z.string().max(800000) }),
});
export const discover = defineRpc({
  name: "ports.discover", input: z.object({}), output: z.array(port),
});
export const link = defineSubscription({
  name: "ports.adaptive.link",
  input: z.object({ key: z.string().regex(/^[a-f0-9]{32}$/), side: z.enum(["listen", "connect"]), port, peer: host, peerPort: port, window: mode }),
  event: z.instanceof(Uint8Array),
});
export const send = defineRpc({
  name: "ports.fast.send", input: z.instanceof(Uint8Array), output: z.boolean(),
});

export const remember = defineRpc({
  name: "ports.routes.save",
  input: z.object({ local: host, before: rules, rules }),
  output: z.boolean(),
});

export const control = defineSubscription({
  name: "ports.control.v6", input: z.object({}),
  event: z.discriminatedUnion("type", [
    z.object({ type: z.literal("hello"), id: host, label: z.string(), platform: z.string(), rules }),
    z.object({ type: z.literal("preference"), rules }),
  ]),
});

const token = z.string().regex(/^[a-f0-9]{32}$/);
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
