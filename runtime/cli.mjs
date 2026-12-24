#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { parseCampaign } from "./vite.mjs";
import { studio, download, source } from "./delivery/studio.mjs";
import {
  configuration,
  snapshot,
  candidate,
  install,
} from "./delivery/files.mjs";
import { compare, describe } from "./delivery/diff.mjs";
import { validate, contract, review } from "./delivery/verify.mjs";

const help = `Usage: yarnomancy <command> [--config yarnomancy.json] [--json]
  status     Show installed and available milestones
  diff       Review writing, artwork, choices and gameplay changes
  sync       Install a validated frozen export and its lockfile
  verify     Check the installed files and run the local consumer command offline
  prepare    Check the story, compare routes, install, test and build

Set YARNOMANCY_URL to the MCP endpoint for remote commands.
Use --edition ID to select a frozen milestone instead of the latest.
Use sync --locked to restore the exact pinned bytes.
Use prepare --from WORKING_ID --freeze NAME to create a milestone.
Use diff OLD.yarn NEW.yarn to compare local files without a project.`;

function argumentsForCLI() {
  const {
    values,
    positionals: [command, ...files],
  } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: "string", default: "yarnomancy.json" },
      edition: { type: "string" },
      freeze: { type: "string" },
      from: { type: "string" },
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
      locked: { type: "boolean" },
    },
  });
  if (values.help || !command) return {};
  if (!["status", "diff", "sync", "prepare", "verify"].includes(command))
    throw Error(help);
  if (files.length && (command !== "diff" || files.length !== 2))
    throw Error(help);
  if (
    [values.edition, values.from, values.freeze].some(
      (v) => v !== undefined && !v.trim(),
    )
  )
    throw Error("Supply nonempty identifiers and milestone names");
  if (
    (values.from || values.freeze) &&
    !(command === "prepare" && values.from && values.freeze && !values.edition)
  )
    throw Error("Use prepare --from WORKING_ID --freeze NAME");
  if (values.locked && (command !== "sync" || values.edition))
    throw Error("Use sync --locked to restore the pinned edition");
  if (values.edition && (command === "verify" || files.length))
    throw Error("Local commands use the installed edition");
  return { ...values, command, files };
}

function report(result, json) {
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const { installed, selected, comparison, checks, lock, action, consumer } =
    result;
  if (installed)
    console.log(
      "Installed · " + (installed.edition ?? "none") + " · " + installed.state,
    );
  if (selected)
    console.log("Selected · " + selected.name + " (" + selected.id + ")");
  if (comparison) console.log(describe(comparison));
  for (const issue of result.issues ?? [])
    console.log("Incompatible · " + issue);
  if (checks) {
    console.log(
      "Story check · " +
        checks.played +
        " routes " +
        (checks.every ? "checked" : "sampled"),
    );
    for (const warning of checks.warnings) console.log("Review · " + warning);
    console.log(
      "Audience comparison · " +
        checks.routes.length +
        " routes, " +
        checks.passages +
        " passages matched",
    );
  }
  if (checks?.incidental)
    console.log(
      "Banter and discoveries · " +
        checks.incidental +
        " distinct placements matched",
    );
  if (consumer) console.log("Passed · " + consumer);
  if (lock) console.log("SHA-256 · " + lock.sha256);
  if (action) console.log(action);
}

function installedInfo(before) {
  const { lock, drift, bytes, sha256 } = before;
  if (!bytes)
    return {
      lock,
      edition: lock?.edition,
      state: lock ? "missing file" : "empty",
    };
  const { data } = parseCampaign(bytes);
  return {
    edition: data.edition,
    experience: data.experience,
    sha256,
    lock,
    state: drift ? "modified" : lock ? "pinned" : "untracked",
  };
}
async function deliver(options) {
  const { command, files } = options;
  if (files.length) {
    const [a, b] = files.map((file) => parseCampaign(readFileSync(file)));
    return { comparison: compare(a, b), issues: contract(a.data, b.data) };
  }
  const config = configuration(options.config);
  const before = snapshot(config);
  if (command === "verify") {
    if (!before.lock || before.drift)
      throw Error("Missing or changed campaign or lockfile");
    const local = candidate(
      config,
      { id: before.lock.edition, name: before.lock.milestone },
      before.bytes,
    );
    if (local.lock.library !== before.lock.library)
      throw Error(
        "Integration library version differs from yarnomancy.lock. Prepare again.",
      );
    validate(local.campaign);
    await install(config, before, before, true);
    return { action: "Verified", consumer: config.verify, lock: before.lock };
  }
  if (command === "prepare" && !config.verify)
    throw Error("Configure the consumer verify command before preparing");
  if (options.locked) {
    if (!before.lock) throw Error("Missing yarnomancy.lock");
    options.edition = before.lock.edition;
  }
  if (
    before.drift &&
    ["prepare", "sync"].includes(command) &&
    !(options.locked && !before.bytes)
  )
    throw Error(
      "Local campaign differs from yarnomancy.lock. Preserve local work before replacing it.",
    );
  const installed = installedInfo(before);
  if (
    installed.experience &&
    installed.experience !== config.experience &&
    !/^[0-9a-f]{32}$/.test(installed.experience) &&
    ["sync", "prepare"].includes(command)
  )
    throw Error("Installed campaign belongs to a different Experience");
  const call = studio(process.env.YARNOMANCY_URL ?? config.url);
  const selected = await source(call, config, options);
  if (options.freeze) console.error("Frozen · " + selected.id);
  if (command === "status")
    return {
      installed,
      selected,
      action:
        selected.id === installed.edition && installed.state === "pinned"
          ? "Current"
          : "Review with yarnomancy diff",
    };
  const next = candidate(
    config,
    selected,
    await download(call, selected.id, config.experience),
  );
  if (
    options.locked &&
    (before.lock.sha256 !== next.lock.sha256 ||
      before.lock.library !== next.lock.library ||
      before.lock.milestone !== next.lock.milestone)
  )
    throw Error("Pinned package or library version changed");
  validate(next.campaign);
  const previous = before.bytes ? parseCampaign(before.bytes) : null;
  const comparison = compare(previous, next.campaign);
  const issues = previous ? contract(previous.data, next.campaign.data) : [];
  const result = { installed, selected, comparison, issues };
  if (command === "diff") return result;
  if (issues.length) throw Error("Incompatible campaign\n" + issues.join("\n"));
  if (command === "prepare") {
    result.checks = await review(call, next.campaign, config.routes ?? []);
    result.consumer = config.verify;
  }
  const changed = await install(config, before, next, command === "prepare");
  return {
    ...result,
    lock: next.lock,
    changed,
    action:
      command === "prepare"
        ? "Ready for review"
        : changed
          ? "Synchronized"
          : "Already synchronized",
  };
}
try {
  const options = argumentsForCLI();
  if (options.command) report(await deliver(options), options.json);
  else console.log(help);
} catch (error) {
  const message = error.message;
  if (process.argv.includes("--json"))
    console.log(JSON.stringify({ error: message }));
  else console.error("yarnomancy · " + message);
  process.exitCode = 1;
}
