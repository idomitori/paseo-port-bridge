import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { WINDOWS } from "./window";
import { z } from "zod";

export const link = defineSubscription({
  name: "ports.fast.link",
  input: z.object({ key: z.string().regex(/^[a-f0-9]{32}$/), side: z.enum(["listen", "connect"]) }),
  event: z.instanceof(Uint8Array),
});
export const send = defineRpc({
  name: "ports.fast.send", input: z.instanceof(Uint8Array), output: z.boolean(),
});

const autoTarget = z.string().regex(/^srv_[\w-]{1,128}$/).nullable();
export const remember = defineRpc({
  name: "ports.remember",
  input: z.object({ local: z.string(), target: autoTarget }),
  output: z.boolean(),
});

export const control = defineSubscription({
  name: "ports.control.v4", input: z.object({}),
  event: z.discriminatedUnion("type", [
    z.object({ type: z.literal("hello"), id: z.string(), label: z.string(), platform: z.string(), target: autoTarget }),
    z.object({ type: z.literal("preference"), target: autoTarget }),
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
