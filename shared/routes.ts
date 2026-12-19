import { MAX_WINDOW, type Mode } from "./window.ts";
export type Rule = { source: string; port: number; mapped: number; auto: boolean; window?: Mode };
export type Route = Rule & { destination: string };

export const validHost = (s: unknown): s is string =>
  typeof s === "string" && /^srv_[\w-]{1,128}$/.test(s);
export const validPort = (p: number) => Number.isInteger(p) && p >= 1 && p <= 65535;
export const slot = (r: Route) => r.destination + ":" + r.mapped;
export const origin = (r: Route) => r.source + ":" + r.port;
export const same = (a: Route, b: Route) => slot(a) === slot(b) && origin(a) === origin(b);

export function validate(dest: string, rules: Rule[]) {
  if (!validHost(dest) || !Array.isArray(rules) || rules.length > 32)
    throw Error("Each destination host supports up to 32 forwards.");
  const ports = new Set<number>();
  for (const r of rules) {
    if (!r || !validHost(r.source) || r.source === dest || typeof r.auto !== "boolean")
      throw Error("Choose two different hosts.");
    if (!validPort(r.port) || !validPort(r.mapped)) throw Error("Enter a port between 1 and 65535.");
    if (r.window !== undefined && r.window !== "auto" &&
        (!Number.isInteger(r.window) || r.window < 1 || r.window > MAX_WINDOW))
      throw Error("Invalid transfer window.");
    if (ports.has(r.mapped)) throw Error("A forward already uses this destination port.");
    ports.add(r.mapped);
  }
  return rules;
}

export function conflict(r: Route, routes: Route[]) {
  if (routes.some(x => slot(x) === slot(r))) return "A forward already uses this destination port.";
  if (routes.some(x => slot(x) === origin(r) || origin(x) === slot(r)))
    return "You can’t chain one port forward through another.";
  return "";
}

export function portNumber(value: string) {
  const clean = value.trim();
  return /^\d{1,5}$/.test(clean) && validPort(Number(clean)) ? Number(clean) : 0;
}
