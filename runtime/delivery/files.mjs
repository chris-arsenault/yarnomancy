import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { spawn } from "node:child_process";
import { parseCampaign } from "../vite.mjs";
import pkg from "../package.json" with { type: "json" };

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = (file) => (existsSync(file) ? readFileSync(file) : null);
const same = (a, b) => (a === null ? b === null : b !== null && a.equals(b));
const regular = (file) => {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw Error("Expected a regular file at " + file);
};
export function configuration(path) {
  const root = realpathSync(dirname(resolve(path)));
  const config = JSON.parse(readFileSync(path, "utf8"));
  for (const key of ["manuscript", "experience", "output"]) {
    if (typeof config[key] !== "string" || !config[key].trim())
      throw Error("Missing " + key + " in " + path);
  }
  if (config.format !== 1) throw Error("Expected campaign format 1");
  if (
    config.verify !== undefined &&
    (typeof config.verify !== "string" || !config.verify.trim())
  )
    throw Error("Expected a verification command");
  if (
    config.routes !== undefined &&
    (!Array.isArray(config.routes) ||
      config.routes.some(
        (r) => !Array.isArray(r) || r.some((term) => typeof term !== "string"),
      ))
  )
    throw Error("Expected routes as lists of key=value terms");
  const output = resolve(root, config.output);
  const local = relative(root, output);
  if (
    isAbsolute(config.output) ||
    local.startsWith(".." + sep) ||
    isAbsolute(local) ||
    !local.endsWith(".yarn")
  )
    throw Error("Choose a .yarn output inside the consumer project");
  let folder = root;
  for (const segment of local.split(sep).slice(0, -1)) {
    folder = join(folder, segment);
    const st = lstatSync(folder, { throwIfNoEntry: false });
    if (st && !st.isDirectory())
      throw Error(
        "Output directory must be inside the project and cannot be a symlink",
      );
  }
  const lockfile = join(root, "yarnomancy.lock");
  regular(output);
  regular(lockfile);
  return { ...config, root, output, lockfile };
}

export function snapshot(config) {
  const bytes = read(config.output);
  const raw = read(config.lockfile);
  const lock = raw && JSON.parse(raw);
  if (
    raw &&
    (!lock ||
      lock.manuscript !== config.manuscript ||
      lock.experience !== config.experience ||
      lock.format !== config.format ||
      !lock.edition ||
      !lock.milestone ||
      !lock.library ||
      !/^[a-f0-9]{64}$/.test(lock.sha256))
  )
    throw Error("Invalid or mismatched yarnomancy.lock");
  const sha256 = bytes && hash(bytes);
  return { bytes, raw, lock, sha256, drift: !!lock && lock.sha256 !== sha256 };
}

// In a monorepo the game can still use an older vendored release.
function runtimeVersion({ output, root }) {
  for (let dir = dirname(output); ; dir = dirname(dir)) {
    const manifest = join(dir, "node_modules", pkg.name, "package.json");
    if (existsSync(manifest))
      return JSON.parse(readFileSync(manifest, "utf8")).version;
    if (dir === root) return pkg.version;
  }
}

export function candidate(config, edition, bytes) {
  const campaign = parseCampaign(bytes);
  const { data } = campaign;
  if (
    data.edition !== edition.id ||
    data.experience !== config.experience ||
    data.format !== config.format
  )
    throw Error(
      "Downloaded campaign does not match the selected edition, Experience or format",
    );
  const lock = {
    manuscript: config.manuscript,
    edition: edition.id,
    milestone: edition.name,
    experience: config.experience,
    format: data.format,
    sha256: hash(bytes),
    library: runtimeVersion(config),
  };
  return {
    campaign,
    bytes,
    lock,
    raw: Buffer.from(JSON.stringify(lock, null, 2) + "\n"),
  };
}

function replace(file, bytes) {
  if (bytes === null) {
    rmSync(file, { force: true });
    return;
  }
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, bytes, { flag: "wx" });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

async function verifyConsumer(config) {
  if (!config.verify)
    throw Error(
      "Set verify in yarnomancy.json to the consumer's test and build command",
    );
  const env = { ...process.env };
  delete env.YARNOMANCY_TOKEN;
  // Commands come exclusively from the local consumer's configuration.
  await new Promise((done, fail) => {
    const group = process.platform !== "win32";
    const child = spawn(config.verify, {
      shell: true,
      cwd: config.root,
      stdio: ["ignore", 2, 2],
      env,
      detached: group,
    });
    let interrupted;
    function stop(signal) {
      interrupted = signal;
      if (child.pid)
        try {
          process.kill(group ? -child.pid : child.pid, signal);
        } catch (error) {
          if (error.code !== "ESRCH") fail(error);
        }
    }
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop);
    child.on("close", (code, signal) => {
      for (const s of ["SIGINT", "SIGTERM"]) process.off(s, stop);
      if (!interrupted && code === 0) done();
      else
        fail(
          Error(
            "Consumer verification failed (" +
              (interrupted || signal || code) +
              ")",
          ),
        );
    });
    child.on("error", fail);
  });
}

export async function install(config, before, next, verify) {
  const { output, lockfile } = config;
  const guard = lockfile + ".pending";
  writeFileSync(guard, String(process.pid), { flag: "wx" });
  const pair = [
    [output, before.bytes, next.bytes],
    [lockfile, before.raw, next.raw],
  ];
  let changed = false,
    installed = false;
  try {
    for (const [file, old] of pair) {
      regular(file);
      if (!same(read(file), old))
        throw Error("Changed during preparation: " + file);
    }
    mkdirSync(dirname(output), { recursive: true });
    for (const entry of pair) {
      const [file, old, value] = entry;
      if (same(old, value)) continue;
      replace(file, value);
      changed = true;
    }
    installed = true;
    if (verify) await verifyConsumer(config);
    for (const [file, , value] of pair)
      if (!same(read(file), value)) throw Error("Verification changed " + file);
    return changed;
  } catch (error) {
    if (installed || changed)
      for (const [file, old] of pair.reverse())
        if (!same(read(file), old)) replace(file, old);
    throw error;
  } finally {
    rmSync(guard, { force: true });
  }
}
