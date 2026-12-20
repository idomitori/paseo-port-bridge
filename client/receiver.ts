// Fixed Node program passed as one argv entry, not a shell command.
// Only the transport and safe release constants live in the Desktop bundle.
// Keep the code self-contained: the destination may have no plugin yet.
export const receiver = String.raw`
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const [id, digest, length, names, options] = process.argv.slice(1);
const plan = JSON.parse(options);
const home = os.homedir();
const win = process.platform === "win32";
const receipt = ".port-bridge-receipt.json";
const sha = data => createHash("sha256").update(data).digest("hex");
const fail = code => { throw Error(code); };
function finish(result) {
  process.stdin.pause();
  console.log("PB_RESULT:" + result);
  setTimeout(() => process.exit(), 12000);
}
function cli(...args) {
  if (!args.every(a => /^[a-zA-Z0-9._/-]+$/.test(a))) fail("path");
  const argv = win ? ["/d", "/s", "/c", "paseo.cmd " + args.join(" ") + " --json"] : [...args, "--json"];
  return JSON.parse(execFileSync(win ? "cmd.exe" : "paseo", argv,
    { cwd: home, encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"] }));
}
function compare(a,b) {
  const valid = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
  if (!valid.test(a) || !valid.test(b)) fail("version");
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  return x[0]-y[0] || x[1]-y[1] || x[2]-y[2];
}
function fingerprint(dir) {
  if (!path.isAbsolute(dir) || dir === home || fs.realpathSync(dir) !== dir) fail("modified");
  let remaining = 1048576;
  const hashes = new Map();
  let stamp;
  function walk(prefix) {
    for (const part of fs.readdirSync(path.join(dir,prefix))) {
      const key = prefix + part, file = path.join(dir,key), st = fs.lstatSync(file);
      if (st.isDirectory() && !prefix && ["client","shared","server","test"].includes(part)) {
        walk(part + "/");
      } else {
        if (!st.isFile() || st.nlink !== 1 || (remaining -= st.size) < 0 ||
            hashes.size >= 128 || /[\r\n]/.test(key)) fail("modified");
        if (key === receipt) stamp = JSON.parse(fs.readFileSync(file,"utf8"));
        else hashes.set(key, sha(fs.readFileSync(file)));
      }
    }
  }
  walk("");
  const hash = sha([...hashes.keys()].sort().map(k=>k+"\0"+hashes.get(k)+"\n").join(""));
  return {hash, stamp};
}
function inspect(dir, recovery = false) {
  const {hash, stamp} = fingerprint(dir);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir,"package.json"),"utf8"));
  const version = pkg.version;
  const profile = fs.existsSync(path.join(dir,"package-lock.json")) ? "bundle" : "runtime";
  // 0.4.0 predated receipts. Accept only the two exact archived layouts.
  const legacy = {runtime:"e6b01a9303cd2410febc4aeaecdcc003ff9f707b1da517399c7ee6b3b65abd09",
    bundle:"1d346aa317b328d12b7e5525c6b2309f85458d8244b2f7830cdbc75af727ae02"};
  if (pkg.name !== "paseo-port-bridge" ||
      JSON.parse(fs.readFileSync(path.join(dir,"paseo-plugin.json"),"utf8")).id !== "port-bridge") fail("modified");
  if (stamp ? stamp.hash !== hash || stamp.version !== version || stamp.profile !== profile :
      version !== "0.4.0" || hash !== legacy[profile]) fail("modified");
  if (compare(plan.version, version) <= 0 && !recovery) fail("version");
  return {hash, version, profile};
}
function preflight() {
  const status = cli("status");
  if (status.serverId !== id) fail("wrong-host");
  if (compare(status.daemonVersion,plan.minimum) < 0) fail("incompatible");
  const plugins = cli("plugin","ls");
  const item = plugins.find(p => p.id === "port-bridge");
  if (plugins.some(p => p.id === "relay-ports-poc")) fail("exists");
  if (plan.mode === "install") {
    if (item) fail("exists");
    return;
  }
  if (!item || !item.enabled || item.status !== "running" || item.installation?.identity?.kind !== "directory" ||
      item.path !== plan.dir || item.installation.identity.path !== item.path) fail("changed");
  const current = inspect(item.path);
  if (plan.mode === "update" && (current.hash !== plan.hash || current.version !== plan.before ||
      current.profile !== plan.profile)) fail("changed");
  return current;
}
function writePackage(dir, files) {
  for (const [name,text] of Object.entries(files)) {
    if (!/^(?:(?:server|shared|client|test)\/)?[a-zA-Z0-9_.-]+$/.test(name) ||
        [".","..",receipt].includes(name) || typeof text !== "string") fail("package");
    const file = path.join(dir,name);
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    fs.writeFileSync(file,text,{flag:"wx",mode:0o600});
    if (fs.readFileSync(file,"utf8") !== text) fail("checksum");
  }
  const {hash} = fingerprint(dir);
  fs.writeFileSync(path.join(dir,receipt),JSON.stringify({hash, version:plan.version, profile:plan.profile}),
    {flag:"wx",mode:0o600});
  return hash;
}
function reload(dir) {
  cli("plugin","reload","port-bridge");
  const item = cli("plugin","ls").find(p=>p.id === "port-bridge");
  if (!item || item.path !== dir || item.status !== "running") fail("not-running");
}
// Publish a complete, non-empty lock directory before the first destructive
// step. The filename is also the ownership claim: only one recovery process
// can rename the observed journal. Never steal a lock on a timer.
const lock = path.join(home,".port-bridge-install.lock");
const exists = file => !!fs.lstatSync(file,{throwIfNoEntry:false});
function acquire(record) {
  if (exists(lock)) fail("locked");
  const pending = fs.mkdtempSync(path.join(home,".port-bridge-lock-"));
  const file = require("node:crypto").randomUUID()+"."+process.pid+".json";
  fs.writeFileSync(path.join(pending,file),JSON.stringify({id, ...record}),{mode:0o600,flag:"wx",flush:true});
  try {
    if (exists(lock)) fail("locked");
    fs.renameSync(pending,lock);
  } catch {
    fs.unlinkSync(path.join(pending,file));
    fs.rmdirSync(pending);
    fail("locked");
  }
  return file;
}
function release(file) {
  const retired = path.join(home,".port-bridge-done-"+file);
  if (!exists(path.join(lock,file)) || exists(retired)) fail("changed");
  fs.renameSync(lock,retired);
  fs.unlinkSync(path.join(retired,file));
  fs.rmdirSync(retired);
}
function recovery() {
  if (!exists(lock)) fail("no-recovery");
  if (fs.realpathSync(lock)!==lock || !fs.lstatSync(lock).isDirectory()) fail("unknown-lock");
  const entries = fs.readdirSync(lock), file = entries[0];
  const match = /^([a-f0-9-]{36})\.([1-9]\d{0,9})\.json$/.exec(file);
  if (entries.length!==1 || !match) fail("unknown-lock");
  const journal = path.join(lock,file), st = fs.lstatSync(journal);
  if (!st.isFile() || st.nlink!==1 || st.size>32768) fail("unknown-lock");
  try { process.kill(Number(match[2]),0); fail("locked"); }
  catch(e) { if (e.code!=="ESRCH") fail("locked"); }
  const raw = fs.readFileSync(journal,"utf8");
  const {id:target,dir,box,before,after,version} = JSON.parse(raw);
  if (target!==id || cli("status").serverId!==id) fail("wrong-host");
  const list = cli("plugin","ls");
  const item = list.find(p=>p.id==="port-bridge");
  if (list.some(p=>p.id==="relay-ports-poc") || (item && (!item.enabled ||
      item.installation?.identity?.kind!=="directory" || item.installation.identity.path!==dir ||
      item.path!==dir))) fail("changed");
  // A missing installation directory can also suppress the runtime listing.
  // Desktop still has to verify the configured directory through the API.
  if (plan.dir!== (item || box ? dir : undefined)) fail("changed");
  function verified(folder,hash) {
    if (inspect(folder,true).hash!==hash) fail("modified");
  }
  let action, old;
  if (box) {
    if ((!item && exists(dir)) || !before || path.dirname(box)!==path.dirname(dir) ||
        !/^\.port-bridge-backup-[a-zA-Z0-9]+$/.test(path.basename(box)) ||
        fs.realpathSync(box)!==box) fail("changed");
    old = path.join(box,"previous");
    if (exists(old)) {
      verified(old,before);
      if (exists(dir)) {
        verified(dir,after);
        if (exists(path.join(box,"interrupted"))) fail("changed");
        action="rollback";
      } else action="restore";
    } else {
      verified(dir,before);
      action="reload";
    }
  } else {
    if (path.dirname(dir)!==home || !/^\.port-bridge-[a-zA-Z0-9]+$/.test(path.basename(dir))) fail("changed");
    verified(dir,after);
    action=item ? "reload" : "unlock";
  }
  compare(version,version);
  const token = sha(file+"\n"+raw+"\n"+action);
  if (plan.mode==="review") {
    console.log("PB_REPAIR:"+action+":"+version+":"+token);
    return finish("checked");
  }
  if (token!==plan.token) fail("changed");
  const claim = match[1]+"."+process.pid+".json";
  fs.renameSync(journal,path.join(lock,claim));
  // On failure keep the journal, including after a second interruption.
  if (action==="rollback") {
    verified(dir,after);
    fs.renameSync(dir,path.join(box,"interrupted"));
  }
  if (action==="rollback" || action==="restore") {
    verified(old,before);
    if (exists(dir)) fail("changed");
    fs.renameSync(old,dir);
  }
  if (action!=="unlock") {
    verified(dir,box ? before : after);
    reload(dir);
    verified(dir,box ? before : after);
  }
  release(claim);
  finish("ok");
}
function register(files) {
  const dir = fs.mkdtempSync(path.join(home,".port-bridge-"));
  const local = "./"+path.basename(dir);
  if (!/^\.\/\.port-bridge-[a-zA-Z0-9]+$/.test(local)) fail("path");
  const after = writePackage(dir,files);
  const file = acquire({dir,after,version:plan.version});
  try { preflight(); } catch(e) { release(file); throw e; }
  cli("plugin","install",local);
  reload(dir);
  release(file);
}
function update(files) {
  const dir = plan.dir;
  const box = fs.mkdtempSync(path.join(path.dirname(dir),".port-bridge-backup-"));
  const next = path.join(box,"next"), old = path.join(box,"previous");
  fs.mkdirSync(next,{mode:0o700});
  const hash = writePackage(next,files);
  const file = acquire({dir,box,before:plan.hash,after:hash,version:plan.before});
  try {
    preflight();
    fs.renameSync(dir,old);
  } catch(e) { release(file); throw e; }
  let swapped = false;
  try {
    if (inspect(old).hash !== plan.hash || exists(dir)) fail("changed");
    fs.renameSync(next,dir);
    swapped = true;
    reload(dir);
    if (inspect(dir,true).hash !== hash) fail("checksum");
  } catch {
    try {
      if (swapped) {
        if (inspect(dir,true).hash!==hash) fail("changed");
        fs.renameSync(dir,path.join(box,"failed"));
      }
      if (exists(dir)) fail("changed");
      fs.renameSync(old,dir);
      reload(dir);
    } catch { fail("rollback-failed"); }
    release(file);
    fail("rolled-back");
  }
  release(file);
}
function receivePackage(data) {
  const bytes = Buffer.from(data,"base64");
  if (sha(bytes) !== digest) fail("checksum");
  const files = JSON.parse(require("node:zlib").gunzipSync(bytes,{maxOutputLength:1048576}));
  if (JSON.stringify(Object.keys(files)) !== names) fail("package");
  const meta = JSON.parse(files["package.json"]), manifest = JSON.parse(files["paseo-plugin.json"]);
  if (manifest.id !== "port-bridge" || meta.name !== "paseo-port-bridge" ||
      meta.version !== plan.version || manifest.requirements.paseo !== ">="+plan.minimum) fail("package");
  if (exists(lock)) fail("locked");
  if (plan.mode === "update") update(files);
  else { preflight(); register(files); }
}
function failed(error) {
  finish(["wrong-host","exists","checksum","package","not-running","modified","changed","version",
    "locked","no-recovery","unknown-lock","incompatible","rolled-back","rollback-failed"].includes(error.message) ? error.message : "cli");
}
setTimeout(()=>process.exit(1),180000).unref();
try {
  if (plan.mode==="review" || plan.mode==="recover") recovery();
  else if (plan.mode === "inspect") {
    const current = preflight();
    console.log("PB_CHECK:" + current.version + ":" + current.profile + ":" + current.hash);
    finish("checked");
  } else {
    if (exists(lock)) fail("locked");
    preflight();
    let data = "";
    process.stdin.setRawMode(true);
    process.stdin.setEncoding("utf8");
    function receive(chunk) {
      data += chunk;
      if (data.length < Number(length)) return;
      process.stdin.off("data",receive);
      try { receivePackage(data); finish("ok"); } catch (e) { failed(e); }
    }
    process.stdin.on("data",receive);
    console.log("PB_READY");
  }
} catch (e) { failed(e); }
`;
