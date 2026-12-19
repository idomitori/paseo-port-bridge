import { lstat, readFile, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

// A Windows user can request one fixed-port test without a second listener.
// Only accept a fresh regular file containing the two explicit server IDs.
export function watchRequest(local: string, run: (target: string, extended: boolean) => Promise<void>,
  file = join(homedir(), ".relay-ports-benchmark")) {
  let reading = false, disposed = false;
  async function check() {
    if (disposed || reading) return;
    reading = true;
    try {
      const stat = await lstat(file);
      if (!stat.isFile() || stat.size > 200 || Math.abs(Date.now() - stat.mtimeMs) > 60000) return;
      const [source, target, type, extra] = (await readFile(file, "utf8")).trim().split(/\s+/);
      if (source !== local || !target || !/^srv_[\w-]+$/.test(target) || (type && type !== "limits") || extra) return;
      if (disposed) return;
      await unlink(file);
      if (!disposed) await run(target, type === "limits");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("[ports] request failed");
    } finally { reading = false; }
  }
  const timer = setInterval(check, 1000);
  return () => { disposed = true; clearInterval(timer); };
}
