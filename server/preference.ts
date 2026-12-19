import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { validate, validHost, type Rule } from "../shared/routes.ts";

// Destination-owned routes. Read the old 18080 setting without rewriting it
// until the user actually changes a row.
export function preference(local: string, dir = homedir()) {
  if (!validHost(local)) throw Error("Invalid server ID");
  const path = join(dir, ".relay-ports-" + local + ".json");
  async function read(): Promise<Rule[]> {
    try {
      const data = JSON.parse(await readFile(path, "utf8"));
      if (data.local !== local) throw Error("Invalid forwarding preference");
      if (data.version === 2) return validate(local, data.rules);
      if (data.version === undefined && data.port === 18080)
        return validate(local, [{ source: data.target, port: 18080, mapped: 18080, auto: true }]);
      throw Error("Unknown forwarding format");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
  }
  async function save(rules: Rule[]) {
    validate(local, rules);
    const tmp = path + "." + randomUUID();
    try {
      await writeFile(tmp, JSON.stringify({ version: 2, local, rules }),
        { flag: "wx", mode: 0o600 });
      await rename(tmp, path);
    } finally { await rm(tmp, { force: true }); }
  }
  return { read, save };
}
