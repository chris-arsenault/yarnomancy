import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { compare, describe } from "./delivery/diff.mjs";
import { validate, contract } from "./delivery/verify.mjs";
import { download } from "./delivery/studio.mjs";

const cli = fileURLToPath(new URL("cli.mjs", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const page = {
  id: "greeting",
  kind: "Dialogue",
  layout: "Dialogue",
  game: { after: "" },
  guard: "",
  fields: {},
  audio: "",
  subject: "",
  parts: [
    { id: "hi", kind: "line", speaker: "jo", guard: "", text: "Morning." },
    { id: "door", kind: "option", text: "Open", guard: "", sets: "door=open" },
  ],
};
function campaign(edition = "first") {
  return structuredClone({
    data: {
      format: 1,
      edition,
      experience: "play",
      levels: [{ id: "one", parents: ["hall"] }],
      assets: [],
      cast: { jo: { name: "Jo", portrait: "" } },
      inputs: ["key=found"],
      consumes: ["access=yes"],
      outcomes: [{ guard: "door=open", sets: "access=yes" }],
      screens: [
        { id: "start", stage: "opening", level: "", guard: "", pages: [page] },
      ],
      journal: [],
      banter: [],
      discoveries: [],
    },
    media: [],
  });
}
function encode({ data }) {
  const bytes = Buffer.from(JSON.stringify(data));
  return (
    JSON.stringify({
      id: "campaign",
      mime: "application/json",
      data: bytes.toString("base64"),
      sha256: hash(bytes),
    }) + "\n"
  );
}

async function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), "delivery-"));
  const output = join(cwd, "game.yarn"),
    lock = join(cwd, "yarnomancy.lock");
  const config = {
    manuscript: "story",
    experience: "play",
    format: 1,
    output: "game.yarn",
    verify: "node check.mjs",
    routes: [["key=found"]],
  };
  const configure = (changes) =>
    writeFileSync(
      join(cwd, "yarnomancy.json"),
      JSON.stringify({ ...config, ...changes }),
    );
  configure({});
  writeFileSync(
    join(cwd, "check.mjs"),
    `import {existsSync} from "node:fs";
 if(process.env.YARNOMANCY_TOKEN||!existsSync("game.yarn")||!existsSync("yarnomancy.lock"))process.exit(1);`,
  );
  const calls = [];
  const state = { message: "Morning." };
  const editions = ["first", "second", "other", "working"].map((id, i) => ({
    id,
    head: 10 + i,
    product: "story",
    name: id,
    frozen: id !== "working",
  }));
  function respond(name, args) {
    const { edition, offset, route } = args;
    if (name === "studio") return { editions };
    if (name === "read_index")
      return {
        plans: edition === "other" ? [] : [{ kind: "Experience", id: "play" }],
      };
    if (name === "freeze_milestone")
      return { edition: "third", head: 14, manuscript: "story" };
    if (name === "export_campaign") {
      const story = campaign(edition);
      if (state.wrong) story.data.experience = "wrong";
      const body = encode(story);
      return offset
        ? { chunk: body.slice(offset) }
        : { chunk: body.slice(0, 80), next: { record: 0, offset: 80 } };
    }
    if (name === "check_story")
      return {
        routes: {
          played: 2,
          every: true,
          longest: { route: ["door=open", "access=yes"] },
        },
        choices: [{ title: "Greeting", problem: "Check this." }],
      };
    if (name === "read_experience")
      return {
        screens: [
          {
            screen: "start",
            sources: ["greeting"],
            passages: [
              { kind: "line", speaker: "Jo", text: state.message },
              {
                kind: "option",
                text: "Open",
                sets: "door=open",
                chosen: route.includes("door=open"),
              },
            ],
          },
        ],
        toc: [{ index: 0, screen: "start", sources: ["greeting"], title: "start" }],
        cursor: 0,
        total: 1,
      };
    throw Error("Unexpected tool " + name);
  }
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const { params } = JSON.parse(body);
    calls.push(params);
    const text = JSON.stringify(respond(params.name, params.arguments));
    res.end(JSON.stringify({ result: { content: [{ type: "text", text }] } }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    rmSync(cwd, { recursive: true, force: true });
  });
  const env = {
    ...process.env,
    YARNOMANCY_URL: "http://127.0.0.1:" + server.address().port,
    YARNOMANCY_TOKEN: "test",
  };
  async function run(...args) {
    try {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [cli, ...args, "--json"],
        { cwd, env },
      );
      return JSON.parse(stdout);
    } catch (error) {
      throw Error(error.stdout || error.stderr || error.message);
    }
  }
  return { cwd, output, lock, run, env, configure, state, calls };
}

