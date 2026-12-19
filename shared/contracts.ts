import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const link = defineSubscription({
  name: "ports.link",
  input: z.object({ key: z.string().regex(/^[a-f0-9]{32}$/), side: z.enum(["listen", "connect"]) }),
  event: z.instanceof(Uint8Array),
});
export const send = defineRpc({
  name: "ports.send", input: z.instanceof(Uint8Array), output: z.boolean(),
});

const token = z.string().regex(/^[a-f0-9]{32}$/);
export const measure = defineRpc({
  name: "ports.measure",
  input: z.object({ key: token, size: z.union([z.literal(32), z.literal(65536)]) }),
  output: z.number().nonnegative(),
});
const timing = z.object({
  ackMs: z.number().nonnegative(), kibPerSec: z.number().nonnegative(),
});
export const report = defineRpc({
  name: "ports.report",
  input: z.object({ key: token, download: timing, upload: timing }),
  output: z.boolean(),
});
