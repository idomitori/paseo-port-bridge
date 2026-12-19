import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { WINDOWS } from "./window";
import { z } from "zod";

const port = z.number().int().min(1).max(65535);
const host = z.string().regex(/^srv_[\w-]{1,128}$/);
const rules = z.array(z.object({ source: host, port, mapped: port, auto: z.boolean() })).max(32);
export const discover = defineRpc({
  name: "ports.discover", input: z.object({}), output: z.array(port),
});
export const link = defineSubscription({
  name: "ports.routes.link",
  input: z.object({ key: z.string().regex(/^[a-f0-9]{32}$/), side: z.enum(["listen", "connect"]), port, peer: host, peerPort: port }),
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
  name: "ports.control.v5", input: z.object({}),
  event: z.discriminatedUnion("type", [
    z.object({ type: z.literal("hello"), id: host, label: z.string(), platform: z.string(), rules }),
    z.object({ type: z.literal("preference"), rules }),
    z.object({ type: z.literal("benchmark"), target: z.string() }),
  ]),
});

const token = z.string().regex(/^[a-f0-9]{32}$/);
export const measure = defineRpc({
  name: "ports.window.measure",
  input: z.object({ key: token, size: z.union([z.literal(32), z.literal(65536)]), width: z.literal(WINDOWS) }),
  output: z.number().nonnegative(),
});
const timing = z.object({
  ackMs: z.number().nonnegative(),
  rates: z.array(z.object({ width: z.literal(WINDOWS), kibPerSec: z.number().nonnegative() })).length(WINDOWS.length),
});
export const report = defineRpc({
  name: "ports.window.report",
  input: z.object({ key: token, download: timing, upload: timing }),
  output: z.boolean(),
});