test("latest matching milestone, explicit pin, repeatable restore and offline verification", async (t) => {
  const { output, lock, run, env, calls } = await project(t);
  assert.equal((await run("status")).selected.id, "second");
  await assert.rejects(
    run("sync", "--edition", "working"),
    /No frozen edition/,
  );
  assert(!existsSync(output));
  const result = await run("sync", "--edition", "first");
  assert.equal(result.lock.sha256, hash(readFileSync(output)));
  assert.equal(result.lock.edition, "first");
  assert.equal((await run("sync", "--locked")).changed, false);
  rmSync(output);
  await run("sync", "--locked");
  assert.equal(readFileSync(output, "utf8"), encode(campaign()));
  assert(!calls.some((c) => c.name === "freeze_milestone"));
  const diff = await run("diff");
  assert.equal(diff.comparison.to.edition, "second");
  assert.equal(JSON.parse(readFileSync(lock)).edition, "first");
  delete env.YARNOMANCY_URL;
  assert.equal((await run("verify")).action, "Verified");
  writeFileSync(output, encode(campaign("wrong")));
  await assert.rejects(run("verify"), /Missing or changed/);
  await assert.rejects(run("sync"), /differs/);
});

test("only an explicit freeze writes to the studio and samples replay without derived facts", async (t) => {
  const { run, calls } = await project(t);
  await assert.rejects(run("prepare", "--freeze", "Third"), /--from/);
  const result = await run("prepare", "--from", "working", "--freeze", "Third");
  assert.deepEqual(
    calls.filter((c) => c.name === "freeze_milestone").map((c) => c.arguments),
    [{ edition: "working", expected: 13, name: "Third" }],
  );
  assert.equal(result.lock.edition, "third");
  assert.deepEqual(result.checks.routes, [[], ["door=open"], ["key=found"]]);
  assert.equal(result.checks.passages, 6);
  assert.match(result.checks.warnings[0], /Check this/);
});

test("on failure the candidate never replaces a working pair or leaves a partial install", async (t) => {
  const { configure, output, lock, state, run } = await project(t);
  configure({ verify: "exit 9" });
  await assert.rejects(run("prepare"), /Consumer verification failed/);
  assert(!existsSync(output) && !existsSync(lock));
  await run("sync", "--edition", "first");
  const before = [output, lock].map((path) => readFileSync(path));
  await assert.rejects(run("prepare"), /Consumer verification failed/);
  configure({ verify: "echo changed >game.yarn" });
  await assert.rejects(run("verify"), /Verification changed/);
  state.message = "Unexpected";
  await assert.rejects(run("prepare"), /Audience mismatch/);
  state.wrong = true;
  await assert.rejects(run("sync"), /does not match/);
  assert.deepEqual(
    [output, lock].map((path) => readFileSync(path)),
    before,
  );
  assert(!existsSync(lock + ".pending"));
  configure({ output: "../escape.yarn" });
  await assert.rejects(run("sync"), /inside the consumer/);
});

test("rejects repeated download cursors and dropped data", async () => {
  await assert.rejects(
    download(async () => ({ chunk: "abc", next: { record: 0, offset: 0 } })),
    /cursor/,
  );
  await assert.rejects(
    download(async () => ({ chunk: "" })),
    /Empty/,
  );
});

