import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runtimeFiles, VERSION } from "../../shared/distribution.ts";

const [pkg] = JSON.parse(readFileSync(0, "utf8"));
assert.equal(pkg.name, "paseo-port-bridge");
assert.equal(pkg.version, VERSION);
if (process.env.GITHUB_REF_TYPE === "tag") {
  assert.equal(process.env.GITHUB_REF_NAME, "v" + VERSION);
}

// The npm preview includes listing assets; the host-to-host installer
// deliberately sends only the runtime allowlist, without binary files.
const listing = [
  "OVERVIEW.md", "assets/desktop.png", "assets/mobile.png",
  "assets/icon.png", "assets/icon.svg",
];
assert.deepEqual(pkg.files.map(file => file.path).sort(), [...runtimeFiles, ...listing].sort());
console.log(`${pkg.name}@${VERSION}: verified ${pkg.files.length} package files`);
