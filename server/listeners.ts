import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { validPort } from "../shared/routes.ts";
import type { Listener } from "../shared/actions.ts";

// Port suggestions and destination checks never request process metadata.
export function parseListeners(raw: string, platform: string) {
  const found = new Set<number>();
  for (const line of raw.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (platform === "linux" && cols[3] === "0A") {
      const match = /^(?:0100007F|00000000):([0-9A-F]{4})$/i.exec(cols[1] ?? "");
      if (match) found.add(parseInt(match[1]!, 16));
    } else if (platform === "darwin") {
      // lsof -Fn: "n" records are numeric names (one per matching socket).
      const match = /^n(?:127\.0\.0\.1|\*|0\.0\.0\.0):(\d+)$/.exec(line.trim());
      if (match) found.add(Number(match[1]));
    } else if (platform === "win32" && cols[0] === "TCP" && cols[3] === "LISTENING") {
      const match = /^(?:127\.0\.0\.1|0\.0\.0\.0):(\d+)$/.exec(cols[1] ?? "");
      if (match) found.add(Number(match[1]));
    }
  }
  return [...found].filter(validPort).sort((a,b) => a - b);
}

// Only return short names for the requested ports. No command lines, paths or PIDs.
function shortName(raw?: string) {
  return raw?.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 80) || undefined;
}

export function parseDetails(ports: number[], platform: string, raw: string, tasks = "") {
  const found = new Map<number, Listener>();
  const names = new Map<string, string>();
  for (const line of tasks.split(/\r?\n/)) {
    const task = /^"([^"]+)","(\d+)",/.exec(line);
    if (task) names.set(task[2]!, task[1]!);
  }
  let command: string | undefined;
  for (const line of raw.split(/\r?\n/)) {
    let port: number, name: string | undefined, service: string | undefined;
    if (platform === "darwin") {
      if (line.startsWith("p")) command = undefined;
      if (line.startsWith("c")) command = line.slice(1);
      const match = /^n(?:127\.0\.0\.1|\*|0\.0\.0\.0):(\d+)$/.exec(line);
      if (!match) continue;
      port = Number(match[1]);
      name = command;
    } else if (platform === "win32") {
      const match = /^\s*TCP\s+(?:127\.0\.0\.1|0\.0\.0\.0):(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/.exec(line);
      if (!match) continue;
      port = Number(match[1]);
      name = names.get(match[2]!);
    } else {
      const match = /^LISTEN\s+\d+\s+\d+\s+(127\.0\.0\.1|0\.0\.0\.0|\*):(\d+)\s/.exec(line);
      if (!match || (match[1] === "*" && !/\bv6only:0\b/.test(line))) continue;
      port = Number(match[2]);
      name = /users:\(\("([^"]+)",pid=/.exec(line)?.[1];
      // A system unit can be visible even when the owner is privileged.
      if (!name) service = / cgroup:\/system\.slice\/([\w@.-]+\.service)(?:\s|$)/.exec(line)?.[1];
    }
    const detail: Listener = { listening: true };
    if (name) detail.process = shortName(name);
    if (service) detail.service = shortName(service);
    if (!found.has(port) || name) found.set(port, detail);
  }
  return ports.map(port => ({ port, ...(found.get(port) ?? { listening: false }) }));
}

const run = promisify(execFile);
const options = { timeout: 4000, windowsHide: true };

export async function listenerDetails(ports: number[]) {
  if (process.platform === "linux") {
    const ss = await run("/usr/bin/ss", ["-H", "-ltnpe"], options).catch(() => undefined);
    if (ss) return parseDetails(ports, "linux", ss.stdout);
    const bound = await listeners();
    return ports.map(port => ({ port, listening: bound.includes(port) }));
  }
  if (process.platform === "win32") {
    const dir = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
    const [net, tasks] = await Promise.all([
      run(join(dir, "netstat.exe"), ["-ano", "-p", "tcp"], options),
      run(join(dir, "tasklist.exe"), ["/FO", "CSV", "/NH"], options).catch(() => undefined),
    ]);
    return parseDetails(ports, "win32", net.stdout, tasks?.stdout);
  }
  if (process.platform === "darwin") return parseDetails(ports, "darwin", await macListeners("-Fpcn"));
  throw Error("Listener details unavailable.");
}

async function macListeners(fields: string) {
  try {
    return (await run("/usr/sbin/lsof", ["-nP", "-a", "-i4TCP", "-sTCP:LISTEN", fields], options)).stdout;
  } catch (e) {
    const error = e as { code?: number; stderr?: string };
    if (error.code === 1 && !error.stderr?.trim()) return "";
    throw e;
  }
}

// Recheck on the destination before saving a new Auto route, even for
// commands not issued from the editor. Discovery is advisory if unavailable.
export async function checkDestination(port: number) {
  const ports: number[] = await listeners().catch(() => []);
  if (ports.includes(port)) throw Error("Port " + port + " is in use on the destination. Choose another mapped port.");
}

export async function listeners() {
  if (process.platform === "linux") return parseListeners(await readFile("/proc/net/tcp", "utf8"), "linux");
  if (process.platform === "darwin") return parseListeners(await macListeners("-Fn"), "darwin");
  if (process.platform === "win32") {
    const program = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "netstat.exe");
    const { stdout } = await promisify(execFile)(program, ["-an", "-p", "tcp"],
      { timeout: 4000, windowsHide: true });
    return parseListeners(stdout, "win32");
  }
  return [];
}
