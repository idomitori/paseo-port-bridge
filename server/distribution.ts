import { createHash } from "node:crypto";
import { readFile, realpath, lstat } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { bundleFiles, runtimeFiles, VERSION, type Package, type Profile } from "../shared/distribution.ts";

export async function distribution(source: string, directory: string, profile: Profile = "runtime"): Promise<Package> {
  const root = await realpath(directory);
  const files: Record<string, string> = {};
  let remaining = 512 * 1024;
  for (const name of profile === "bundle" ? bundleFiles : runtimeFiles) {
    const path = join(root, name);
    const stat = await lstat(path);
    if (!stat.isFile() || await realpath(path) !== path || (remaining -= stat.size) < 0)
      throw Error("Unexpected file in Port Bridge installation: " + name);
    files[name] = await readFile(path, "utf8");
  }
  const { name, version } = JSON.parse(files["package.json"]!);
  if (version !== VERSION) throw Error("Source version changed. Reload Port Bridge first.");
  if (name !== "paseo-port-bridge" || JSON.parse(files["paseo-plugin.json"]!).id !== "port-bridge")
    throw Error("Unexpected source plugin.");
  const bytes = gzipSync(JSON.stringify(files));
  return { source, version, sha256: createHash("sha256").update(bytes).digest("hex"),
    payload: bytes.toString("base64") };
}