test("semantic diff preserves repeated slots, changes of order and gameplay and excludes media bytes", () => {
  const old = campaign(),
    next = campaign("second");
  for (const { data } of [old, next])
    data.screens[0].pages.push(structuredClone(page));
  const p = next.data.screens[0].pages[1];
  p.parts[0].text = "Evening.";
  p.parts.reverse();
  next.data.banter.push({ ...page, id: "talk" });
  next.data.discoveries.push({ ...page, id: "map" });
  next.data.outcomes[0].guard = "key=found";
  next.media.push({
    id: "drawing",
    bytes: Buffer.from("private bytes"),
    mime: "image/png",
  });
  const diff = compare(old, next);
  assert.match(describe(diff), /greeting #2\/hi.*Morning.*Evening/);
  assert(diff.changes.some((c) => c.action === "reordered"));
  assert.deepEqual(
    diff.changes.map((c) => c.section),
    ["parts", "parts", "banter", "discoveries", "outcomes", "assets"],
  );
  assert(!JSON.stringify(diff).includes('"bytes"'));
});

test("readable IDs are metadata, real writing edits remain visible", () => {
  const before = campaign(),
    after = campaign("second");
  before.data.experience = "a".repeat(32);
  before.data.screens[0].id = "b".repeat(32);
  before.data.screens[0].pages[0].parts[0].id = "c".repeat(32);
  const diff = compare(before, after);
  assert.equal(diff.renames.length, 2);
  assert.deepEqual(diff.changes, []);
  after.data.screens[0].pages[0].parts[0].text = "Evening.";
  assert.equal(compare(before, after).changes.length, 1);
});

test("broken bindings fail before consumer verification", () => {
  const prev = campaign();
  validate(prev);
  const bad = campaign(),
    p = bad.data.screens[0].pages[0];
  p.parts[0].art = "missing";
  assert.throws(() => validate(bad), /Missing image/);
  delete p.parts[0].art;
  p.parts[0].speaker = "unknown";
  assert.throws(() => validate(bad), /Unknown speaker/);
  p.parts[0].speaker = "jo";
  p.guard = "unknown=x";
  assert.throws(() => validate(bad), /Unknown condition/);
  p.guard = "";
  bad.data.banter.push(p);
  assert.throws(() => validate(bad), /Incidental/);
  p.parts.pop();
  assert.deepEqual(contract(prev.data, bad.data), [
    "Removed decision door=open",
  ]);
});

test("sampled levels check banter, gated lore and discovery history against studio readings", async () => {
  const { review } = await import("./delivery/verify.mjs");
  const d = campaign();
  const exchange = { ...page, id: "talk", parts: [page.parts[0]] };
  d.data.banter = [exchange];
  d.data.discoveries = [
    { ...exchange, id: "detail", guard: "door=open", parent: "hall" },
  ];
  const call = async (name, args) => {
    if (name === "check_story") return { routes: { played: 1, every: true } };
    const line = { kind: "line", speaker: "Jo", text: "Morning." };
    const chosen = args.route.includes("door=open");
    if (name === "read_experience")
      return {
        screens: [
          {
            screen: "start",
            sources: ["greeting"],
            passages: [
              line,
              { kind: "option", text: "Open", sets: "door=open", chosen },
            ],
          },
        ],
        toc: [{ index: 0, screen: "start", sources: ["greeting"], title: "start" }],
        cursor: 0,
        total: 1,
      };
    assert.equal(name, "read_discoveries");
    const pool = [
      { placement: "talk", game: { banter: true }, passages: [line] },
    ];
    if (chosen)
      pool.push({ placement: "detail", parent: "hall", passages: [line] });
    return pool;
  };
  assert.equal((await review(call, d, [["door=open"]])).incidental, 2);
  d.data.discoveries[0].guard = "";
  await assert.rejects(review(call, d, []), /Different incidental pool/);
});
