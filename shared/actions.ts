import type { Mode } from "./window";
import type { Rule, Route } from "./routes";
import { validPort, validate } from "./routes.ts";

export type Action = {
  op: "forward" | "start" | "stop" | "remove" | "configure" | "speed_test" | "remap";
  destination: string; mapped: number;
  source: string; port: number;
  auto?: boolean; window?: Mode; extended?: boolean; newMapped?: number;
};
export type Query = Action | { op: "list" | "list_hosts"; overview?: boolean } | { op: "discover"; source: string };
export type Traffic = { count: number; up: number; down: number };
export type Listener = { listening: boolean; process?: string; service?: string };
export type Overview = {
  hosts: { id: string; label: string; platform: string; version?: string }[];
  forwards: { route: Route; active: boolean; listener?: Listener; stats?: Traffic; retryMs?: number; error?: string; starting?: boolean }[];
};
export type State = { rules: Rule[]; owned: number[]; active: number[]; revision: number; halt?: number; moved?: { from: number; to: number } };
export type Job = { type: "job"; id: string; owner: boolean; query: Query; deadline: number };
export type Update = Job | ({ type: "state" } & State);

export function editRules(before: Rule[], a: Action) {
  const { destination, mapped, source, port } = a;
  const old = before.find(r => r.mapped === mapped);
  if (old && (old.source !== source || old.port !== port))
    throw Error("Destination port belongs to another forward. Refresh the list.");
  if (!old && a.op !== "forward") throw Error("Forward not found. Refresh the list.");
  if (a.op === "configure" && a.auto === undefined && a.window === undefined)
    throw Error("Specify auto or window.");
  const rules = before.slice();
  if (!old) rules.push({ source, port, mapped, auto: a.auto ?? true, window: a.window });
  else if (a.op === "remap") {
    if (a.newMapped === undefined || !validPort(a.newMapped) || a.newMapped === mapped)
      throw Error("Choose a different destination port between 1 and 65535.");
    rules[before.indexOf(old)] = { ...old, mapped: a.newMapped };
  }
  else if (a.op === "remove") rules.splice(before.indexOf(old), 1);
  else if (a.op === "stop") rules[before.indexOf(old)] = { ...old, auto: false };
  else if (a.op === "configure") rules[before.indexOf(old)] = {
    ...old, auto: a.auto ?? old.auto, window: a.window ?? old.window,
  };
  validate(destination, rules);
  return rules;
}

export function action(op: Action["op"], r: Route): Action {
  return { op, source: r.source, destination: r.destination, mapped: r.mapped, port: r.port };
}
