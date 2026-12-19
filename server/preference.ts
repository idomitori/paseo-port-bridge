import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

function validate(id: string) {
  if (!/^srv_[\w-]{1,128}$/.test(id)) throw Error("Invalid server ID");
  return id;
}

// Keep this preference outside the plugin install, scoped to the Windows daemon.
export function preference(local: string, dir = homedir()) {
  const path = join(dir, ".relay-ports-" + validate(local) + ".json");
  async function read(): Promise<string | null> {
    try {
      const data = JSON.parse(await readFile(path, "utf8"));
      if (data.local !== local || data.port !== 18080 || typeof data.target !== "string" ||
          data.target === local) throw Error("Invalid forwarding preference");
      return validate(data.target);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }
  async function save(target: string | null) {
    if (target === null) return rm(path, { force: true });
    if (target === local) throw Error("Target must be a different host");
    const tmp = path + "." + randomUUID();
    try {
      await writeFile(tmp, JSON.stringify({ local, target: validate(target), port: 18080 }),
        { flag: "wx", mode: 0o600 });
      await rename(tmp, path);
    } finally { await rm(tmp, { force: true }); }
  }
  return { read, save };
}
