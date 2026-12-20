import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { validPort } from "../shared/routes.ts";

// Local OS tables only. No outgoing probes or process metadata.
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

// Recheck on the destination before saving a new Auto route, even for
// commands not issued from the editor. Discovery is advisory if unavailable.
export async function checkDestination(port: number) {
  const ports: number[] = await listeners().catch(() => []);
  if (ports.includes(port)) throw Error("Port " + port + " is in use on the destination. Choose another mapped port.");
}

export async function listeners() {
  if (process.platform === "linux") return parseListeners(await readFile("/proc/net/tcp", "utf8"), "linux");
  if (process.platform === "darwin") {
    try {
      const { stdout } = await promisify(execFile)("/usr/sbin/lsof",
        ["-nP", "-a", "-i4TCP", "-sTCP:LISTEN", "-Fn"], { timeout: 4000 });
      return parseListeners(stdout, "darwin");
    } catch (e) {
      const error = e as { code?: number; stderr?: string };
      if (error.code === 1 && !error.stderr?.trim()) return [];
      throw e;
    }
  }
  if (process.platform === "win32") {
    const program = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "netstat.exe");
    const { stdout } = await promisify(execFile)(program, ["-an", "-p", "tcp"],
      { timeout: 4000, windowsHide: true });
    return parseListeners(stdout, "win32");
  }
  return [];
}
