import type { getPaseoClient } from "@getpaseo/plugin/client";
import { runtimeFiles, type Package } from "../shared/distribution.ts";
import { checkConfig } from "./inventory.ts";

type Api = ReturnType<typeof getPaseoClient>;
type Terminal = Awaited<ReturnType<Api["terminals"]["create"]>>;

// This fixed receiver runs as node, never an interactive shell. File contents
// travel on stdin, not in command lines. No labels or paths become commands.
export const receiver = String.raw`
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { execFileSync } = require("node:child_process");
const [id, digest, length, names] = process.argv.slice(1);
const home = os.homedir();
const win = process.platform === "win32";
function finish(result) {
  process.stdin.pause();
  console.log("PB_RESULT:" + result);
  setTimeout(() => process.exit(), 12000);
}
function cli(...args) {
  // Windows CLI is a batch file. Only fixed verbs and the generated, checked
  // basename below may enter cmd. No host-supplied values or user input.
  if (!args.every(a => /^[a-zA-Z0-9._/-]+$/.test(a))) throw Error("path");
  const argv = win ? ["/d", "/s", "/c", "paseo.cmd " + args.join(" ") + " --json"] : [...args, "--json"];
  return JSON.parse(execFileSync(win ? "cmd.exe" : "paseo", argv,
    { cwd: home, encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"] }));
}
function preflight() {
  if (cli("status").serverId !== id) throw Error("wrong-host");
  if (cli("plugin", "ls").some(p => ["port-bridge", "relay-ports-poc"].includes(p.id)))
    throw Error("exists");
}
function install(data) {
  const bytes = Buffer.from(data, "base64");
  if (require("node:crypto").createHash("sha256").update(bytes).digest("hex") !== digest)
    throw Error("checksum");
  const files = JSON.parse(require("node:zlib").gunzipSync(bytes, {maxOutputLength: 1048576}));
  if (JSON.stringify(Object.keys(files)) !== names ||
      JSON.parse(files["paseo-plugin.json"]).id !== "port-bridge") throw Error("package");
  const lock = path.join(home, ".port-bridge-install.lock");
  fs.mkdirSync(lock, {mode:0o700});
  try { preflight(); register(files); }
  finally { fs.rmdirSync(lock); }
}
function register(files) {
  const dir = fs.mkdtempSync(path.join(home, ".port-bridge-"));
  const local = "./" + path.basename(dir);
  if (!/^\.\/\.port-bridge-[a-zA-Z0-9]+$/.test(local)) throw Error("path");
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), {recursive:true, mode:0o700});
    fs.writeFileSync(file, text, {flag:"wx", mode:0o600});
  }
  cli("plugin", "install", local);
  const item = cli("plugin", "ls").find(p => p.id === "port-bridge");
  if (!item || item.path !== dir || item.status !== "running") throw Error("not-running");
  cli("plugin", "reload", "port-bridge");
}
function failed(error) {
  finish(["wrong-host","exists","checksum","package","not-running"].includes(error.message) ?
    error.message : "cli");
}
setTimeout(() => process.exit(1), 120000).unref();
try {
  preflight();
  let data = "";
  process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  function receive(chunk) {
    data += chunk;
    if (data.length < Number(length)) return;
    process.stdin.off("data", receive);
    try { install(data); finish("ok"); } catch (e) { failed(e); }
  }
  process.stdin.on("data", receive);
  console.log("PB_READY");
} catch (e) { failed(e); }
`;

const errors: Record<string, string> = {
  "wrong-host": "The CLI points to a different daemon.",
  exists: "Port Bridge or its prototype is already configured. Check Settings → Plugins.",
  checksum: "Transfer checksum mismatch.", package: "Unexpected plugin package.",
  "not-running": "Installed but not running. Check Settings → Plugins.",
  cli: "Setup failed. Check Node.js, the Paseo CLI and Settings → Plugins on the destination.",
};

async function wait(t: Terminal, ready: boolean) {
  const until = Date.now() + (ready ? 35000 : 80000);
  while (Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 400));
    const { lines } = await t.capture({ stripAnsi: true });
    const output = lines.join("\n");
    const result = /PB_RESULT:([a-z-]+)/.exec(output)?.[1];
    if (result === "ok" && !ready) return;
    if (result) throw Error(errors[result] ?? "Unexpected installer response.");
    if (ready && output.includes("PB_READY")) return;
  }
  throw Error("Setup timed out. Check Settings → Plugins before retrying.");
}

export async function install(api: Api, id: string, workspaceId: string, pkg: Package) {
  if (id === pkg.source || !/^srv_[\w-]{1,128}$/.test(id) || !/^[a-f0-9]{64}$/.test(pkg.sha256)
      || !/^[A-Za-z0-9+/]+=*$/.test(pkg.payload)) throw Error("Invalid installation request.");
  const { self } = await api.hosts.list();
  const { config } = await api.config.get();
  if (self.serverId !== id || checkConfig(config) !== "Not installed")
    throw Error("Host or plugin status changed. Refresh the host list.");
  const t = await api.terminals.create({ workspaceId, name: "Install Port Bridge",
    command: "node", args: ["-e", receiver, id, pkg.sha256, String(pkg.payload.length), JSON.stringify(runtimeFiles)],
    size: { rows: 24, cols: 120 } });
  try {
    await wait(t, true);
    if (checkConfig((await api.config.get()).config) !== "Not installed")
      throw Error("Plugin status changed. Refresh the host list.");
    for (let i = 0; i < pkg.payload.length; i += 2048) {
      const part = pkg.payload.slice(i, i + 2048);
      if (t.write(part) !== part.length) throw Error("Transfer interrupted.");
    }
    await wait(t, false);
  } finally { await t.kill().catch(() => {}); }
}
