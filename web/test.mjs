import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { lastLight } from "./fixtures/lastLight.mjs";
const child = spawn("target/debug/yarnomancy", [], {
  env: {
    PORT: "0",
    DATABASE_URL:
      "postgres://postgres@127.0.0.1:" +
      process.env.PG_TEST_PORT +
      "/" +
      (process.argv[2] || "postgres"),
    BIND_ADDR: process.env.TEST_BIND_ADDR || "127.0.0.1",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
let base, browser;
async function call(path, arg) {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(arg),
  });
  const v = await res.json();
  assert.equal(res.status, 200, JSON.stringify(v).slice(0, 300));
  return v;
}
async function rpc(method, params) {
  const v = await call("/mcp", { jsonrpc: "2.0", id: 1, method, params });
  assert(!v.error);
  return v.result;
}
// The studio names what an agent adds. Most stories here need IDs the test can
// refer to, so set those up as the workbench does, which names its own.
const given = (name, a) =>
  /^(write_card|write_reference|arrange_storyboard)$/.test(name) &&
  [a.page, ...(a.pages ?? []), ...(a.references ?? [])].some(
    (p) => p?.id && !p.version,
  );
async function tool(name, args = {}, error = false) {
  if (given(name, args)) return seed(name, args, error);
  return agent(name, args, error);
}
async function seed(name, args, error) {
  const res = await fetch(base + "/api/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const v = await res.json();
  assert.equal(!res.ok, error, name + " " + JSON.stringify(v).slice(0, 220));
  return error ? v.error : v;
}
async function agent(name, args = {}, error = false) {
  const v = await rpc("tools/call", { name, arguments: args });
  assert.equal(
    !!v.isError,
    error,
    name + " " + v.content[0].text?.slice(0, 220),
  );
  // Agents only ever see readable IDs. An export holds file hashes.
  if (
    name !== "read_art" &&
    name !== "export_campaign" &&
    name !== "export_manuscript"
  )
    assert.doesNotMatch(v.content[0].text, /[0-9a-f]{32}/, name);
  return error ? v.content[0].text : JSON.parse(v.content[0].text);
}
// Names come from titles and first words, and stay when those change.
// A manuscript says what its folders are made of, and a stage names what fills it.
async function folders() {
  const { world } = await agent("create_world", { title: "Fold Bay" });
  const { manuscript, edition, head } = await agent("start_manuscript", {
    title: "Folded",
    world,
  });
  let expected = head;
  const call = async (name, a, error = false) => {
    const v = await agent(name, { manuscript, expected, ...a }, error);
    if (!error && !a.preview) expected = v.head;
    return v;
  };
  const refuse = async (name, a, reason) =>
    assert.match(await call(name, a, true), reason);
  const stage = (id, kinds, many) => ({
    id,
    display: id[0].toUpperCase() + id.slice(1),
    kinds,
    many,
  });
  const level = {
    name: "Level",
    fields: ["Location"],
    stages: [
      stage("opening", ["Comic", "Interlude"]),
      stage("mission", ["Mission"]),
      stage("debrief", ["Choice"]),
      stage("journal", ["Dossier", "Lore"], true),
    ],
  };
  const define = "define_folder_type";
  await refuse(define, { ...level, name: "Scene" }, /already a page kind/);
  await refuse(define, { ...level, stages: [] }, /at least one stage/);
  await refuse(
    define,
    { ...level, stages: [stage("a", ["Nothing"])] },
    /unknown kind Nothing/,
  );
  await call(define, level);
  await call(define, {
    name: "Act",
    stages: [stage("levels", ["Level"], true)],
  });

  const scopes = ["product=" + manuscript];
  const mission = (body) => [
    { kind: "objective", id: "o", body, game: { key: "row" } },
  ];
  // Everything new at once, out of order. The stages put it in order.
  const made = await call("arrange_storyboard", {
    references: [{ id: "k", kind: "Character", title: "Kero Vale", scopes }],
    pages: [
      { id: "act", kind: "Act", title: "Act one" },
      {
        id: "l1",
        kind: "Level",
        title: "Receiving Light",
        fields: { Location: "Market docks" },
      },
      {
        id: "j",
        kind: "Dossier",
        subject: "k",
        parts: [{ kind: "paragraph", body: "A pilot." }],
      },
      { id: "m", parts: mission("Shore up the dock") },
    ],
    order: [
      { id: "act", page: "act" },
      { id: "l1", page: "l1", parent: "act", stage: "levels" },
      { id: "j", page: "j", parent: "l1", stage: "journal" },
      { id: "m", page: "m", parent: "l1", stage: "mission" },
    ],
  });
  const folder = "receiving-light";
  assert.deepEqual(made.named, {
    k: "kero-vale",
    act: "act-one",
    l1: folder,
    m: folder + ".mission",
    j: folder + ".journal.kero-vale",
  });
  const board = () => agent("read_index", { manuscript });
  let b = await board();
  assert.deepEqual(
    b.order.map((o) => [o.id, o.stage || ""]),
    [
      ["act-one", ""],
      [folder, "levels"],
      [folder + ".mission", "mission"],
      [folder + ".journal.kero-vale", "journal"],
    ],
  );
  const title = (id) => {
    const p = b.pages.find((x) => x.id === id);
    return p.display || p.title;
  };
  assert.equal(title(folder), "Receiving Light");
  assert.equal(title(folder + ".mission"), "Receiving Light: Mission");
  assert.equal(
    title(folder + ".journal.kero-vale"),
    "Receiving Light: Journal: Kero Vale",
  );
  assert.deepEqual(b.gaps, { [folder]: ["opening", "debrief"] });
  assert.equal(b.types.length, 2);

  // Writing into a gap needs only the folder, the stage and the words.
  const slot = (stage, page) => ({ parent: folder, stage, page });
  const ask = [{ kind: "option", body: "Stay", cue: "stay=yes" }];
  const debrief = await call("write_card", slot("debrief", { parts: ask }));
  assert.equal(debrief.pages[0].id, folder + ".debrief");
  assert.equal(debrief.pages[0].kind, "Choice");
  b = await board();
  assert.deepEqual(
    b.order.slice(2).map((o) => o.stage),
    ["mission", "debrief", "journal"],
  );
  assert.equal(title(folder + ".debrief"), "Receiving Light: Debrief");
  await refuse(
    "write_card",
    slot("debrief", { parts: ask }),
    /Debrief already has a card/,
  );
  await refuse(
    "write_card",
    slot("opening", { kind: "Comic", title: "One ring" }),
    /known as Receiving Light: Opening/,
  );
  await refuse(
    "write_card",
    slot("opening", { kind: "Tutorial" }),
    /takes Comic or/,
  );
  await refuse(
    "write_card",
    slot("play", { kind: "Scene" }),
    /has: opening, mission/,
  );
  await refuse(
    "write_card",
    { parent: folder, page: { kind: "Scene", title: "Loose" } },
    /Choose a stage/,
  );
  await refuse(
    "write_card",
    slot("journal", { kind: "Lore" }),
    /title this one/,
  );
  await refuse(
    "write_card",
    slot("journal", { kind: "Dossier", subject: "kero-vale" }),
    /Kero Vale already has a card/,
  );
  // The displayed name comes back as no title, and a card keeps its stage when edited.
  const card = b.pages.find((p) => p.id === folder + ".debrief");
  await call("write_card", {
    page: {
      id: card.id,
      version: card.version,
      kind: card.kind,
      title: card.display,
      parts: ask,
    },
  });

  // A change to the type reaches every folder, and cannot strand a card.
  const [opening, play, choice, journal] = level.stages;
  const again = (stages) => ({ ...level, stages });
  await refuse(define, again([opening, play, journal]), /Choose a stage/);
  await refuse(
    define,
    again([opening, { ...play, kinds: ["Scene"] }, choice, journal]),
    /takes Scene, not Mission/,
  );
  await refuse(
    define,
    { name: "Level", remove: true },
    /1 folders are a Level/,
  );
  const after = { ...choice, display: "Aftermath" };
  await call(define, again([opening, after, play, journal]));
  b = await board();
  assert.equal(title(folder + ".debrief"), "Receiving Light: Aftermath");
  assert.deepEqual(
    b.order.slice(2).map((o) => o.stage),
    ["debrief", "mission", "journal"],
  );

  // A copy keeps its own types. The folder is the level a game knows.
  const slotOf = (destination) => ({ kind: "slot", destination });
  const plan = await call("write_card", {
    page: {
      kind: "Experience",
      title: "Play",
      parts: [
        {
          kind: "screen",
          body: "Dock",
          game: { stage: "gameplay", level: folder },
        },
        slotOf(folder + ".mission"),
      ],
    },
  });
  const frozen = await call("freeze_milestone", { name: "Proof" });
  expected = plan.head;
  await call(define, level);
  const pinned = await agent("read_index", { edition: frozen.edition });
  assert.equal(pinned.types[0].stages[1].display, "Aftermath");
  assert.equal((await board()).types[0].stages[2].display, "Debrief");
  const { chunk } = await seed(
    "export_campaign",
    {
      edition: frozen.edition,
      experience: plan.pages[0].id,
      record: 0,
      offset: 0,
    },
    false,
  );
  const story = JSON.parse(Buffer.from(JSON.parse(chunk).data, "base64"));
  const { parents, ...exported } = story.levels[0];
  assert.deepEqual(exported, {
    id: folder,
    title: "Receiving Light",
    location: "Market docks",
  });
  assert(parents.includes(folder));
  assert.equal(story.journal[0].game.after, folder);

  // An old folder takes a type when someone says where each card goes.
  const parts = [{ kind: "option", body: "Go", cue: "go=yes" }];
  const old = await call("arrange_storyboard", {
    pages: [
      { id: "s", kind: "Sequence", title: "Runaway" },
      { id: "c", kind: "Choice", title: "After Runaway", parts },
    ],
    order: [
      ...(await board()).order,
      { id: "s", page: "s" },
      { id: "c", page: "c", parent: "s" },
    ],
  });
  const [s, c] = old.pages;
  const order = (await board()).order;
  const typed = order.map((o) =>
    o.id === c.id ? { ...o, stage: "debrief" } : o,
  );
  const as = (title) => [
    { id: s.id, version: s.version, kind: "Level", title: "Runaway" },
    { id: c.id, version: c.version, kind: "Choice", title, parts },
  ];
  await refuse(
    "arrange_storyboard",
    { order: typed, pages: as("Something new") },
    /known as Runaway: Debrief/,
  );
  // Only the folder and the order are sent. The card keeps its writing, and its title
  // moves to its notes.
  const stale = expected;
  const [folderOnly] = as("");
  const sorted = { order: typed, pages: [folderOnly] };
  const plain = order;
  const saved = await call("arrange_storyboard", sorted);
  assert.deepEqual(saved.pages.map((p) => p.id).sort(), [
    "after-runaway",
    "runaway",
  ]);
  const stored = async (id) =>
    (await seed("read_pages", { edition, ids: [id] }, false)).pages[0];
  let kept = await stored("after-runaway");
  assert.equal(kept.title, "");
  assert.equal(kept.notes, "Earlier title: After Runaway");
  assert.equal(kept.parts[0].body, "Go");
  assert.match(
    await agent(
      "arrange_storyboard",
      { manuscript, expected: stale, order: plain },
      true,
    ),
    /changed/,
  );
  // Leaving for another place, it takes the name of its stage along.
  const out = typed
    .filter((o) => o.id !== c.id)
    .concat({ id: c.id, page: c.id });
  await call("arrange_storyboard", { order: out });
  kept = await stored("after-runaway");
  assert.equal(kept.title, "Runaway: Debrief");
  assert.equal(kept.parts[0].body, "Go");
  await call("arrange_storyboard", { order: typed });
  assert.equal((await stored("after-runaway")).title, "");
  b = await board();
  assert.equal(title("after-runaway"), "Runaway: Debrief");
  assert.deepEqual(b.gaps.runaway, ["opening", "mission", "journal"]);
  await agent("check_story", { manuscript });
  await agent("prepare_scene", { manuscript, placement: "after-runaway" });
  assert.equal(edition, manuscript + "-draft");
  console.log("Folder types, stages, gaps and levels passed");
}
// What an agent can and cannot do when it names things.
async function naming() {
  const { world } = await agent("create_world", { title: "Name Bay" });
  const { manuscript, edition, head } = await agent("start_manuscript", {
    title: "Named",
    world,
  });
  let expected = head;
  const save = async (a, error = false) => {
    const v = await agent(
      a.page ? "write_card" : "arrange_storyboard",
      { manuscript, expected, ...a },
      error,
    );
    if (!error && !a.preview) expected = v.head;
    return v;
  };
  const line = (id, speaker) => ({ id, kind: "line", speaker, body: "Row." });
  // IDs in a request only hold it together.
  const all = {
    references: [
      {
        id: "c1",
        kind: "Character",
        title: "Ada",
        scopes: ["product=" + manuscript],
        links: [{ verb: "knows", target: "c2" }],
      },
      {
        id: "c2",
        kind: "Character",
        title: "Bo",
        scopes: ["product=" + manuscript],
      },
    ],
    pages: [
      { id: "bw1", kind: "Sequence", title: "A room on land" },
      {
        id: "bw2",
        kind: "Tutorial",
        parts: [{ kind: "instruction", body: "Tap." }],
      },
      {
        id: "bw3",
        kind: "Dialogue",
        title: "An empty boat",
        parts: [line("l1", "c1")],
      },
      { id: "e1", kind: "Event", title: "The boat drifts" },
      {
        id: "t1",
        kind: "Thread",
        title: "Who rowed",
        parts: [
          {
            kind: "beat",
            body: "Ada rows",
            destination: "at3",
            passages: ["l1"],
            event: "e1",
            role: "raises",
            question: "Who?",
            learner: "c2",
          },
        ],
      },
    ],
    order: [
      { id: "at1", page: "bw1" },
      { id: "at2", page: "bw2", parent: "at1" },
      { id: "at3", page: "bw3", parent: "at1" },
      { id: "at4", page: "bw3" },
    ],
  };
  await save({ ...all, preview: true });
  const made = await save(all);
  assert.deepEqual(made.named, {
    c1: "ada",
    c2: "bo",
    bw1: "a-room-on-land",
    bw2: "a-room-on-land-tutorial",
    bw3: "an-empty-boat",
    e1: "the-boat-drifts",
    t1: "who-rowed",
    at1: "a-room-on-land",
    at2: "a-room-on-land-tutorial",
    at3: "an-empty-boat",
    at4: "an-empty-boat-2",
  });
  const board = await agent("read_index", { manuscript });
  assert.deepEqual(
    board.order.map((o) => [o.id, o.page, o.parent || ""]),
    [
      ["a-room-on-land", "a-room-on-land", ""],
      ["a-room-on-land-tutorial", "a-room-on-land-tutorial", "a-room-on-land"],
      ["an-empty-boat", "an-empty-boat", "a-room-on-land"],
      ["an-empty-boat-2", "an-empty-boat", ""],
    ],
  );
  const known = board.pages.find((p) => p.kind === "Tutorial");
  assert.equal(known.display, "A room on land: Tutorial");
  const [thread] = await agent("read_plans", { manuscript, id: "who-rowed" });
  const { step } = thread.steps[0];
  assert.deepEqual(
    [step.destination, step.passages, step.event, step.learner],
    ["an-empty-boat", ["row"], "the-boat-drifts", "bo"],
  );
  // One moment can belong to several threads, and say what led to it.
  const plan = (title, parts, more) => ({
    id: title,
    kind: "Thread",
    title,
    parts: parts.map((x) => ({ kind: "beat", ...x })),
    ...more,
  });
  const tied = await save({
    pages: [
      plan("Oars", [
        { id: "x", body: "The oars are gone", threads: ["Debts"] },
        { id: "y", body: "Ada swims" },
      ]),
      plan("Debts", [{ id: "z", body: "Bo pays", because: ["y"] }]),
    ],
  });
  assert.equal(tied.warnings.length, 1);
  assert.match(tied.warnings[0], /led to: ada-swims in Oars\./);
  const lane = async () =>
    (await agent("read_plans", { manuscript, id: "debts" }))[0].steps;
  const [own, shared] = await lane();
  assert.deepEqual(own.because, [
    { beat: "ada-swims", plan: "oars", text: "Ada swims" },
  ]);
  assert.deepEqual(
    [shared.step.id, shared.shared_from],
    ["the-oars-are-gone", "oars"],
  );
  const stored = async (id) =>
    (await agent("read_pages", { edition, ids: [id] })).pages[0];
  const debts = await stored("debts");
  assert.match(
    await save(
      { pages: [{ ...debts, parts: [...debts.parts, shared.step] }] },
      true,
    ),
    /is shared from oars/,
  );
  const oars = await stored("oars");
  oars.parts[1].because = ["bo-pays"];
  assert.match(await save({ pages: [oars] }, true), /in a circle/);
  oars.parts[1].because = ["no-such-beat"];
  assert.match(await save({ pages: [oars] }, true), /because of no-such-beat/);
  // Removing the thread that holds a shared beat leaves it in the other.
  const gone = await save({ remove_plans: ["oars"] });
  assert.match(gone.warnings.join(), /in Debts lost a cause/);
  assert.deepEqual(
    (await lane()).map((x) => [x.step.id, x.shared_from]),
    [
      ["bo-pays", undefined],
      ["the-oars-are-gone", undefined],
    ],
  );
  await save({ remove_plans: ["debts"] });
  const ada = await agent("read_character", { manuscript, id: "ada" });
  assert.equal(ada.entry.links[0].target, "bo");
  assert.equal(ada.appearances[0].dialogue[0].part.speaker, "ada");

  const parent = "a-room-on-land";
  const refuse = async (page, reason, more = { parent }) =>
    assert.match(await save({ page, ...more }, true), reason);
  await refuse(
    { kind: "Scene", title: "A room on land" },
    /repeats the section/,
  );
  await refuse(
    { kind: "Scene", title: "A room on land • Play" },
    /repeats the section/,
  );
  await refuse({ kind: "Scene", title: "an empty boat" }, /already titled/);
  await refuse({ kind: "Tutorial" }, /already has an untitled Tutorial/);
  await refuse({ kind: "Scene" }, /Give this Scene a title/, {});
  await refuse({ kind: "Sequence" }, /Give this Sequence a title/);
  // A name that only begins like the section is a name.
  await save({ page: { kind: "Scene", title: "A room on landing" }, parent });
  // The displayed name can come back in an edit, and is still not a title.
  const kept = await save({
    page: {
      id: known.id,
      version: known.version,
      kind: known.kind,
      title: known.display,
      synopsis: "How to row",
      parts: [],
    },
  });
  assert.equal(kept.pages[0].id, known.id);
  const read = async (id) =>
    (await seed("read_pages", { edition, ids: [id] }, false)).pages[0];
  assert.equal((await read(known.id)).title, "");
  // Out of its section, an untitled card has nothing to be known by.
  const { order } = await agent("read_index", { manuscript });
  const out = order.map((o) => (o.id === known.id ? { ...o, parent: "" } : o));
  out.push(out.splice(1, 1)[0]);
  assert.match(await save({ order: out }, true), /Give this Tutorial a title/);
  // A loop of new sections is refused, not followed.
  const loop = [
    { id: "x", page: "p", parent: "y" },
    { id: "y", page: "q", parent: "x" },
  ];
  await save(
    {
      pages: [
        { id: "p", kind: "Scene" },
        { id: "q", kind: "Scene" },
      ],
      order: [...order, ...loop],
    },
    true,
  );
  // Titles that already repeat do not block other edits to those cards.
  const twin = { kind: "Scene", title: "At the board" };
  for (const id of ["how0", "how1"])
    expected = (
      await seed(
        "write_card",
        {
          edition,
          expected,
          parent,
          page: { ...twin, id },
        },
        false,
      )
    ).head;
  const { version } = await read("how1");
  await save({ page: { ...twin, id: "how1", version, synopsis: "Kept" } });
  console.log("Names, labels and untitled cards passed");
}
async function slugs() {
  const { world } = await tool("create_world", { title: "Slug Bay" });
  assert.equal(world, "slug-bay");
  const start = () => tool("start_manuscript", { title: "Zoë’s Tide", world });
  const { manuscript, edition, head } = await start();
  assert.deepEqual([manuscript, edition], ["zoes-tide", "zoes-tide-draft"]);
  assert.equal((await start()).edition, "zoes-tide-2-draft");
  const lee = await tool("write_reference", {
    page: {
      title: "Lee",
      kind: "Character",
      scopes: ["product=" + manuscript],
    },
  });
  assert.equal(lee.id, "lee");
  let expected = head;
  const write = async (page, more = {}) => {
    const v = await tool("write_card", {
      manuscript,
      expected,
      page,
      ...more,
    });
    expected = v.head;
    return v;
  };
  const ids = (v) => v.pages[0].passages.map((x) => x.id);
  const card = { title: "The Low Gate", kind: "Dialogue" };
  const first = await write(card, {
    script: "@Lee: Is it open?\n\n@Lee: Yes.\n\n@Lee: Yes.",
  });
  assert.equal(first.pages[0].id, "the-low-gate");
  assert.equal(first.placements[0].id, "the-low-gate");
  assert.deepEqual(ids(first), ["is-it-open", "yes", "yes-2"]);
  const { id, version } = first.pages[0];
  // A rewrite keeps the ID of a line that stays, and links to it.
  const thread = { id: "gate", title: "The gate", kind: "Thread" };
  await write({
    ...thread,
    parts: [{ kind: "beat", destination: id, passages: ["is-it-open"] }],
  });
  const again = await write(
    { ...card, id, version, title: "The High Gate" },
    { script: "# Dawn\n\n@Lee: Is it open?" },
  );
  assert.equal(again.pages[0].id, id);
  assert.deepEqual(ids(again), ["dawn", "is-it-open"]);
  assert(!again.warnings);
  // Passages are told apart across the manuscript, and cards from characters.
  const next = await write(card, { script: "@Lee: Is it open?" });
  assert.equal(next.pages[0].id, "the-low-gate-2");
  assert.deepEqual(ids(next), ["is-it-open-2"]);
  const about = { title: "Lee", kind: "Dossier", subject: "lee" };
  assert.equal((await write(about)).pages[0].id, "lee-dossier");
  assert.match(
    await tool(
      "write_card",
      {
        manuscript,
        expected,
        page: { ...card, id: "9d89644bda3b465f927038bdc6838722" },
      },
      true,
    ),
    /short readable IDs/,
  );
  const said = await tool("comment_on_story", {
    manuscript,
    expected,
    body: "Who is it?",
    placement: id,
    page_id: id,
    part_id: "is-it-open",
  });
  assert.match(said.finding, /^comment-\d+$/);
  const { reading } = await tool("start_reading", { manuscript });
  assert.match(reading, /^reading-\d+$/);
  // A title can give away a twist, so a blind reader is not shown its slug.
  assert.doesNotMatch(
    JSON.stringify(await tool("continue_reading", { reading })),
    /low-gate/,
  );
  const frozen = await tool("freeze_milestone", {
    manuscript,
    expected,
    name: "First proof",
  });
  assert.equal(frozen.edition, "zoes-tide-first-proof");
  await tool("update_manuscript", { manuscript, title: "Renamed" });
  assert.equal(
    (await tool("read_index", { manuscript })).edition.id,
    "zoes-tide-draft",
  );
}
async function editorial() {
  assert((await rpc("initialize", {})).capabilities.tools);
  const { tools } = await rpc("tools/list", {});
  assert.equal(
    tools.find((t) => t.name === "arrange_storyboard").inputSchema.properties
      .order.items.properties.page.type,
    "string",
  );
  let {
    edition,
    manuscript: product,
    head: expected,
  } = await tool("start_manuscript", {
    title: "Harbor",
    world: (await tool("create_world", { title: "Harbor" })).world,
  });
  const reach = await tool("write_reference", {
    page: { title: "Reach", kind: "Place", scopes: ["product=" + product] },
  });
  await tool("write_reference", { page: { ...reach, scopes: ["*"] } });
  const context = () => ({ edition, expected });
  const character = await tool("write_reference", {
    page: {
      title: "Sara",
      kind: "Character",
      scopes: ["product=" + product],
      notes: "secret identity",
    },
  });
  await tool("write_reference", {
    page: {
      title: "Secret region",
      kind: "Place",
      scopes: [
        "world=" + (await tool("create_world", { title: "Horror" })).world,
      ],
    },
  });
  assert.deepEqual(
    (await tool("read_library", { edition })).map((x) => x.title).sort(),
    ["Reach", "Sara"],
  );
  const first = await tool("write_card", {
    ...context(),
    page: { title: "Secret title", kind: "Dialogue", notes: "secret ending" },
    script: "# The Pier\n\n@Sara (surprised): That's my bell.",
  });
  expected = first.head;
  const whole = async (id) =>
    (await tool("read_pages", { edition, ids: [id] })).pages[0];
  // A save names the passages without repeating them.
  assert.deepEqual(
    first.pages[0].passages.map((x) => [x.id, x.kind, x.speaker]),
    [
      ["the-pier", "heading", undefined],
      ["thats-my-bell", "line", character.id],
    ],
  );
  assert.match(
    await tool("write_card", { ...context(), page: first.pages[0] }, true),
    /passages/,
  );
  const page = await whole(first.pages[0].id),
    part = page.parts[1],
    placement = first.placements[0].id;
  assert.equal(first.order, undefined, "a save lists only what it placed");
  const orderNow = async () => (await tool("read_index", { edition })).order;
  assert.equal(part.speaker, character.id);
  const initial = await tool("freeze_milestone", {
    ...context(),
    name: "Opening",
  });
  const change = await tool("write_card", {
    ...context(),
    page: {
      title: "Resolution",
      kind: "Prose",
      parts: [{ kind: "paragraph", body: "future spoiler" }],
    },
  });
  expected = change.head;
  const old = await tool("read_index", { edition: initial.edition });
  assert.equal(old.pages.length, 1);
  const finding = await tool("comment_on_story", {
    ...context(),
    placement,
    page_id: page.id,
    part_id: part.id,
    body: "secret notes",
    quote: part.body,
  });
  const newLine = {
    ...context(),
    page_id: page.id,
    part: { ...part, body: "I heard a bell." },
  };
  await tool("revise_passage", { ...newLine, preview: true });
  const result = await tool("revise_passage", newLine);
  expected = result.head;
  const revised = await whole(page.id);
  assert.match(await tool("revise_passage", newLine, true), /changed/);
  const findings = await tool("read_review_findings", { edition });
  assert.equal(findings[0].part, part.id);
  const reply = {
    edition,
    finding: finding.finding,
    last: finding.last,
    status: "ready",

    body: "Revised",
  };
  await tool("reply_to_finding", reply);
  assert.match(await tool("reply_to_finding", reply, true), /changed/);
  const scene = await tool("prepare_scene", { edition, placement });
  assert.equal(scene.findings[0].replies[1].body, "Revised");
  // Work on different cards never conflicts. The same card or order still does.
  const opened = expected;
  const early = await orderNow();
  await tool("write_card", {
    ...context(),
    page: { title: "Elsewhere", kind: "Prose", parts: [] },
  });
  const beside = await tool("revise_passage", {
    ...newLine,
    expected: opened,
    part: { ...part, body: "I heard a bell twice." },
  });
  assert.match(
    await tool("revise_passage", { ...newLine, expected: opened }, true),
    /changed/,
  );
  const reversed = [...early].reverse();
  assert.match(
    await tool(
      "arrange_storyboard",
      { edition, expected: opened, order: reversed },
      true,
    ),
    /order changed/,
  );
  // A stale order can never replace an order edited by someone else.
  assert.match(
    await tool(
      "arrange_storyboard",
      { edition, expected: opened, order: early },
      true,
    ),
    /order changed/,
  );
  assert.equal((await orderNow()).length, 3);
  const restored = await tool("arrange_storyboard", {
    edition,
    expected: beside.head,
    pages: [{ ...(await whole(page.id)), parts: revised.parts }],
    order: (await orderNow()).slice(0, 2),
  });
  expected = restored.head;
  const milestone = await tool("freeze_milestone", {
    ...context(),
    name: "First reading",
  });
  await tool("write_reference", {
    page: { ...character, title: "Captain Sara" },
  });
  const frozen = await tool("read_index", { edition: milestone.edition });
  assert.equal(frozen.library.find((x) => x.id === character.id).title, "Sara");
  assert.equal(
    frozen.library.find((x) => x.id === character.id).parts,
    undefined,
  );
  const frozenChar = await tool("read_pages", {
    edition: milestone.edition,
    ids: [character.id],
  });
  assert.equal(frozenChar.library[0].title, "Sara");
  assert.match(
    await tool(
      "revise_passage",
      { ...newLine, edition: milestone.edition, expected: milestone.head },
      true,
    ),
    /milestone/,
  );
  const branch = await tool("branch_edition", {
    ...context(),
    name: "Alternative",
    edition: initial.edition,
    expected: initial.head,
  });
  assert.equal(
    (await tool("read_index", { edition: branch.edition })).pages.length,
    1,
  );
  const firstReader = await tool("read_experience", { edition, placement });
  assert.equal(firstReader.screens[0].passages[1].speaker, "Captain Sara");
  assert.doesNotMatch(
    JSON.stringify(firstReader.screens.map((x) => x.passages)),
    /secret|spoiler/i,
  );
  // read_edition is removed: index + read_pages replace full-content dumps.
  assert(!tools.some((t) => t.name === "read_edition"));
  assert(!tools.some((t) => t.name === "read_storyboard"));
  assert.match(
    await tool("read_edition", { edition }, true),
    /Unknown MCP tool/,
  );
  const idx = await tool("read_index", { edition });
  assert.equal(
    idx.library.find((x) => x.id === character.id).title,
    "Captain Sara",
  );
  assert.equal(idx.pages[0].parts, undefined);
  assert.equal(idx.library[0].parts, undefined);
  const fetched = await tool("read_pages", {
    edition,
    ids: [page.id, character.id],
  });
  assert.equal(fetched.pages[0].notes, "secret ending");
  assert.equal(fetched.library[0].notes, "secret identity");
  assert(!tools.some((t) => t.name === "ask_editor"));
  assert.match(await tool("ask_editor", { edition }, true), /Unknown MCP tool/);
  const malformed = [{ ...first.placements[0], parent: placement }];
  assert.match(
    await tool("arrange_storyboard", { ...context(), order: malformed }, true),
    /parent/,
  );
  assert.equal((await tool("read_index", { edition })).order.length, 2);
  const person = { edition, id: character.id };
  const original = await tool("read_character", {
    ...person,
    edition: milestone.edition,
  });
  assert.equal(original.entry.title, "Sara");
  const current = await tool("read_character", person);
  assert.equal(current.appearances[0].dialogue[0].part.body, "I heard a bell.");
  const town = await tool("write_reference", {
    page: {
      kind: "Place",
      title: "Harbor",
      scopes: ["product=" + product],
      profile: { era: "After the flood" },
    },
  });
  const updated = await tool("write_reference", {
    page: {
      ...current.entry,
      profile: { role: "Pilot", voice: "secret style" },
      links: [{ verb: "lives in", target: town.id, detail: "South bank" }],
    },
  });
  assert.equal(
    (await tool("read_world_entry", { edition, id: town.id })).connections[0]
      .detail,
    "South bank",
  );
  assert.equal(
    (await tool("read_character", person)).entry.profile.voice,
    "secret style",
  );
  assert.equal(
    (
      await tool("read_character", {
        edition: milestone.edition,
        id: updated.id,
      })
    ).entry.title,
    "Sara",
  );
  assert.match(
    await tool(
      "comment_on_story",
      {
        ...context(),
        page_id: updated.id,
        reference_version: character.version,
        body: "Old",
      },
      true,
    ),
    /changed/,
  );
  const entry = {
    kind: "Dossier",
    title: "Reader notes",
    subject: town.id,
    parts: [
      { kind: "paragraph", body: "Pilot" },
      { kind: "paragraph", body: "Smuggler", guard: "dock=yes" },
      { kind: "note", body: "secret notes" },
    ],
  };
  assert.match(
    await tool("write_card", { ...context(), page: entry }, true),
    /character/,
  );
  const journal = await tool("write_card", {
    ...context(),
    page: { ...entry, subject: updated.id },
  });
  assert.deepEqual(await tool("read_journal", { edition, placement }), []);
  const last = { edition, placement: journal.placements[0].id };
  assert.doesNotMatch(
    JSON.stringify(await tool("read_journal", last)),
    /secret|Smuggler/,
  );
  const unlocked = await tool("read_journal", { ...last, route: ["dock=yes"] });
  assert.deepEqual(
    unlocked[0].passages.map((p) => p.text),
    ["Pilot", "Smuggler"],
  );
  const lore = await tool("write_card", {
    edition,
    expected: journal.head,
    page: {
      kind: "Lore",
      title: "Lore",
      subject: town.id,
      parts: [{ kind: "paragraph", body: "South bank" }],
    },
  });
  assert.equal(
    (
      await tool("read_journal", { edition, placement: lore.placements[0].id })
    )[1].name,
    "Harbor",
  );
  console.log(
    "MCP, PostgreSQL working pages, scopes, concurrency, branching, snapshots, findings and review contexts passed",
  );
}
async function ui() {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  let p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  const $ = (s) => p.locator(s);
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const tab = (name) =>
    $("header nav button").filter({ hasText: name }).click();
  const outline = (name) => $(".rail button").filter({ hasText: name }).click();
  const choose = (name) =>
    $(".pop button").filter({ hasText: name }).first().click();
  const field = (name) => p.getByRole("textbox", { name, exact: true });
  const saved = () =>
    p.waitForFunction(
      () => document.querySelector("footer .state")?.textContent === "Saved",
    );
  const scene = (name) => $(`section[aria-label="${name}"]`);
  const fits = async (what) => {
    const wide = await p.evaluate(() => {
      const main = document.querySelector("main");
      return [document.documentElement, main]
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => x.tagName + " " + x.scrollWidth + ">" + x.clientWidth);
    });
    assert.deepEqual(wide, [], what + " scrolls sideways");
  };
  const story = async () => {
    const { editions } = await tool("studio");
    const id = editions.find(
      (e) => e.title === "The Last Light" && !e.frozen,
    ).id;
    const idx = await call("/api/read_index", { edition: id });
    const allIds = [...idx.pages, ...idx.plans].map((x) => x.id);
    const full = allIds.length
      ? (await call("/api/read_pages", { edition: id, ids: allIds })).pages
      : [];
    return {
      types: idx.types,
      order: idx.order,
      pages: full,
      library: idx.library,
      id: idx.edition.id,
      head: idx.edition.head,
    };
  };
  const card = async (title) =>
    (await story()).pages.find((x) => x.title === title);
  try {
    await p.goto(base);
    // Deleting the only world leaves a way back.
    assert.match(
      await $("footer .credits").innerText(),
      new RegExp("© " + new Date().getFullYear() + " Ahara"),
    );
    await p.screenshot({ path: "target/first.png" });
    await field("World").fill("Solo");
    await p.keyboard.press("Enter");
    await $(".ov h1").filter({ hasText: "Solo" }).waitFor();
    await tab("Lore");
    await $(".blank .go").click();
    await choose("Place");
    await $(".pop input").fill("Pier");
    await p.keyboard.press("Enter");
    await saved();
    // The catalog can arrive before the selected world's index. Until both
    // arrive, a fresh tab must not offer to create a first world.
    const opening = await browser.newPage();
    opening.setDefaultTimeout(6000);
    let releaseIndex;
    const heldIndex = new Promise((resolve) => {
      releaseIndex = resolve;
    });
    await opening.route("**/api/read_index", async (route) => {
      await heldIndex;
      await route.continue();
    });
    const indexRequest = opening.waitForRequest("**/api/read_index");
    await opening.goto(base);
    await indexRequest;
    await opening
      .getByRole("status")
      .filter({ hasText: "Opening your studio…" })
      .waitFor();
    assert.equal(
      await opening.getByRole("textbox", { name: "World" }).count(),
      0,
    );
    releaseIndex();
    await opening.locator(".ov h1").filter({ hasText: "Solo" }).waitFor();
    await opening.unroute("**/api/read_index");
    await opening.route("**/api/read_index", (route) => route.abort());
    await opening.reload();
    await opening.getByRole("button", { name: "Try again" }).waitFor();
    assert.equal(
      await opening.getByRole("textbox", { name: "World" }).count(),
      0,
    );
    await opening.unroute("**/api/read_index");
    await opening.getByRole("button", { name: "Try again" }).click();
    await opening.locator(".ov h1").filter({ hasText: "Solo" }).waitFor();
    await opening.close();
    const dropSolo = async () => {
      await $(".where .world").click();
      await choose("Delete Solo");
      assert.match(await $(".pop").innerText(), /1 entry goes with it/);
      await $(".pop .go").click();
      await $(".gone").getByText("Solo").waitFor();
    };
    await dropSolo();
    await p.screenshot({ path: "target/first-deleted.png" });
    await click("Restore");
    await $(".ov").getByText("Pier").waitFor();
    await dropSolo();
    // Only what people wrote is offered. The story below is a test fixture.
    assert.equal(await $(".welcome button").count(), 2);
    await lastLight(p, (name, args) => call("/api/" + name, args));
    const start = await story();
    await tool("freeze_milestone", {
      edition: start.id,
      expected: start.head,
      name: "Initial",
    });
    await p.reload();
    await $(".k").first().waitFor();
    assert.equal(await $(".k").count(), 6);
    for (const v of [
      "Storyboard",
      "Pages",
      "Cast",
      "Lore",
      "Threads",
      "Check",
    ]) {
      await tab(v);
      await $("main .page, main .ct, main .th, main .bd").first().waitFor();
      await fits(v);
      await p.screenshot({ path: `target/${v.toLowerCase()}.png` });
    }

    // A click opens the card, and Pages shows nothing else.
    const pages = () =>
      $(".page .scene").evaluateAll((all) =>
        all.map((x) => x.getAttribute("aria-label")),
      );
    await tab("Storyboard");
    for (const k of await $(".k").all())
      assert(await k.getByRole("button", { name: "Page actions" }).isVisible());
    await $(".k").filter({ hasText: "Six minutes" }).click();
    await scene("Six minutes").waitFor();
    assert.deepEqual(await pages(), ["Six minutes"]);
    await click("Next: Back to the light");
    await scene("Back to the light").waitFor();
    assert.deepEqual(await pages(), ["Back to the light"]);
    // The menu does not open the card behind it.
    await tab("Storyboard");
    const corner = $(".k").filter({ hasText: "Six minutes" });
    await corner.getByRole("button", { name: "Page actions" }).click();
    await p.screenshot({ path: "target/card-menu.png" });
    await choose("Rename");
    await p.keyboard.type("Seven minutes");
    await p.keyboard.press("Enter");
    await saved();
    assert(await card("Seven minutes"));
    await p.keyboard.press("Control+z");
    await saved();
    assert(await card("Six minutes"));
    // An act shows the cards directly inside it.
    await outline("The flooded coast");
    assert.equal((await pages()).length, 6);

    // Writing saves itself, and one undo takes a run of typing back.
    const finn = scene("The keeper’s signal").getByRole("textbox", {
      name: "Finn says",
    });
    await finn.first().fill("Did we miss anyone?");
    await saved();
    assert.equal(
      (await card("The keeper’s signal")).parts[2].body,
      "Did we miss anyone?",
    );
    await p.keyboard.press("Control+z");
    assert.equal(
      await finn.first().inputValue(),
      "Did you leave anybody up there?",
    );
    await p.keyboard.press("Control+Shift+z");
    assert.equal(await finn.first().inputValue(), "Did we miss anyone?");
    await saved();

    // Enter carries a conversation on, taking turns.
    await finn.last().press("End");
    await p.keyboard.press("Enter");
    await p.keyboard.type("Then why did it stop?");
    await saved();
    let parts = (await card("The keeper’s signal")).parts;
    assert.equal(parts.at(-1).body, "Then why did it stop?");
    assert.equal(parts.at(-1).kind, "line");
    assert.notEqual(parts.at(-1).speaker, parts.at(-2).speaker);

    // An agent and the writer change different lines of one scene.
    let now = await story();
    const signal = now.pages.find((x) => x.title === "The keeper’s signal");
    const revise = async (part, body) => {
      const { id: edition, head: expected } = await story();
      return tool("revise_passage", {
        edition,
        expected,
        page_id: signal.id,
        part: { ...part, body },
      });
    };
    await revise(signal.parts[1], "Eda swings the ferry wide.");
    await finn.first().fill("Is anyone still up there?");
    await saved();
    parts = (await card("The keeper’s signal")).parts;
    assert.equal(parts[1].body, "Eda swings the ferry wide.");
    assert.equal(parts[2].body, "Is anyone still up there?");
    // The same line changed twice asks which one to keep.
    await revise(parts[2], "Anyone left?");
    await finn.first().fill("Anybody home?");
    await $(".clash").waitFor();
    await p.screenshot({ path: "target/conflict.png" });
    await $(".clash button").filter({ hasText: "Use theirs" }).click();
    await $(".clash").waitFor({ state: "detached" });
    await saved();
    assert.equal(
      (await card("The keeper’s signal")).parts[2].body,
      "Anyone left?",
    );

    // Work saved elsewhere arrives on the ten minute poll, and not before.
    const other = await browser.newPage();
    await other.clock.install();
    await other.goto(base);
    await other.locator(".k").first().waitFor();
    await other
      .locator("header nav button")
      .filter({ hasText: "Pages" })
      .click();
    await other
      .locator(".rail button")
      .filter({ hasText: "The flooded coast" })
      .click();
    const eda = other.locator(".p textarea").filter({ hasText: "Eda steers" });
    await revise(signal.parts[1], "Eda steers for the light.");
    await other.clock.runFor(9 * 60 * 1000);
    await other.waitForTimeout(500);
    assert.equal(await eda.count(), 0);
    const reload = other.locator(".reload");
    assert.equal(await reload.innerText(), "9m");
    await other.clock.runFor(61 * 1000);
    await eda.waitFor();
    // Saving is not checking, so the page still says how old it is.
    await other.clock.runFor(3.4 * 60 * 1000);
    await eda.press("End");
    await other.keyboard.type(" Slowly.");
    await other.clock.runFor(2000);
    await other.locator("footer .state").getByText("Saved").waitFor();
    assert.equal(await reload.innerText(), "3m");
    // The button brings in outside work without waiting for the poll.
    await revise(
      (await card("The keeper’s signal")).parts[1],
      "Eda swings the ferry wide.",
    );
    await reload.click();
    await other
      .locator(".p textarea")
      .filter({ hasText: "Eda swings the ferry wide." })
      .waitFor();
    await other.clock.runFor(15000);
    assert.equal(await reload.innerText(), "now");
    await other.close();

    // Comments sit beside the line and move through the outline filter.
    const line = $(".p")
      .filter({ has: p.locator("textarea") })
      .nth(2);
    await line.hover();
    await line.getByRole("button", { name: "Comment", exact: true }).click();
    await p
      .getByRole("textbox", { name: "Comment", exact: true })
      .fill("Let her hesitate.");
    await p.keyboard.press("Enter");
    const thread = $(".c").filter({ hasText: "Let her hesitate." });
    await thread.waitFor();
    await p.screenshot({ path: "target/comments.png" });
    await p.locator(".chips button").filter({ hasText: "1 open" }).click();
    await $(".note").filter({ hasText: "Let her hesitate." }).click();
    await thread.getByRole("button", { name: "Resolve", exact: true }).click();
    await $(".note").waitFor({ state: "detached" });
    await click("0 open");
    // Resolving says so, in words, and the comment can still be found.
    await click("1 resolved");
    assert.match(await thread.innerText(), /Resolved/);
    await p.screenshot({ path: "target/resolved.png" });
    await click("1 resolved");

    // Comic lettering
    await outline("Six minutes");
    const panel = $(".pn").first();
    await panel.hover();
    await panel.getByRole("button", { name: "Add speech" }).click();
    await panel.locator(".bl textarea").fill("Turn back.");
    await saved();
    await p.screenshot({ path: "target/comic.png" });
    // A panel without art shows its planned shot in place.
    const before = await $(".pn").count();
    await panel.hover();
    await panel.getByRole("button", { name: "Panel actions" }).click();
    await choose("Add panel after");
    const fresh = $(".pn").nth(1);
    await fresh.hover();
    await fresh.getByRole("button", { name: "Panel actions" }).click();
    await choose("Art brief and shot");
    await p.getByRole("combobox", { name: "Framing" }).fill("Close");
    await p.getByRole("textbox", { name: "Notice" }).fill("The frayed rope");
    await p.keyboard.press("Escape");
    await fresh.getByText("Close · Notice The frayed rope").waitFor();
    await p.screenshot({ path: "target/shot.png" });
    await saved();
    for (let n = 0; n < 5 && (await $(".pn .shot").count()); n++)
      await p.keyboard.press("Control+z");
    while ((await $(".pn").count()) > before)
      await p.keyboard.press("Control+z");
    await saved();
    assert.equal(await $(".pn").count(), before);
    assert.equal(
      (await card("Six minutes")).parts[0].balloons[0].body,
      "Turn back.",
    );

    // A mission grows its own parts, with both endings side by side.
    await outline("Back to the light");
    const mission = $(".mi").first();
    await mission.getByRole("button", { name: "Add", exact: true }).click();
    await choose("If it succeeds");
    await p.keyboard.type("They tie up at the steps.");
    await mission.getByRole("button", { name: "Write this" }).click();
    await p.keyboard.type("The tide takes the pier.");
    await saved();
    await p.screenshot({ path: "target/mission.png" });

    // Storyboard
    await tab("Storyboard");
    const six = $(".k").filter({ hasText: "Six minutes" });
    await six.hover();
    await six.getByRole("button", { name: "Page actions" }).click();
    await choose("Move earlier");
    assert.match(await $(".k").nth(1).innerText(), /Six minutes/);
    await saved();
    now = await story();
    const comic = now.pages.find((x) => x.title === "Six minutes");
    const edition = now.id;
    const placement = now.order.find((o) => o.page === comic.id).id;
    const reading = await tool("read_experience", { edition, placement });
    const panels = reading.screens.at(-1).passages;
    assert.equal(panels.length, 4);
    for (const x of panels) {
      const art = await rpc("tools/call", {
        name: "read_art",
        arguments: { id: x.art, crop: [0, 0, 50, 50] },
      });
      assert.equal(art.content[0].mimeType, "image/jpeg");
    }
    assert.equal(panels[0].balloons[0].text, "Turn back.");
    assert.doesNotMatch(
      JSON.stringify(reading),
      /Which channel|minute hand catches|Let her hesitate/,
    );

    // The audience never sees titles or the road not taken.
    await click("Read as the audience");
    await $(".rs p").first().waitFor();
    assert.doesNotMatch(await $(".rs").innerText(), /keeper’s signal/);
    await click("Next");
    await $(".rs .pn img").first().waitFor();
    await p.screenshot({ path: "target/read.png" });
    await click("Comment here");
    await p
      .getByRole("textbox", { name: "Comment", exact: true })
      .fill("Show the bell in panel four.");
    await click("Post");
    await p.waitForFunction(() =>
      document.querySelector("footer .said").textContent.includes("Comment"),
    );
    assert(
      (await tool("read_review_findings", { edition })).some(
        (f) =>
          f.placement === placement &&
          f.replies[0].body === "Show the bell in panel four.",
      ),
    );
    await click("Next");
    await click("Next");
    assert.doesNotMatch(await $(".rs").innerText(), /tie up|takes the pier/);
    await click("Play as if it succeeds");
    await $(".rs").getByText("tie up").waitFor();
    await p.screenshot({ path: "target/mission-read.png" });
    await click("Next");
    const blocked = p.getByRole("button", { name: "Choose first" });
    await blocked.waitFor();
    assert(await blocked.isDisabled());
    await click("Follow the buoys");
    await click("Next");
    await $(".rs").getByText("last buoy").waitFor();
    assert.doesNotMatch(await $(".rs").innerText(), /weathervane/);
    await p.keyboard.press("Escape");
    await $(".k").first().waitFor();

    // A line can follow either answer, or appear unless something happened.
    await tab("Pages");
    await outline("The bell below");
    const bell = async () => (await card("The bell below")).parts;
    const { id: hull } = (await bell()).find((x) => /weathervane/.test(x.body));
    const rule = async () => (await bell()).find((x) => x.id === hull).guard;
    const gutter = $(`[data-part="${hull}"] .gut`);
    await gutter.click();
    await choose("Show only if…");
    await choose("Follow the buoys");
    await saved();
    assert.equal(await rule(), "channel=cut|buoys");
    await choose("Only if this did not happen");
    await saved();
    assert.equal(await rule(), "!channel=cut !channel=buoys");
    await p.screenshot({ path: "target/conditions.png" });
    await choose("Only if this did not happen");
    await choose("Follow the buoys");
    await saved();
    assert.equal(await rule(), "channel=cut");
    await p.keyboard.press("Escape");

    // A goal the player may finish, what is at stake, and what it adds up to.
    await outline("Back to the light");
    const goals = $(".mi").first();
    await goals
      .getByRole("button", { name: "Add", exact: true })
      .first()
      .click();
    await choose("Optional goal");
    await p.keyboard.press("ControlOrMeta+A");
    await p.keyboard.type("Bring the bell home.");
    // The stakes stay out of sight until they are asked for.
    assert.equal(await field("What is at stake").count(), 0);
    await goals
      .locator(".p.optional")
      .getByRole("button", { name: "Line type and actions" })
      .click();
    await choose("Say what is at stake");
    await goals
      .getByRole("textbox", { name: "What is at stake" })
      .fill("It rides low.");
    await goals
      .getByRole("button", { name: "Add", exact: true })
      .last()
      .click();
    await choose("Result");
    await p.keyboard.press("ControlOrMeta+A");
    await p.keyboard.type("The bell is safe");
    await saved();
    const light = await card("Back to the light");
    assert.equal(
      light.parts.find((x) => x.kind === "optional").caption,
      "It rides low.",
    );
    assert.equal(
      light.parts.find((x) => x.kind === "outcome").body,
      "The bell is safe",
    );
    await p.screenshot({ path: "target/goals.png" });
    await tab("Storyboard");
    await click("Read as the audience");
    await $(".rs p").first().waitFor();
    for (let n = 0; n < 5; n++) {
      if (await $(".rs").getByText("Bring the bell home").count()) break;
      await click("Next");
    }
    const also = $(".rs .ch button").filter({ hasText: "Bring the bell home" });
    assert.match(await also.innerText(), /It rides low/);
    await also.click();
    assert.equal(await also.getAttribute("aria-pressed"), "true");
    assert.doesNotMatch(await $(".rs").innerText(), /bell is safe/);
    await p.screenshot({ path: "target/goal-read.png" });
    await p.keyboard.press("Escape");
    await $(".k").first().waitFor();

    // What changed, then an earlier version
    await $(".version").click();
    await choose("See what changed");
    await $("ins").first().waitFor();
    await p.screenshot({ path: "target/compare.png" });
    await p.keyboard.press("Escape");

    // Cast: a line edited here is the line in the scene.
    await tab("Cast");
    await outline("Eda");
    await p
      .getByRole("textbox", { name: "Voice", exact: true })
      .fill("Answers with a number.");
    await p
      .getByRole("textbox", { name: "Line in Above the rooftops" })
      .last()
      .fill("I packed three myself.");
    await saved();
    assert.match(
      JSON.stringify(await card("Above the rooftops")),
      /packed three myself/,
    );
    await tab("Lore");
    await outline("The linen signal");
    assert.equal(await field("Name").inputValue(), "The linen signal");

    // Threads
    await tab("Threads");
    await $(".bt").filter({ hasText: "Eda turns" }).click();
    assert.match(await $(".det").innerText(), /Six minutes/);
    // Pages without beats fold away, say what they are, and open again.
    const folded = $(".col").filter({ hasText: "Which channel?" });
    assert.equal(await folded.count(), 0);
    const names = await $(".fold").evaluateAll((l) =>
      l.map((x) => x.dataset.tip),
    );
    const which = names.findIndex((x) => x.includes("Which channel?"));
    assert(which >= 0, names.join("; "));
    await $(".fold").nth(which).hover();
    await p.locator(".tip:visible").getByText("Which channel?").waitFor();
    assert(
      await p.locator(".tip").evaluate((x) => {
        const at = x.getBoundingClientRect();
        return at.top >= 0 && at.bottom <= innerHeight;
      }),
      "the tip is on screen",
    );
    await $(".fold").nth(which).click();
    await folded.waitFor();
    await click("Add a beat to Reading the flashes in Which channel?");
    await p.keyboard.type("They argue about the route.");
    await saved();
    // One beat can sit in two threads, and say what led to it.
    await click("Because of…");
    await choose("Eda turns");
    await $(".det .why").getByText("Eda turns").waitFor();
    await $(".cause.on").waitFor({ state: "attached" });
    await $(".corner").getByRole("button", { name: "Thread" }).click();
    await choose("Character arc");
    await p.keyboard.type("Someone who waits");
    await p.keyboard.press("Enter");
    await click("Also part of…");
    await choose("Someone who waits");
    await $(".bt.join").waitFor();
    assert.match(await $(".det .lead").innerText(), /with Someone who waits/);
    await saved();
    await p.screenshot({ path: "target/connected.png" });
    {
      const plans = (await story()).pages.filter((x) => x.kind === "Thread");
      const beats = plans.flatMap((x) => x.parts);
      const b = beats.find((x) => x.body === "They argue about the route.");
      assert.equal(b.because.length, 1);
      assert.equal(b.threads.length, 1);
    }
    await fits("Threads");
    await p.screenshot({ path: "target/threads.png" });
    await tab("Storyboard");
    await click("The crossing · player view");
    await p.screenshot({ path: "target/audience.png" });
    await click("Read in this order");
    await click("Next");
    await p.keyboard.press("Escape");

    // Questions, purposes and shots, and the facts the studio works out.
    await tab("Threads");
    await $(".bt").first().click();
    const question = async (role, text) => {
      await $(".det .tools button")
        .filter({ hasText: /Question|Raises|Answers/ })
        .click();
      await p.getByLabel("This beat").selectOption(role);
      // The role survives an autosave before the question is typed.
      await p.waitForTimeout(1200);
      await p.getByRole("combobox", { name: "Question" }).fill(text);
      await p.keyboard.press("Escape");
      await saved();
    };
    await question("raises", "Who is below?");
    await $(".det .tools").getByText("Raises: Who is below?").waitFor();
    await tab("Pages");
    await outline("Six minutes");
    // An ordinary page has nothing between its title and its writing.
    assert.equal(
      await scene("Six minutes").locator(".page-details").count(),
      0,
    );
    await scene("Six minutes")
      .getByRole("button", { name: "Page actions" })
      .click();
    await choose("Add purpose");
    await field("What changes").fill("They have to choose");
    await saved();
    assert.equal(
      (await card("Six minutes")).purpose.change,
      "They have to choose",
    );
    await outline("Which channel?");
    await $("main")
      .getByRole("button", { name: "What it changes" })
      .first()
      .click();
    await $(".pop .follow h4").first().waitFor();
    await p.screenshot({ path: "target/follow.png" });
    await p.keyboard.press("Escape");
    // Removing an answer says which writing needed it, and offers a way back.
    await scene("Which channel?")
      .getByRole("button", { name: "Line type and actions" })
      .first()
      .click();
    await choose("Delete");
    await $("footer .said")
      .getByText(/The bell below depends on channel=cut/)
      .first()
      .waitFor();
    await p.screenshot({ path: "target/warning.png" });
    await $("footer .said button").filter({ hasText: "Undo" }).click();
    await saved();
    assert.equal((await card("Which channel?")).parts.length, 2);
    await tab("Storyboard");
    await click("Story order");
    await $(".k .change").getByText("They have to choose").waitFor();
    await tab("Check");
    await $(".ck .ask-row").getByText("Who is below?").waitFor();
    await $(".ck .bad").filter({ hasText: "never answered" }).waitFor();
    await $(".ck td").getByText("Eda", { exact: true }).waitFor();
    await click("Start a blind reading");
    const invite = await $(".pop .invite input").inputValue();
    const blind = invite.match(/reading (reading-\d+)/)[1];
    await p.keyboard.press("Escape");
    await tool("continue_reading", { reading: blind });
    await tool("continue_reading", {
      reading: blind,
      happening: "Two people wait for a light.",
      wondering: "Is anyone below?",
      expecting: "They will find someone. Fairly sure.",
    });
    await tab("Pages");
    await tab("Check");
    await $(".ck summary").filter({ hasText: "1 of" }).click();
    await $(".stop").getByText("Is anyone below?").waitFor();
    await fits("Check");
    await p.screenshot({ path: "target/check.png", fullPage: true });

    // Find anything
    await p.keyboard.press("Control+k");
    await p.keyboard.type("packed three");
    await $(".pop .i").filter({ hasText: "packed three" }).first().waitFor();
    await p.screenshot({ path: "target/find.png" });
    await p.keyboard.press("Enter");
    await scene("Above the rooftops").waitFor();

    // A frozen copy cannot be typed into.
    await $(".version").click();
    await choose("Freeze a copy");
    await $(".pop input").fill("Table read");
    await p.keyboard.press("Enter");
    await $("footer").filter({ hasText: "read only" }).waitFor();
    await tab("Pages");
    assert.equal(await $(".page textarea:not([readonly])").count(), 0);
    assert.equal(await p.getByLabel("Add to this page").count(), 0);
    await $(".version").click();
    await choose("Draft");
    await $("footer").filter({ hasText: "Saved" }).waitFor();

    assert.deepEqual(
      await $("footer .credits a").evaluateAll((all) =>
        all.map((a) => a.textContent + " " + a.href),
      ),
      [
        "Ahara home https://ahara.io/",
        "Projects https://ahara.io/projects",
        "Contact https://ahara.io/contact",
      ],
    );

    // Between phone and desktop, nothing overlaps or loses its name.
    await p.setViewportSize({ width: 900, height: 700 });
    for (const v of ["Cast", "Lore", "Guides", "Pages"]) {
      await tab(v);
      await fits("900 " + v);
    }
    await tab("Cast");
    await p.screenshot({ path: "target/mid.png" });
    assert.equal(await $(".version span").innerText(), "Draft");
    for (const name of [".where .world span", ".where .title span"])
      assert(
        await $(name).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        name + " is cut off",
      );

    // Phone
    const desk = p;
    p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(6000);
    await p.goto(base);
    await $(".k").first().waitFor();
    for (const v of [
      "Storyboard",
      "Pages",
      "Cast",
      "Lore",
      "Threads",
      "Check",
    ]) {
      await tab(v);
      if (v === "Check") await $(".ck .sum").waitFor();
      await fits("Phone " + v);
      await p.screenshot({ path: `target/phone-${v.toLowerCase()}.png` });
    }
    // Messages need the row more than the credits do.
    assert(await $("footer .credits").isVisible());
    await p.route("**/api/**", (r) => r.abort());
    await $(".reload").tap();
    await $("footer .err").waitFor();
    assert.equal(await $("footer .credits").isVisible(), false);
    assert.match(
      await $(".reload").getAttribute("aria-label"),
      /Could not reload/,
    );
    await p.screenshot({ path: "target/phone-error.png" });
    await p.unroute("**/api/**");
    await click("Dismiss");
    await $(".reload").tap();
    await $("footer .credits").waitFor();
    await tab("Pages");
    await p.getByRole("button", { name: "Page list", exact: true }).tap();
    await p.screenshot({ path: "target/phone-outline.png" });
    await $(".rail button").filter({ hasText: "Six minutes" }).tap();
    assert.equal(await $(".rail").isVisible(), false);
    await click("Read as the audience");
    await fits("Phone reading");
    await p.screenshot({ path: "target/phone-read.png" });
    await p.keyboard.press("Escape");
    await p.close();
    p = desk;
    await p.setViewportSize({ width: 1280, height: 720 });

    // A new manuscript, from nothing
    await $(".title").click();
    await choose("New manuscript");
    await $(".pop input").fill("New story");
    await click("Start");
    await p.locator(".blank").waitFor();
    await p.screenshot({ path: "target/empty.png" });
    const blank = (await tool("studio")).editions.find(
      (e) => e.title === "New story",
    );
    await tool("freeze_milestone", {
      edition: blank.id,
      expected: blank.head,
      name: "Blank",
    });
    await $(".start button").filter({ hasText: "Prose" }).click();
    await p.keyboard.type("First page");
    assert.equal(await field("Page title").inputValue(), "First page");
    const para = $('[aria-label="Paragraph"]').first();
    await para.click();
    await p.keyboard.type("The first sentence.");
    await p.keyboard.press("Control+a");
    await click("Bold");
    await p.keyboard.press("End");
    await p.keyboard.press("Enter");
    await p.keyboard.type("The second sentence.");
    await saved();
    await p.reload();
    await tab("Pages");
    await $(".page strong").first().waitFor();
    assert.match(await $(".page").innerText(), /second sentence/);
    await click("Add page after this");
    await choose("Dialogue");
    await p.keyboard.type("Words");
    await saved();
    // A pasted script becomes lines, and "@Name:" adds someone to the cast.
    await scene("Words").locator(".p textarea").first().focus();
    await p.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "@Odo: Where is the boat?\n\nNobody answers.");
      document.activeElement.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await saved();
    assert.match(await scene("Words").innerText(), /Odo[^]*Where is the boat/);
    assert.match(await scene("Words").innerText(), /Nobody answers/);

    // A writer who never leaves the keyboard: every word has to land somewhere.
    await click("Add page after this");
    await choose("Scene");
    await p.keyboard.type("The boathouse");
    await p.keyboard.press("Enter");
    await p.keyboard.type("INT. BOATHOUSE, DAWN");
    await p.keyboard.press("Enter");
    await p.keyboard.type("Rain on the tin roof.");
    await p.keyboard.press("Enter");
    await p.keyboard.type("@Mara: You came back.");
    await p.keyboard.press("Enter");
    await p.keyboard.type("Only for the lamp.");
    await p.keyboard.press("Enter");
    await p.keyboard.press("Enter");
    await p.keyboard.type("@Odo (quietly)");
    await p.keyboard.press("Enter");
    await p.keyboard.type("Shut the door.");
    await saved();
    const written1 = (await tool("studio")).editions.find(
      (e) => e.title === "New story",
    ).id;
    const shed = async (title) => {
      const idx = await tool("read_index", { edition: written1 });
      const who = (id) => idx.library.find((x) => x.id === id)?.title;
      const target = idx.pages.find((x) => x.title === title);
      const full = (
        await tool("read_pages", { edition: written1, ids: [target.id] })
      ).pages[0];
      return full.parts.map((b) => [
        b.kind,
        who(b.speaker),
        b.direction,
        b.body,
      ]);
    };
    assert.deepEqual(await shed("The boathouse"), [
      ["heading", undefined, undefined, "INT. BOATHOUSE, DAWN"],
      ["action", undefined, undefined, "Rain on the tin roof."],
      ["line", "Mara", undefined, "You came back."],
      ["line", "Mara", undefined, "Only for the lamp."],
      ["line", "Odo", "quietly", "Shut the door."],
    ]);
    // Enter in the speaker picker adds a new name, then finds it again.
    const swap = async (from, name) => {
      await scene("The boathouse")
        .locator(".p.line .who button, .p.line button.who")
        .filter({ hasText: from })
        .last()
        .click();
      await p.keyboard.type(name);
      await p.keyboard.press("Enter");
      await $(".pop").waitFor({ state: "detached" });
    };
    await swap("Odo", "Orla");
    await p.keyboard.type(" Now.");
    await saved();
    assert.deepEqual((await shed("The boathouse")).at(-1).slice(1), [
      "Orla",
      "quietly",
      "Shut the door. Now.",
    ]);
    await swap("Orla", "od");
    await saved();
    assert.equal((await shed("The boathouse")).at(-1)[1], "Odo");
    // Emphasis reads as type until the caret is in the line.
    const rain = scene("The boathouse").locator(".p.action textarea").first();
    await rain.fill("Rain on the *tin* roof.");
    await scene("The boathouse").getByLabel("Page title").focus();
    assert.equal(
      await scene("The boathouse").locator(".p.action em").innerText(),
      "tin",
    );
    // Compare to the explicitly named blank version.
    await $(".version").click();
    await choose("See what changed");
    await $("ins").filter({ hasText: "Shut" }).first().waitFor();
    await p.screenshot({ path: "target/compare-first.png" });
    await p.keyboard.press("Escape");

    // Cast and world
    await tab("Cast");
    await click("Add a character to New story");
    await $(".pop input").fill("Greta");
    await p.keyboard.press("Enter");
    await field("Role").fill("Navigator");
    await saved();
    await tab("Lore");
    await click("Add lore to All of Bellwater");
    await choose("Place");
    await $(".pop input").fill("Reach");
    await p.keyboard.press("Enter");
    await saved();
    assert.equal(await field("Name").inputValue(), "Reach");
    await p.screenshot({ path: "target/share.png" });
    await $(".seg").getByText("Choose…").click();
    await $(".destinations label")
      .filter({ hasText: "The Last Light" })
      .click();
    await $(".pop .go").click();
    await saved();
    await $(".seg").getByText("2 scopes…").waitFor();
    const reach = (await tool("read_library", { query: "Reach" })).find(
      (x) => x.title === "Reach",
    );
    assert.equal(reach.scopes.length, 2);
    await click("Everywhere");
    await $(".pop .go").click();
    await $('.seg [aria-pressed="true"]')
      .filter({ hasText: "Everywhere" })
      .waitFor();
    await fits("Lore");

    // The new manuscript shares Bellwater's lore, not the other one's cast.
    await outline("Bellwater Sound");
    await tab("Cast");
    assert.equal(await $(".rail .r").filter({ hasText: "Eda" }).count(), 0);
    await tab("Lore");
    const group = (name) => $(`.rail section[aria-label="${name}"]`);
    await group("Everywhere").getByText("Reach").click();
    await group("All of Bellwater").getByText("Bellwater Sound").waitFor();
    assert.equal(
      await group("Everywhere").getByText("Bellwater Sound").count(),
      0,
    );

    // Guides are the writer's own content, and agents receive them.
    await tab("Guides");
    await $(".blank").waitFor();
    await p.screenshot({ path: "target/guides-empty.png" });
    await $(".blank .go").click();
    await $(".pop input").fill("Dialogue");
    await p.keyboard.press("Enter");
    await p.keyboard.type("Cut the greeting.");
    await field("When to use it").fill("Reviewing dialogue");
    await saved();
    await fits("Guides");
    await p.screenshot({ path: "target/guides.png" });
    const written = (await tool("studio")).editions.find(
      (e) => e.title === "New story",
    );
    const guides = await tool("read_guides", { edition: written.id });
    assert.deepEqual(
      guides.map((g) => [g.title, g.use_when, g.applies_to, g.text]),
      [["Dialogue", "Reviewing dialogue", "world", "Cut the greeting."]],
    );
    await tab("Lore");
    assert.equal(await $(".rail").getByText("Dialogue").count(), 0);
    await outline("Reach");

    // A world can be open by itself, and another world starts empty.
    await $(".title").click();
    await p.screenshot({ path: "target/manuscripts.png" });
    await choose("All of Bellwater");
    await $(".title.no").waitFor();
    await $(".ov").getByText("The Last Light").waitFor();
    await p.screenshot({ path: "target/overview.png" });
    await fits("Overview");
    assert.deepEqual(await $("header nav button:visible").allInnerTexts(), [
      "Overview",
      "Cast",
      "Lore",
      "Guides",
    ]);
    await tab("Lore");
    await outline("Bellwater Sound");
    await field("When").fill("After the flood");
    await saved();
    await p.screenshot({ path: "target/world-only.png" });
    await $(".where .world").click();
    await p.screenshot({ path: "target/worlds.png" });
    await choose("New world");
    await $(".pop input").fill("Dry Land");
    await p.keyboard.press("Enter");
    await $(".where .world").filter({ hasText: "Dry Land" }).waitFor();
    await tab("Lore");
    await outline("Reach");
    assert.equal(await $(".rail").getByText("Bellwater Sound").count(), 0);
    await tab("Overview");
    // A manuscript with no cast of its own asks who is speaking.
    await p.locator(".ov .go").click();
    await $(".pop input").fill("Dust");
    await p.keyboard.press("Enter");
    await $(".start button").filter({ hasText: "Dialogue" }).click();
    await p.keyboard.type("Well");
    await p.keyboard.press("Enter");
    await p.keyboard.press("Enter");
    await field("Find or add a character").waitFor();
    await p.keyboard.type("Ansel");
    await p.keyboard.press("Enter");
    await p.keyboard.type("Dry again.");
    await saved();
    assert.equal(await field("Ansel says").inputValue(), "Dry again.");
    await $(".title").click();
    await choose("Delete Dust");
    await $("footer .said button").filter({ hasText: "Restore" }).click();
    await $(".title").filter({ hasText: "Dust" }).waitFor();
    await $(".title").click();
    await choose("Delete Dust");
    await $(".title.no").waitFor();
    await $(".where .world").click();
    await choose("Delete Dry Land");
    await $(".title").filter({ hasText: /\w/ }).waitFor();
    await $(".where .world").filter({ hasText: "Bellwater" }).waitFor();
    await $(".where .world").click();
    await choose("Deleted worlds");
    await choose("Dry Land");
    await $(".where .world").filter({ hasText: "Dry Land" }).waitFor();
    await $(".where .world").click();
    await choose("General");
    await $(".where .world").filter({ hasText: "General" }).waitFor();
    await tab("Lore");
    await outline("Reach");
    await p.screenshot({ path: "target/general.png" });

    // Returning to a world reopens what was last used there.
    await $(".where .world").click();
    await choose("Bellwater");
    await $(".title").filter({ hasText: "New story" }).waitFor();
    await $(".title").click();
    await choose("Delete New story");
    await $(".title.no").waitFor();
    await $(".title").click();
    await choose("Deleted manuscripts");
    await choose("New story");
    await $(".title").filter({ hasText: "New story" }).waitFor();
    await tab("Lore");
    await outline("Reach");

    // Deleted references can be restored and their existing lines still resolve.
    await click("Entry actions");
    await choose("Delete Reach");
    await $(".pop .go").click();
    await saved();
    assert.equal(
      (await tool("read_library")).some((x) => x.title === "Reach"),
      false,
    );
    await p.keyboard.press("Control+z");
    await saved();
    assert((await tool("read_library")).some((x) => x.title === "Reach"));
    await tab("Cast");
    await outline("Odo");
    await click("Entry actions");
    await choose("Delete Odo");
    await p.screenshot({ path: "target/delete.png" });
    await $(".pop .go").click();
    await saved();
    await tab("Pages");
    await outline("Words");
    assert.match(await scene("Words").innerText(), /Odo[^]*Where is the boat/);
    await tab("Cast");
    await outline("Deleted");
    await outline("Odo");
    assert.equal(await $('.rail [aria-current="true"]').innerText(), "Odo");
    await p.screenshot({ path: "target/deleted.png" });
    await click("Restore");
    await saved();
    await click("Entry actions");
    await choose("Delete Odo");
    // Taking back a new entry removes it.
    await p.keyboard.press("Escape");
    await click("Add a character to New story");
    await $(".pop input").fill("Mistake");
    await p.keyboard.press("Enter");
    await saved();
    await p.keyboard.press("Control+z");
    await saved();
    assert.equal(
      (await tool("read_library")).some((x) => x.title === "Mistake"),
      false,
    );
    await tab("Pages");
    await outline("Words");
    await click("Add page after this");
    await choose("Interlude");
    await p.keyboard.type("Across the water");
    const interlude = scene("Across the water");
    await interlude.locator(".p.image").waitFor();
    await interlude.locator(".p.heading textarea").fill("Harbour");
    await interlude.locator(".p.paragraph").waitFor();
    await saved();
    await click("Add page after this");
    await choose("Mission briefing");
    await p.keyboard.type("Disembark");
    const briefing = scene("Disembark");
    await briefing.locator(".stg").first().waitFor();
    assert.deepEqual(await briefing.locator(".stg > b").allTextContents(), [
      "Location",
      "Situation",
      "Objectives",
      "Instructions",
    ]);
    await briefing.locator(".objective textarea").fill("Find the ferry");
    await click("Add to this page");
    assert.match(await $(".pop").innerText(), /Optional goal/);
    assert.doesNotMatch(await $(".pop").innerText(), /Dialogue|Comic panel/);
    await p.keyboard.press("Escape");
    await saved();
    await p.reload();
    await tab("Pages");
    await outline("Disembark");
    assert.equal(
      await briefing.locator(".objective textarea").inputValue(),
      "Find the ferry",
    );
    await tab("Storyboard");
    // Empty shelves are offered by name instead of standing empty.
    assert.equal(
      await $(".orders")
        .getByText(/Unplaced|Banter/)
        .count(),
      0,
    );
    await $(".orders button").filter({ hasText: "More" }).click();
    await p.screenshot({ path: "target/more.png" });
    await choose("Unplaced");
    await click("Add unplaced page");
    await choose("Define page kind");
    await $(".kind-form input[name=name]").fill("Field notebook");
    await $(".kind-form input[name=fields]").fill("Station, Date");
    await click("Create kind and add page");
    await field("Station").fill("Pier forty");
    await saved();
    await $(".page-details button").first().click();

    await $(".kind-form select").first().selectOption("unordered");
    await $(".kind-form select").last().selectOption({ label: "First page" });
    await click("Apply placement");
    await saved();
    await tab("Storyboard");
    await $(".orders button").filter({ hasText: "Discoveries" }).click();
    await $(".loose-row").filter({ hasText: "Field notebook" }).waitFor();
    await click("Read as the audience");
    await $(".find summary").waitFor();
    assert.doesNotMatch(await $(".rs").innerText(), /Pier forty/);
    await $(".find summary").click();
    await $(".find .say-field").filter({ hasText: "Pier forty" }).waitFor();
    await click("Journal: what the audience knows so far");
    assert.match(await $(".journal").innerText(), /Pier forty/);
    await p.keyboard.press("Escape");
    await click("Stop reading  Esc").catch(() => {});

    // Neighbouring reveals fold into one row and one card, in their own order.
    const open = async () => {
      const { editions } = await tool("studio");
      const v = await call("/api/read_index", {
        edition: editions.find((e) => e.title === "New story" && !e.frozen).id,
      });
      return {
        types: v.types,
        order: v.order,
        pages: [...v.pages, ...v.plans],
        library: v.library,
        id: v.edition.id,
        head: v.edition.head,
      };
    };
    const told = await open();
    let expected = told.head;
    const people = told.library.filter((x) => x.kind === "Character");
    assert(people.length > 1);
    for (const who of people.slice(0, 2)) {
      const v = await tool("write_card", {
        edition: told.id,
        expected,
        page: {
          kind: "Dossier",
          title: "Meet " + who.title,
          subject: who.id,
          parts: [{ kind: "paragraph", body: "Seen at the pier." }],
        },
      });
      expected = v.head;
    }
    await p.reload();
    await tab("Storyboard");
    await $(".orders button").filter({ hasText: "Story order" }).click();
    const fold = $(".rail .fold").filter({ hasText: "Reveals · 2 characters" });
    const pile = $('.k[aria-label="Reveals · 2 characters"]');
    const meet = $(".k").filter({ hasText: "Meet " });
    await pile.waitFor();
    assert.equal(await meet.count(), 1);
    assert.equal(await $(".rail .r").filter({ hasText: "Meet " }).count(), 0);
    await p.screenshot({ path: "target/reveals.png" });
    await fold.click();
    assert.equal(await meet.count(), 3);
    assert.equal(await $(".rail .r").filter({ hasText: "Meet " }).count(), 2);
    await pile.press("Enter");
    assert.equal(await meet.count(), 1);
    // Dropping on the near side of the group places a card before all of it.
    const lead = $('.k[aria-label="Words"]');
    await lead.dragTo(pile, { targetPosition: { x: 5, y: 40 } });
    await saved();
    const titles = async () => {
      const b = await open();
      return b.order.map((o) => b.pages.find((x) => x.id === o.page).title);
    };
    const first = (await titles()).findIndex((x) => x.startsWith("Meet "));
    assert.equal((await titles())[first - 1], "Words");
    await lead.dragTo(pile, { targetPosition: { x: 175, y: 40 } });
    await saved();
    const moved = await titles();
    assert.equal(moved[moved.indexOf("Words") - 1], "Meet " + people[1].title);
    // Threads only make room for a reveal when a beat happens in it.
    await tab("Threads");
    assert.equal(await $(".col").filter({ hasText: "Meet " }).count(), 0);
    await tab("Cast");
    await outline(people[1].title);
    await $(".ln").getByText("After “The boathouse”").first().waitFor();
    await tab("Storyboard");
    // Conditions open from a right-click, and take facts only the game knows.
    await $(".rail .r").filter({ hasText: "Words" }).click({ button: "right" });
    await choose("Show only if…");
    await $(".pop .fact summary").click();
    await $(".pop input[name=fact]").fill("pilot");
    await $(".pop input[name=is]").fill("safe");
    await click("Add condition");
    await saved();
    assert.equal(
      (await open()).order.find((o) => o.guard)?.guard,
      "pilot=safe",
    );
    await choose("Always show");
    await saved();
    // Placement opens from a right-click too.
    await $(".rail .r").filter({ hasText: "Words" }).click({
      button: "right",
    });
    await choose("Placement…");
    await $(".pop .kind-form").getByText("Inside").waitFor();
    assert.equal(await $(".pop [name=guard]").count(), 0);
    await p.keyboard.press("Escape");
    assert.deepEqual(errors, []);
    console.log("Browser workflows passed at desktop and phone widths");
  } catch (err) {
    console.log((await $("body").innerText()).slice(-1200), errors);
    await p.screenshot({ path: "target/browser-failure.png" });
    throw err;
  }
}
// Define a type, sort an existing folder into its stages, and fill what is missing.
async function stages() {
  const { world } = await seed("create_world", { title: "Stage bay" }, false);
  const made = await seed(
    "start_manuscript",
    { title: "Staged", world },
    false,
  );
  const { edition } = made;
  const read = async () => {
    const idx = await call("/api/read_index", { edition });
    const allIds = [...idx.pages, ...idx.plans].map((x) => x.id);
    const full = allIds.length
      ? (await call("/api/read_pages", { edition, ids: allIds })).pages
      : [];
    return {
      edition: idx.edition,
      book: {
        types: idx.types,
        order: idx.order,
        pages: full,
        library: idx.library,
      },
    };
  };
  const pages = [
    { id: "harbour", kind: "Sequence", title: "The harbour" },
    { id: "ring", kind: "Comic", title: "One ring" },
    { id: "deep", kind: "Sequence", title: "Deeper" },
    { id: "run", kind: "Mission", title: "The harbour run" },
    { id: "after", kind: "Choice", title: "After the harbour" },
    { id: "loose", kind: "Choice", title: "Loose end" },
  ];
  const inside = { ring: "harbour", deep: "harbour", run: "deep" };
  await call("/api/arrange_storyboard", {
    edition,
    expected: made.head,
    pages,
    order: pages.map(({ id }) => ({
      id,
      page: id,
      parent: inside[id] || (id === "after" ? "harbour" : ""),
    })),
  });
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  await p.addInitScript((id) => localStorage.setItem("edition", id), edition);
  const saved = () =>
    p.waitForFunction(
      () => document.querySelector("footer .state")?.textContent === "Saved",
    );
  const choose = (hasText) =>
    p.locator(".pop button").filter({ hasText }).first().click();
  const press = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const tileOf = (name) => `.k[aria-label="${name}"]`;
  const tile = (name) => p.locator(tileOf(name));
  const gap = (name) =>
    p.getByRole("button", { name: "Write The harbour: " + name, exact: true });
  const shape = async () => {
    await saved();
    return (await read()).book.order.map((o) =>
      [o.id, o.parent, o.stage].filter(Boolean).join(" "),
    );
  };
  const board = async () => {
    await p.goto(base);
    await p
      .locator("header nav button")
      .filter({ hasText: "Storyboard" })
      .click();
  };
  const title = async (id) =>
    (await read()).book.pages.find((x) => x.id === id).title;
  try {
    await p.goto(base);
    await tile("One ring").waitFor();
    await press("Act actions");
    await choose("Folder type");
    await choose("Edit folder types");
    await choose("New folder type");
    await p.getByLabel("Name", { exact: true }).fill("Level");
    await p.getByLabel("Text fields").fill("Location");
    const rows = [
      ["Opening", "Comic"],
      ["Mission", "Mission"],
      ["Debrief", "Choice"],
      ["Journal", "Dossier"],
    ];
    for (const [i, [name, kind]] of rows.entries()) {
      if (i) await choose("Add stage");
      const n = i + 1;
      await p.getByLabel("Stage " + n, { exact: true }).fill(name);
      await p.getByLabel("Kinds for stage " + n).selectOption(kind);
    }
    await p.getByLabel("Several cards").last().check();
    const pop = p.locator(".pop");
    assert.ok(await pop.evaluate((x) => x.scrollWidth <= x.clientWidth));
    await choose("Create folder type");
    await pop.waitFor({ state: "detached" });

    // Every card inside needs an answer. Nothing is guessed.
    const before = await shape();
    await press("Act actions");
    await choose("Folder type");
    await choose("Level");
    const use = pop.getByRole("button", { name: "Use as Level" });
    const picks = pop.locator("select");
    assert.equal(await picks.count(), 3);
    await picks.nth(0).selectOption("opening");
    await picks.nth(1).selectOption("mission");
    assert.ok(await use.isDisabled());
    await picks.nth(2).selectOption("");
    await use.click();
    await tile("The harbour: Mission").waitFor();
    const typed = [
      "harbour",
      "ring harbour opening",
      "run harbour mission",
      "after",
      "loose",
    ];
    assert.deepEqual(await shape(), typed);
    const run = (await read()).book.pages.find((x) => x.id === "run");
    assert.equal(run.title, "");
    assert.match(run.notes, /Earlier title: The harbour run/);
    // One undo puts back the folder, the order and the titles.
    await p.keyboard.press("Control+z");
    await tile("The harbour run").waitFor();
    assert.deepEqual(await shape(), before);
    await p.keyboard.press("Control+Shift+z");
    await tile("The harbour: Mission").waitFor();
    assert.deepEqual(await shape(), typed);

    // Drop a card into an empty stage, and find that a full folder refuses more.
    await tile("After the harbour").dragTo(gap("Debrief"));
    await tile("The harbour: Debrief").waitFor();
    assert.ok((await shape()).includes("after harbour debrief"));
    await tile("Loose end").dragTo(tile("The harbour: Debrief"));
    await p.getByText("The harbour has no free stage for").waitFor();
    await press("Dismiss");
    assert.ok((await shape()).includes("loose"));

    // Fill a gap. Its card is named by its folder and stage.
    await gap("Journal").click();
    await p.locator('section[aria-label="The harbour: Journal"]').waitFor();
    assert.ok((await shape()).some((x) => x.endsWith("harbour journal")));

    // A card that leaves the stage that named it keeps that name.
    await board();
    await tile("The harbour: Debrief").waitFor();
    await tile("The harbour: Debrief").dragTo(tile("Loose end"));
    await gap("Debrief").waitFor();
    assert.ok((await shape()).includes("after"));
    assert.equal(await title("after"), "The harbour: Debrief");

    // An agent fills the stage while a card for it waits here to be saved.
    let hold = true;
    await p.route("**/api/arrange_storyboard", async (route) => {
      if (hold) {
        hold = false;
        const { edition: now } = await read();
        await agent("write_card", {
          manuscript: made.manuscript,
          expected: now.head,
          parent: "harbour",
          stage: "debrief",
          page: { parts: [{ kind: "option", body: "Go", cue: "go=yes" }] },
        });
      }
      await route.continue();
    });
    await gap("Debrief").click();
    await p.waitForTimeout(1500);
    const filled = (await shape()).filter((x) => x.endsWith(" debrief"));
    assert.equal(filled.length, 1, filled.join());
    // Neither card is lost. The later one waits beside the folder.
    assert.equal(filled[0], "harbour.debrief harbour debrief");
    assert.ok((await shape()).some((x) => /^harbour-debrief-\w+$/.test(x)));
    assert.equal(await p.locator("footer .err").count(), 0);

    // A new stage name reaches every folder of the type.
    await board();
    await tile("The harbour: Opening").waitFor();
    await press("Act actions");
    await choose("Folder type");
    await choose("Edit folder types");
    await choose("Level");
    await p.getByLabel("Stage 1", { exact: true }).fill("Title card");
    await choose("Save for every Level");
    await tile("The harbour: Title card").waitFor();
    assert.ok((await shape()).includes("ring harbour opening"));

    // Inside its folder a card goes by its stage alone. A folder inside an act is a
    // block of its own, and a discovery is listed with its folder.
    const { book: last, edition: now } = await read();
    const extra = ["Bay one", "Bay two"].map((title, i) => ({
      id: "bay" + i,
      kind: "Level",
      title,
    }));
    const put = (id, parent, stage, mode) => ({
      id,
      page: id,
      parent,
      stage,
      mode,
    });
    await call("/api/arrange_storyboard", {
      edition,
      expected: now.head,
      pages: [
        { id: "bays", kind: "Sequence", title: "The bays" },
        ...extra,
        { id: "run0", kind: "Mission" },
        { id: "run1", kind: "Mission" },
        { id: "aside", kind: "Comic", title: "An aside" },
        { id: "tin", kind: "Dossier", title: "A tin" },
        {
          id: "tide",
          kind: "Thread",
          title: "The tide",
          parts: [{ kind: "beat", body: "It turns.", destination: "run1" }],
        },
      ],
      order: [
        ...last.order,
        put("bays", ""),
        put("bay0", "bays"),
        put("run0", "bay0", "mission"),
        put("bay1", "bays"),
        put("run1", "bay1", "mission"),
        put("aside", "bays"),
        put("tin", "bay0", "journal", "unordered"),
      ],
    });
    await board();
    const bay = p.locator('.nest[aria-label="Bay one"]');
    await bay.waitFor();
    assert.equal(
      await tile("Bay one: Mission").locator(".t").innerText(),
      "Mission",
    );
    assert.equal(await bay.locator(".cards .k").count(), 2);
    assert.equal(
      await bay.locator(tileOf("Bay one: Journal: A tin")).count(),
      1,
    );
    assert.equal(await p.locator(".nest " + tileOf("An aside")).count(), 0);
    const listed = (await p.locator(".rail .r").allInnerTexts()).map(
      (x) => x.split("\n")[0],
    );
    assert.deepEqual(listed.slice(listed.indexOf("Bay one")), [
      "Bay one",
      "Mission",
      "A tin",
      "Bay two",
      "Mission",
      "An aside",
    ]);
    await p.screenshot({ path: "target/stages.png" });
    // Threads heads its columns the same way.
    await p.locator("header nav button").filter({ hasText: "Threads" }).click();
    await p.locator(".over").getByText("Bay two").waitFor();
    assert.equal(await p.locator(".col").filter({ hasText: "Bay" }).count(), 0);
    assert.deepEqual(errors, []);
    console.log("Stages in the workbench passed");
  } catch (e) {
    await p.screenshot({ path: "target/stages.png" });
    throw e;
  } finally {
    await p.close();
  }
}
async function hostedLogin() {
  const browserPage = await browser.newPage();
  browserPage.setDefaultTimeout(7500);
  const site = "https://yarnomancy.ahara.io";
  const config = {
    appBaseUrl: site,
    apiBaseUrl: "https://api.yarnomancy.ahara.io",
    authIssuer: "https://issuer.test",
    authDomain: "login.test",
    cognitoClientId: "fixture",
  };
  // Fulfil every navigation and asset locally, including the authorization page.
  await browserPage.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "login.test")
      return route.fulfill({
        contentType: "text/html",
        body: "Sign-in fixture",
      });
    if (url.origin !== site) return route.abort();
    if (url.pathname === "/config.js")
      return route.fulfill({
        contentType: "application/javascript",
        body: "window.__APP_CONFIG__=" + JSON.stringify(config),
      });
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    return route.fulfill({ path: "web/dist" + path });
  });
  await browserPage.goto(site);
  await browserPage.getByRole("button", { name: "Sign in with Ahara" }).click();
  await browserPage.waitForURL("https://login.test/oauth2/authorize**");
  const params = new URL(browserPage.url()).searchParams;
  assert.equal(params.get("redirect_uri"), site + "/");
  assert.equal(params.get("code_challenge_method"), "S256");
  assert.equal(params.get("client_id"), "fixture");
  await browserPage.close();
  console.log(
    "Ahara web sign-in redirect and PKCE request passed with local fixtures",
  );
}
try {
  const [line] = await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("Server stopped");
    }),
  ]);
  base = line.toString().trim().split(" ").at(-1);
  // Each part has its own server and database, so they can run side by side.
  if (process.argv[2] === "browser") {
    await ui();
    await stages();
    await gameplayUi();
    await narrativeUi();
    await importanceUi();
    await hostedLogin();
  } else {
    await naming();
    await folders();
    await slugs();
    await editorial();
    await facts();
    await composition();
    await worlds();
    await agents();
    await formats();
    await flexible();
    await gameplay();
    await narrativeExtensions();
    await importance();
  }
} finally {
  if (browser) await browser.close();
  child.kill();
}

async function worlds() {
  const world = async (title) => (await tool("create_world", { title })).world;
  const [north, south] = [await world("North"), await world("South")];
  const start = (title, w) => tool("start_manuscript", { title, world: w });
  const [a, b, c] = [
    await start("A", north),
    await start("B", north),
    await start("C", south),
  ];
  assert.match(
    await tool("start_manuscript", { title: "X", world: "missing" }, true),
    /world/,
  );
  const write = (title, scope, kind = "Lore") =>
    tool("write_reference", {
      page: {
        kind,
        title,
        scopes: [scope],
        synopsis: "Reviewing",
        parts: [
          { kind: "paragraph", body: "Advice from " + title },
          { kind: "note", body: "private aside" },
        ],
      },
    });
  await write("A lore", "product=" + a.manuscript);
  await write("North lore", "world=" + north);
  await write("South lore", "world=" + south);
  for (const [title, scope] of [
    ["General guide", "*"],
    ["North guide", "world=" + north],
    ["A guide", "product=" + a.manuscript],
    ["South guide", "world=" + south],
  ])
    await write(title, scope, "Writing guide");
  const lore = async (edition) =>
    (await tool("read_library", { edition, query: "lore" }))
      .filter((x) => x.kind === "Lore")
      .map((x) => x.title)
      .sort();
  assert.deepEqual(await lore(a.edition), ["A lore", "North lore"]);
  assert.deepEqual(await lore(b.edition), ["North lore"]);
  assert.deepEqual(await lore(c.edition), ["South lore"]);
  const names = (list) => list.map((g) => g.title);
  const guides = await tool("read_guides", { edition: a.edition });
  const spot = await tool("write_card", {
    edition: a.edition,
    expected: (await tool("read_index", { edition: a.edition })).edition.head,
    page: { kind: "Prose", title: "Spot" },
  });
  const ready = (extra) =>
    tool("prepare_scene", {
      edition: a.edition,
      placement: spot.placements[0].id,
      ...extra,
    });
  assert.equal((await ready({})).references.length, 3);
  assert.equal((await ready({ guides: false })).references, undefined);
  assert.deepEqual(names(guides), ["A guide", "North guide", "General guide"]);
  assert.equal(guides[0].text, "Advice from A guide");
  assert.deepEqual(names(await tool("read_guides", { world: south })), [
    "South guide",
    "General guide",
  ]);
  assert.deepEqual(names(await tool("read_guides", { world: "general" })), [
    "General guide",
  ]);
  await tool("read_guides", {}, true);
  const read = await tool("read_world", { world: north });
  assert.deepEqual(names(read.manuscripts), ["A", "B"]);
  assert(!names(read.library).includes("A lore"));

  // Freezing keeps the knowledge as it was. Moving changes what applies.
  const frozen = await tool("freeze_milestone", {
    edition: b.edition,
    expected: b.head,
    name: "Before the move",
  });
  await tool("update_manuscript", { manuscript: b.manuscript, world: south });
  assert.deepEqual(await lore(b.edition), ["South lore"]);
  assert.deepEqual(await lore(frozen.edition), ["North lore"]);

  // A world is deleted once nothing takes place in it.
  const gone = { world: north, removed: true };
  assert.match(await tool("update_world", gone, true), /manuscripts/);
  await tool("update_manuscript", { manuscript: a.manuscript, removed: true });
  await tool("update_world", gone);
  const back = { manuscript: a.manuscript, removed: false };
  assert.match(await tool("update_manuscript", back, true), /Restore/);
  await tool("update_world", { ...gone, removed: false });
  await tool("update_manuscript", { ...back, title: "A again" });
  const cat = await tool("studio");
  const again = cat.editions.find((e) => e.id === a.edition);
  assert.deepEqual([again.title, again.world], ["A again", north]);
}
async function agents() {
  const world = (await tool("create_world", { title: "Vale" })).world;
  const far = (await tool("create_world", { title: "Far" })).world;
  const m = await tool("start_manuscript", { title: "Vale one", world });
  const n = await tool("start_manuscript", { title: "Far one", world: far });
  const { edition } = m;
  const person = (title, scope, aliases = "") =>
    tool("write_reference", {
      page: { kind: "Character", title, scopes: [scope], profile: { aliases } },
    });
  const ibby = await person(
    "Ibby Sallow",
    "product=" + m.manuscript,
    "Miss Sallow; Ib",
  );
  const bad = (name, args, want) =>
    tool(name, args, true).then((x) => assert.match(x, want, name));

  // Speech stays with the people of this manuscript.
  await bad(
    "write_card",
    {
      edition: n.edition,
      expected: n.head,
      page: {
        kind: "Dialogue",
        title: "Leak",
        parts: [{ kind: "line", speaker: ibby.id, body: "Hello." }],
      },
    },
    /Ibby Sallow does not apply/,
  );
  // Mistakes are named instead of being ignored.
  await bad(
    "write_reference",
    { page: { kind: "Lore", title: "Lost", scopes: ["world=abc"] } },
    /no world with the ID abc/,
  );
  await bad("read_library", { editon: edition }, /unknown field .editon/);
  await bad(
    "write_card",
    { edition, expected: String(m.head), page: { kind: "Prose", title: "x" } },
    /expected i64/,
  );
  await bad("write_card", { edition, page: {} }, /missing field .expected/);
  await bad("define_kind", { name: "Lore" }, /already a kind/);
  await bad(
    "define_relationship",
    { name: "keeps", source: "Nope" },
    /Unknown kind Nope/,
  );
  const place = await tool("write_reference", {
    page: { kind: "Place", title: "Bridge", scopes: ["world=" + world] },
  });
  const linked = (verb) => ({
    page: {
      kind: "Faction",
      title: "Tellers",
      scopes: ["world=" + world],
      links: [{ verb, target: place.id }],
    },
  });
  await bad("write_reference", linked("located in"), /goes from Place/);
  await bad("write_reference", linked("sits on"), /Unknown relationship/);

  // Branches meet again: the last scene follows either answer.
  const card = (id) => ({ id, kind: "Scene", title: id });
  const text = (body) => [{ kind: "action", body }];
  const saved = await tool("arrange_storyboard", {
    edition,
    expected: m.head,
    pages: [
      {
        ...card("ask"),
        kind: "Choice",
        parts: [
          { kind: "option", body: "Tell them", cue: "tell=aloud" },
          { kind: "option", body: "Say nothing", cue: "tell=silent" },
        ],
      },
      { ...card("loud"), parts: text("She says it.") },
      { ...card("quiet"), parts: text("She does not.") },
      { ...card("after"), parts: text("The cart goes over.") },
    ],
    order: [
      { id: "p1", page: "ask" },
      { id: "p2", page: "loud", guard: "tell=aloud" },
      { id: "p3", page: "quiet", guard: "tell=silent" },
      { id: "p4", page: "after" },
    ],
  });
  const near = async (placement) => {
    const x = await tool("prepare_scene", { edition, placement });
    const list = (y = []) => y.map((c) => [c.page.title, c.only_if]);
    return [list(x.before), list(x.after)];
  };
  assert.deepEqual(await near("p4"), [
    [
      ["ask", undefined],
      ["loud", "tell=aloud"],
      ["quiet", "tell=silent"],
    ],
    [],
  ]);
  assert.deepEqual(await near("p2"), [
    [["ask", undefined]],
    [["after", undefined]],
  ]);
  const heard = await tool("read_experience", {
    edition,
    route: ["tell=silent"],
  });
  assert.deepEqual(
    heard.screens.map((x) => [x.placement, x.kind]),
    [
      ["p1", "Choice"],
      ["p3", "Scene"],
      ["p4", "Scene"],
    ],
  );
  assert.equal(heard.total, 3);
  assert.equal(heard.next, undefined);
  const paged = await tool("read_experience", {
    edition,
    route: ["tell=silent"],
    cursor: 0,
    limit: 1,
  });
  assert.equal(paged.screens.length, 1);
  assert.equal(paged.next, 1);
  assert.equal(paged.toc.length, 3);
  await bad(
    "read_experience",
    { edition, route: ["tell=banana"] },
    /tell=aloud, tell=silent/,
  );

  // A preview says so, and offers nothing to build on.
  const spoken = {
    edition,
    expected: saved.head,
    page: { kind: "Dialogue", title: "Bridge" },
    script: "@Miss Sallow: Mind the third plank.",
  };
  const preview = await tool("write_card", { ...spoken, preview: true });
  assert.equal(preview.preview, true);
  assert.equal(preview.head, undefined);
  assert.equal(
    (await tool("read_index", { edition })).edition.head,
    saved.head,
  );
  const said = await tool("write_card", spoken);
  // Other names work, and unused fields are left out.
  const credited = (
    await tool("prepare_scene", { edition, placement: said.placements[0].id })
  ).page.parts[0];
  assert.deepEqual(Object.keys(credited).sort(), [
    "body",
    "id",
    "kind",
    "speaker",
  ]);
  assert.equal(credited.speaker, ibby.id);
  await bad(
    "write_card",
    { ...spoken, expected: said.head, script: "@Nobody: Hm." },
    /called Nobody.*Ibby Sallow/,
  );

  // An agent can make an existing entry apply everywhere.
  await tool("write_reference", { page: { ...place, scopes: ["*"] } });
  assert(
    (await tool("read_library", { edition: n.edition })).some(
      (x) => x.id === place.id,
    ),
  );
  // A manuscript ID is enough to read, comment, edit and answer.
  const { manuscript } = m;
  await bad("read_story", { manuscript, within: "" }, /Supply within/);
  const bridge = await tool("read_story", {
    manuscript,
    within: said.placements[0].id,
  });
  assert.equal(bridge.edition, edition);
  assert.equal(bridge.cards[0].passages[0].speaker, "Ibby Sallow");
  assert.equal(bridge.cards[0].passages[0].text, "Mind the third plank.");
  const hits = await tool("search", { manuscript, query: "third plank" });
  assert.equal(hits.hits.length, 1);
  assert.equal(hits.hits[0].placement, said.placements[0].id);
  const whole = await tool("read_index", { manuscript });
  assert.equal(whole.edition.id, edition);
  const asked = await tool("comment_on_story", {
    manuscript,
    expected: whole.edition.head,
    body: "Which plank?",
  });
  const waiting = async () =>
    (await tool("studio")).manuscripts.find((x) => x.id === manuscript)
      .open_comments;
  assert.equal(await waiting(), 1);
  const everywhere = await tool("read_review_findings", { status: "open" });
  assert.equal(
    everywhere.find((f) => f.id === asked.finding).manuscript,
    manuscript,
  );
  assert.deepEqual(
    await tool("read_review_findings", { manuscript: n.manuscript }),
    [],
  );
  await tool("reply_to_finding", {
    manuscript,
    finding: asked.finding,
    last: asked.last,
    status: "resolved",
  });
  assert.equal(await waiting(), 0);
  assert.deepEqual(
    await tool("read_review_findings", { manuscript, status: "open" }),
    [],
  );
  await bad("read_index", {}, /Supply manuscript/);
  await bad("read_index", { manuscript: "no" }, /no manuscript/);
  await bad(
    "read_index",
    { manuscript, edition: n.edition },
    /another manuscript/,
  );
  await bad(
    "read_pages",
    { edition, ids: Array.from({ length: 26 }, (_, i) => "id-" + i) },
    /at most 25/,
  );
  // A frozen copy does not count as a working edition, a second draft does.
  const at = { manuscript, expected: whole.edition.head };
  await tool("freeze_milestone", { ...at, name: "Copy" });
  await tool("read_index", { manuscript });
  await tool("branch_edition", { ...at, name: "Alt" });
  await bad("read_index", { manuscript }, /2 working editions.*Alt/);
  await capabilities();
  console.log("Agent mistakes, branches, previews and sharing passed");
}
// What an agent can say, and how it finds out.
async function capabilities() {
  const bad = (name, args, want) =>
    tool(name, args, true).then((x) => assert.match(x, want, name));
  const { tools, ...rest } = await rpc("tools/list", {});
  assert.deepEqual(rest, {});
  const size = JSON.stringify(tools).length;
  assert(size < 27000, "every agent loads the tool list: " + size);
  for (const t of tools) {
    assert.equal(
      !!t.annotations?.readOnlyHint,
      /^(read_|studio|prepare_|compare_|review_|reference_|check_|follow_|export_|search$)/.test(
        t.name,
      ),
      t.name,
    );
  }
  const { instructions } = await rpc("initialize", {});
  for (const name of instructions.match(
    /\b(?:read|write|revise|arrange|prepare|reply)_\w+/g,
  ))
    assert(
      tools.some((t) => t.name === name),
      name,
    );
  const { manual } = await tool("read_manual");
  for (const name of manual.match(/`[a-z]+_[a-z_]+`/g))
    if (
      !/folder_types|shared_from|reference_version|use_when|only_if|part_id|page_id/.test(
        name,
      )
    )
      assert(
        tools.some((t) => "`" + t.name + "`" === name),
        "the manual names " + name,
      );
  assert.match(
    (await tool("read_manual", { topic: "conditions" })).manual,
    /tram=ari/,
  );
  await bad("read_manual", { topic: "zebra" }, /Its sections: .*endings/);

  const vale = (await tool("create_world", { title: "Glass" })).world;
  const far = (await tool("create_world", { title: "Other" })).world;
  const m = await tool("start_manuscript", { title: "Train", world: vale });
  const { edition, manuscript, head } = m;
  await bad(
    "write_card",
    { edition, expected: 0, page: { kind: "Scene", title: "x" } },
    /expected is 0/,
  );

  // Entries saved together link in any order, even to each other.
  const scopes = ["product=" + manuscript];
  const pages = [
    {
      id: "g-pip",
      kind: "Character",
      title: "Pip",
      scopes,
      links: [{ verb: "lives in", target: "g-town" }],
    },
    {
      id: "g-town",
      kind: "Place",
      title: "Town",
      scopes,
      parts: [{ kind: "paragraph", body: "Radio pips.", refs: ["g-pip"] }],
    },
    {
      id: "g-sela",
      kind: "Character",
      title: "Sela",
      scopes,
      synopsis: "Wants the pips.",
    },
  ];
  const trial = await tool("write_reference", { pages, preview: true });
  assert.equal(trial.entries[0].version, undefined);
  const { entries } = await tool("write_reference", { pages });
  assert.deepEqual(
    entries.map((x) => x.id),
    ["g-pip", "g-town", "g-sela"],
  );
  await bad("write_reference", { pages, page: pages[0] }, /page for one/);
  const find = async (args) =>
    (await tool("read_library", { edition, ...args })).map((x) => x.title);
  assert.deepEqual(await find({ query: "Pip" }), ["Pip"]);
  assert(!(await find({ kind: "character" })).includes("Town"));
  const [listed] = await tool("read_library", {
    edition,
    query: "Town",
  });
  assert.equal(listed.parts, undefined);
  assert.equal(listed.stats.parts, 1);
  const abroad = (verb) =>
    tool("write_reference", {
      page: {
        kind: "Lore",
        title: "Echo of " + verb,
        scopes: ["world=" + far],
        links: [{ verb, target: "g-town" }],
      },
    });
  assert.match((await abroad("about")).warnings[0], /Town.*another world/);
  assert.equal((await abroad("inspired by")).warnings, undefined);

  // Mistakes say which passage, in which card.
  const broken = (part, want, kind = "Scene") =>
    bad(
      "write_card",
      { edition, expected: head, page: { kind, title: "Yard", parts: [part] } },
      want,
    );
  await broken(
    { kind: "action", body: "x", guard: "a==1" },
    /Passage 1 \(action\) in Yard has the condition "a==1"/,
  );
  await broken({ kind: "image", crop: [90, 0, 20, 5] }, /Yard has the crop/);
  await broken(
    { kind: "line", body: "x", speaker: "ghost" },
    /no library entry ghost.*passage 1 \(line\) in Yard/,
  );
  await broken({ kind: "action", body: "x" }, /Use one of: .*Scene/, "Sceen");

  // Characters, scenes and plans are checked and saved in one step.
  const text = (body, guard = "", more = {}) => ({
    kind: "action",
    body,
    guard,
    ...more,
  });
  const card = (id, parts, kind = "Scene") => ({ id, kind, title: id, parts });
  const story = {
    edition,
    expected: head,
    references: [{ id: "g-ari", kind: "Character", title: "Ari", scopes }],
    pages: [
      card("act", [], "Sequence"),
      card(
        "tram",
        ["ari", "nera", "mora"].map((x) => ({
          kind: "option",
          body: "Take " + x,
          caption: x + " will remember",
          cue: "tram=" + x,
        })),
        "Choice",
      ),
      card(
        "aid",
        [
          { kind: "objective", body: "Hold the door" },
          {
            kind: "optional",
            body: "Save the medic",
            caption: "Costs a turn",
            cue: "medic=saved",
          },
        ],
        "Mission",
      ),
      card("sum", [
        {
          kind: "outcome",
          body: "secret stays",
          cue: "renn=stays",
          guard: "tram=ari|medic=saved",
        },
        { kind: "outcome", body: "secret goes", cue: "renn=goes" },
      ]),
      card("end", [
        text("Renn waves.", "renn=stays"),
        text("An empty chair.", "renn=goes"),
        text("Shared seat.", "tram=ari|nera"),
        text("No medic.", "!medic=saved"),
        { kind: "line", body: "Well.", speaker: "g-ari" },
        text("Never.", "tram=arri zz=1"),
      ]),
      card(
        "arc",
        [{ kind: "beat", body: "Turn", destination: "o-end" }],
        "Arc",
      ),
      card(
        "play",
        [
          { id: "s1", kind: "screen" },
          { kind: "slot", destination: "o-aid" },
          { id: "s2", kind: "screen" },
          { kind: "slot", destination: "o-end" },
        ],
        "Experience",
      ),
    ],
    order: [
      { id: "o-act", page: "act" },
      { id: "o-tram", page: "tram", parent: "o-act" },
      { id: "o-aid", page: "aid", parent: "o-act" },
      { id: "o-sum", page: "sum" },
      { id: "o-end", page: "end" },
    ],
  };
  const dry = await tool("arrange_storyboard", { ...story, preview: true });
  assert.equal(dry.references[0].version, undefined);
  assert(!(await find({})).includes("Ari"), "a preview saves no entries");
  const saved = await tool("arrange_storyboard", story);
  assert.equal(saved.warnings.length, 2);
  assert.match(saved.warnings[0], /tram is only ever ari, mora, nera/);
  assert.match(saved.warnings[1], /Passage 6.*sets zz/);
  assert.equal(saved.placements.length, 5);
  const told = async (route, more = {}) =>
    (
      await tool("read_experience", { edition, route, ...more })
    ).screens.flatMap((x) => x.passages.map((p) => p.text));
  const ending = (route) => told(route, { within: "o-end" });
  assert.deepEqual(await ending(["tram=ari"]), [
    "Renn waves.",
    "Shared seat.",
    "No medic.",
    "Well.",
  ]);
  assert.deepEqual(await ending(["tram=mora", "medic=saved"]), [
    "Renn waves.",
    "Well.",
  ]);
  assert.deepEqual(await ending(["tram=nera"]), [
    "An empty chair.",
    "Shared seat.",
    "No medic.",
    "Well.",
  ]);
  assert.deepEqual(await ending(["tram=nera", "renn=stays"]), [
    "Renn waves.",
    "Shared seat.",
    "No medic.",
    "Well.",
  ]);
  const seen = await tool("read_experience", {
    edition,
    route: ["medic=saved"],
  });
  assert.doesNotMatch(JSON.stringify(seen), /secret/);
  assert.equal(seen.screens[0].passages[0].caption, "ari will remember");
  assert.equal(seen.screens[1].passages[1].chosen, true);
  assert.equal(seen.screens[1].passages[1].sets, "medic=saved");
  const plan = { edition, experience: "play" };
  const screens = async (more) =>
    (await tool("read_experience", { ...plan, ...more })).screens.map(
      (x) => x.screen,
    );
  assert.deepEqual(await screens({ screen: "s2" }), ["s1", "s2"]);
  assert.deepEqual(await screens({ within: "s2" }), ["s2"]);

  // One act at a time, never mistaken for the whole order.
  const act = await tool("read_index", { edition, within: "o-act" });
  assert.equal(act.order, undefined);
  assert.deepEqual(
    act.placements.map((x) => x.id),
    ["o-act", "o-tram", "o-aid"],
  );
  assert.deepEqual(
    act.plans.map((x) => x.id),
    ["play"],
  );
  const part = await tool("read_index", { edition, within: "o-end" });
  assert.equal(part.order, undefined);
  assert.deepEqual(
    part.library.map((x) => x.id),
    ["g-ari"],
  );
  assert.equal(part.pages[0].parts, undefined);
  const written = await tool("read_story", { edition, within: "o-act" });
  assert.equal(written.cards.length, 3);
  assert.equal(written.cards[2].passages[1].sets, "medic=saved");

  // Reachable entries are visible, and retain their own explicit scopes.
  await tool("write_reference", {
    page: {
      ...pages[0],
      version: entries[0].version,
      scopes: ["world=" + vale],
    },
  });
  const shared = (await tool("read_world", { world: vale })).library;
  const local = shared
    .filter((x) => ["g-pip", "g-town"].includes(x.id))
    .sort((a, b) => a.title.localeCompare(b.title));
  assert.deepEqual(local.map((x) => x.title).sort(), ["Pip", "Town"]);
  assert.deepEqual(local[0].scopes, ["world=" + vale]);
  const third = (await tool("create_world", { title: "Apart" })).world;
  assert(
    !(await tool("read_world", { world: third })).library.some(
      (x) => x.title === "Pip",
    ),
  );
  assert.deepEqual(local[1].scopes, scopes);
}
async function composition() {
  const draft = await tool("start_manuscript", {
    title: "Pilot training",
    world: (await tool("create_world", { title: "Docks" })).world,
  });
  const { edition, manuscript: product } = draft;
  const other = await tool("start_manuscript", {
    title: "Second product",
    world: (await tool("create_world", { title: "Elsewhere" })).world,
  });
  const scopes = ["product=" + product];
  const location = await tool("write_reference", {
    page: { kind: "Place", title: "West Dock", scopes },
  });
  const mara = await tool("write_reference", {
    page: {
      kind: "Character",
      title: "Mara",
      scopes,
      links: [{ verb: "lives in", target: location.id }],
    },
  });
  const pages = [
    {
      id: "intro",
      kind: "Scene",
      title: "Only the editor knows",
      parts: [
        { id: "speech", kind: "line", speaker: mara.id, body: "Hang on." },
        { id: "answer", kind: "action", body: "The cable snaps." },
        { kind: "note", body: "unseen note" },
      ],
    },
    {
      id: "ui",
      kind: "Interface",
      title: "Menu",
      parts: [
        {
          id: "unlock",
          kind: "interface",
          body: "Round two unlocks West Dock",
        },
        { id: "late", kind: "interface", body: "unseen level" },
      ],
    },
    {
      id: "lesson",
      kind: "Mission",
      title: "Training",
      parts: [
        { kind: "screen", body: "Staging" },
        { kind: "slot", destination: "start" },
        { kind: "objective", body: "Catch the rope." },
        { kind: "screen", guard: "result=success", body: "Aftermath" },
        { kind: "success", body: "Made it." },
        { kind: "failure", guard: "result=failure", body: "unseen failure" },
      ],
    },
    {
      id: "accident",
      kind: "Event",
      title: "Dock breaks",
      parts: [{ kind: "beat", cue: "yesterday", body: "unseen cause" }],
    },
    {
      id: "arc",
      kind: "Arc",
      title: "Trust",
      parts: [
        {
          kind: "beat",
          destination: "start",
          passages: ["speech"],
          event: "accident",
        },
        { kind: "beat", destination: "mission" },
      ],
    },
    {
      id: "thread",
      kind: "Thread",
      title: "Tension",
      parts: [{ kind: "beat", event: "accident" }],
    },
    {
      id: "game",
      kind: "Experience",
      title: "First play",
      parts: [
        { id: "one", kind: "screen", body: "unseen metadata" },
        { kind: "slot", destination: "mission" },
        { kind: "slot", destination: "menu", passages: ["unlock"] },
        { id: "two", kind: "screen", guard: "result=success" },
        { kind: "slot", destination: "menu", passages: ["late"] },
      ],
    },
  ];
  const order = [
    { id: "start", page: "intro" },
    { id: "menu", page: "ui" },
    { id: "mission", page: "lesson" },
  ];
  const saved = await tool("arrange_storyboard", {
    edition,
    expected: draft.head,
    pages,
    order,
  });
  const scope = { edition, experience: "game", screen: "one" };
  const blind = await tool("read_experience", scope);
  const screening = await tool("start_reading", {
    edition,
    experience: "game",
    route: ["result=success"],
  });
  assert.deepEqual(screening.stops, ["one", "two"]);
  const first = await tool("continue_reading", { reading: screening.reading });
  assert.deepEqual(
    first.story[0].passages,
    (await tool("read_experience", { ...scope, route: ["result=success"] }))
      .screens[0].passages,
  );
  assert.doesNotMatch(JSON.stringify(first.story), /unseen|Only the editor/);
  assert.match(
    await tool(
      "start_reading",
      { edition, experience: "game", stops: ["two", "one"] },
      true,
    ),
    /screen stops/,
  );
  assert.deepEqual(
    blind.screens[0].passages.map((p) => p.text),
    [
      "Hang on.",
      "The cable snaps.",
      "Catch the rope.",
      "Round two unlocks West Dock",
    ],
  );
  assert.doesNotMatch(JSON.stringify(blind), /unseen|Made it|Only the editor/);
  assert.equal(
    (
      await tool("read_experience", {
        ...scope,
        route: ["result=success"],
        screen: "two",
      })
    ).screens.length,
    2,
  );
  assert.match(
    await tool("read_experience", { ...scope, screen: "two" }, true),
    /route/,
  );
  assert.equal((await tool("read_index", { edition })).pages.length, 3);
  const allPlans = await tool("read_plans", { edition });
  assert.equal(
    allPlans.find((x) => x.id === "arc").steps[0].writing,
    undefined,
  );
  const [arc] = await tool("read_plans", { edition, id: "arc" });
  assert.equal(arc.steps[1].intervening_cards, 1);
  assert(arc.steps[0].intersections.some((p) => p.id === "thread"));
  assert(arc.steps[0].writing.length > 0);
  const locked = await tool("freeze_milestone", {
    edition,
    expected: saved.head,
    name: "Before",
  });
  const update = await tool("revise_passage", {
    edition,
    expected: saved.head,
    page_id: "intro",
    part: { ...pages[0].parts[0], body: "Hold fast." },
  });
  assert.equal(
    (await tool("read_experience", scope)).screens[0].passages[0].text,
    "Hold fast.",
  );
  assert.deepEqual(
    await tool("read_experience", { ...scope, edition: locked.edition }),
    blind,
  );
  const compare = await tool("compare_exchange", {
    edition,
    page_id: "intro",
    other: locked.edition,
    part_id: "speech",
    through: "answer",
  });
  assert.equal(compare.before.parts[0].body, "Hang on.");
  assert.equal(compare.after.parts.length, 2);
  assert.match(
    await tool(
      "arrange_storyboard",
      { edition, expected: update.head, order: order.slice(1) },
      true,
    ),
    /Relink/,
  );
  const spare = await tool("write_reference", {
    page: { kind: "Character", title: "Spare", scopes },
  });
  const spoken = await tool("write_card", {
    edition,
    expected: update.head,
    page: { title: "Last word", kind: "Dialogue" },
    script: "@Spare: Still here.",
  });
  const kept = await tool("freeze_milestone", {
    edition,
    expected: spoken.head,
    name: "With Spare",
  });
  await tool("write_reference", { page: { ...spare, removed: true } });
  assert.match(
    await tool("write_reference", { page: { ...spare, title: "Old" } }, true),
    /changed/,
  );
  const names = async (id) =>
    (await tool("read_library", { edition: id })).map((x) => x.title);
  assert(!(await names(edition)).includes("Spare"));
  assert((await names(kept.edition)).includes("Spare"));
  assert.match(
    JSON.stringify(
      await tool("read_experience", {
        edition,
        within: spoken.placements[0].id,
      }),
    ),
    /Spare/,
  );
  // The story that still names a deleted character can go on being edited.
  await tool("revise_passage", {
    edition,
    expected: spoken.head,
    page_id: "intro",
    part: { ...pages[0].parts[0], body: "Hold on." },
  });
  await tool("write_reference", { page: { ...mara, scopes: ["*"] } });
  assert(
    (await tool("read_library", { edition: other.edition })).some(
      (x) => x.id === mara.id,
    ),
  );
  assert.deepEqual(
    (await tool("read_character", { edition: locked.edition, id: mara.id }))
      .entry.scopes,
    scopes,
  );
  console.log(
    "Story links, composed screens, mission outcomes, frozen exchanges and explicit sharing passed",
  );
}

async function formats() {
  assert.equal((await tool("studio")).formats, undefined);
  const all = await tool("read_page_kinds");
  for (const { kind, description, layout } of all) {
    assert(description || layout, kind);
    const { variants, format } = await tool("read_page_kinds", { kind });
    const { parts } = format;
    assert.deepEqual(
      (variants?.oneOf ?? []).map((v) => v.properties.kind.const).sort(),
      parts.sort(),
      kind,
    );
  }
  const { edition, head, manuscript } = await tool("start_manuscript", {
    title: "Briefings",
    world: (await tool("create_world", { title: "At sea" })).world,
  });
  const made = await tool("write_card", {
    edition,
    expected: head,
    page: { id: "plan", kind: "Arc", title: "Plan" },
  });
  const save = {
    edition,
    expected: made.head,
    remove_plans: ["plan"],
    references: [
      {
        kind: "Character",
        id: "speaker",
        title: "Ari",
        scopes: ["product=" + manuscript],
      },
    ],
    pages: [
      {
        kind: "Mission briefing",
        id: "intro",
        title: "Arrival",
        parts: [{ kind: "objective", body: "Find the dock." }],
      },
      {
        kind: "Interlude",
        id: "rest",
        title: "At sea",
        parts: [{ kind: "line", speaker: "speaker", body: "I see it." }],
      },
    ],
    order: [
      { page: "intro", id: "before" },
      { page: "rest", id: "after" },
    ],
  };
  const wrong = structuredClone(save);
  wrong.pages[0].parts = save.pages[1].parts;
  assert.match(
    await tool("arrange_storyboard", wrong, true),
    /Mission briefing accepts/,
  );
  const before = await tool("read_index", { edition });
  assert.equal(before.edition.head, made.head);
  assert.equal(before.plans[0].id, "plan");
  assert(!before.library.some((p) => p.id === "speaker"));
  const saved = await tool("arrange_storyboard", save);
  assert.equal(saved.references[0].id, "speaker");
  const after = await tool("read_index", { edition });
  assert.deepEqual(after.pages.map((p) => p.id).sort(), ["intro", "rest"]);
  assert(after.library.some((p) => p.id === "speaker"));
}

async function facts() {
  const { world } = await tool("create_world", { title: "Facts" });
  const { edition, manuscript, head } = await tool("start_manuscript", {
    title: "The bell",
    world,
  });
  const scopes = ["product=" + manuscript];
  const card = (id, parts, extra = {}) => ({
    id,
    kind: "Scene",
    title: "Card " + id,
    synopsis: "secret synopsis",
    parts,
    ...extra,
  });
  const beat = (id, role, destination, extra = {}) => ({
    id,
    kind: "beat",
    body: "secret beat",
    role,
    question: "Who rang the bell?",
    destination,
    ...extra,
  });
  const order = ["f1", "f2", "f3", "f4"].map((id) => ({
    id,
    page: id,
    guard: id === "f3" ? "door=open" : "",
  }));
  const pages = [
    card(
      "f1",
      [
        { kind: "line", speaker: "ann", body: "The bell rang twice." },
        { id: "o1", kind: "option", body: "Open it", cue: "door=open" },
        { id: "o2", kind: "option", body: "Leave it", cue: "door=shut" },
        { id: "g", kind: "action", body: "Rust.", guard: "door=stuck" },
      ],
      { purpose: { change: "secret change" } },
    ),
    card("f2", [
      { kind: "option", body: "Tea", cue: "cup=tea" },
      { kind: "option", body: "Coffee", cue: "cup=coffee" },
    ]),
    card("f3", [
      { id: "rope", kind: "action", body: "A child holds the rope." },
    ]),
    card("f4", [{ kind: "line", speaker: "ann", body: "Then we go down." }]),
    {
      id: "ft",
      kind: "Thread",
      title: "The bell",
      parts: [
        beat("b1", "raises", "f1"),
        beat("b2", "answers", "f3", { passages: ["rope"] }),
        beat("b3", "needs", "f4"),
        beat("b4", "answers", "f3", { learner: "ann" }),
      ],
    },
  ];
  const references = [{ id: "ann", kind: "Character", title: "Ann", scopes }];
  const save = { edition, expected: head, order, pages, references };
  const wrong = structuredClone(pages);
  delete wrong[4].parts[0].question;
  assert.match(
    await tool("arrange_storyboard", { ...save, pages: wrong }, true),
    /needs both a role/,
  );
  await tool("arrange_storyboard", save);
  const report = await tool("check_story", { edition });
  assert.equal(report.routes.played, 4);
  assert.equal(report.routes.every, true);
  assert.deepEqual(
    report.never_reached.map((x) => x.part),
    ["g"],
  );
  assert.deepEqual(
    report.choices.map((x) => x.choice),
    ["cup"],
  );
  assert.deepEqual(
    report.questions[0].problems.map((x) => [x.title, x.routes]),
    [
      ["Card f4", "2 of 4"],
      [undefined, "2 of 4"],
    ],
  );
  assert.equal(report.characters[0].longest_silence.cards, 2);
  assert.deepEqual(report.questions[0].answered[0].words, [
    "A child holds the rope.",
  ]);
  const effects = await tool("follow_choice", { edition, choice: "door" });
  assert.deepEqual(
    effects.answers.map((a) => a.changes?.map((c) => c.placement)),
    [["f3"], undefined],
  );
  const scene = await tool("prepare_scene", { edition, placement: "f4" });
  assert.deepEqual(
    scene.knowledge.map((k) => [k.who, k.state]),
    [
      ["audience", "answered or open"],
      ["Ann", "answered or unknown"],
    ],
  );
  assert.doesNotMatch(
    JSON.stringify(await tool("read_experience", { edition })),
    /secret change/,
  );

  // A reader gets one part at a time, and only the tools for reading it.
  const { reading, connect, stops } = await tool("start_reading", {
    edition,
    route: ["door=open", "cup=tea"],
    stops: ["f1", "f4"],
  });
  assert.deepEqual(stops, ["f1", "f4"]);
  assert.match(
    await tool("start_reading", { edition, stops: ["f4", "f1"] }, true),
    /story order/,
  );
  const reader = async (name, args) => {
    const v = await call(connect, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    });
    return [!!v.result.isError, v.result.content[0].text];
  };
  const listed = await call(connect, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
  });
  assert.deepEqual(
    listed.result.tools.map((t) => t.name),
    ["continue_reading", "read_art"],
  );
  assert((await reader("read_story", { edition, within: "f1" }))[0]);
  assert((await reader("continue_reading", { reading: "other" }))[0]);
  const [, one] = await reader("continue_reading", { reading });
  assert.match(one, /rang twice/);
  assert.doesNotMatch(one, /secret|child|go down|Card f/);
  // Asking again without notes gives the same part.
  assert.equal((await reader("continue_reading", { reading }))[1], one);
  assert((await reader("continue_reading", { reading, happening: "A" }))[0]);
  const notes = {
    reading,
    happening: "A bell rang.",
    wondering: "Who rang it?",
    expecting: "A ghost. Low.",
  };
  const [, two] = await reader("continue_reading", notes);
  assert.match(two, /child[^]*go down/);
  assert.doesNotMatch(two, /rang twice/);
  assert.match((await reader("continue_reading", notes))[1], /"done":true/);
  assert((await reader("continue_reading", notes))[0]);
  const [record] = await tool("read_readings", { edition });
  assert.equal(record.done, true);
  assert.deepEqual(record.stops[0].planned_questions, ["Who rang the bell?"]);
  assert.equal(record.stops[1].planned_questions, undefined);
  assert.equal(record.stops[0].notes.wondering, "Who rang it?");

  // Rewriting a line lets go of the beat that pointed at it, and says so.
  const now = await tool("read_index", { edition });
  const current = async (id) =>
    (await tool("read_pages", { edition, ids: [id] })).pages[0];
  const f3 = await current("f3");
  const redraft = await tool("write_card", {
    edition,
    expected: now.edition.head,
    page: { ...f3, parts: [] },
    script: "A boy lets go of the rope.",
  });
  assert.equal(redraft.pages[0].passages.length, 1);
  assert.match(redraft.warnings[0], /Beat 2 in The bell no longer links/);
  const thread = await current("ft");
  assert.equal(thread.parts[1].destination, "f3");
  assert.equal(thread.parts[1].passages, undefined);
  // A plan that is itself saved with a wrong link is still refused.
  thread.parts[1].passages = ["gone"];
  assert.match(
    await tool(
      "arrange_storyboard",
      { edition, expected: redraft.head, pages: [thread] },
      true,
    ),
    /Relink the selected passages/,
  );
  // A scene can link the beats it shows while it is saved.
  const again = {
    edition,
    expected: redraft.head,
    page: { ...(await current("f3")), parts: [] },
    script: "Rain on the roof.\n\nThe girl had *rung* it. Rain again.",
  };
  const link = (beats) => tool("write_card", { ...again, beats }, true);
  assert.match(await link([{ beat: "b2", words: "rain" }]), /^.*2 passages/);
  assert.match(await link([{ beat: "zz", words: "girl" }]), /0 plans/);
  const linked = await tool("write_card", {
    ...again,
    beats: [{ beat: "b2", words: "the girl  had" }],
  });
  assert.deepEqual(
    linked.plans.map((x) => x.id),
    ["ft"],
  );
  assert.equal(linked.warnings, undefined);
  assert.deepEqual((await current("ft")).parts[1].passages, [
    linked.pages[0].passages[1].id,
  ]);
  // Removing an answer warns about the card elsewhere that needs it.
  const f1 = await current("f1");
  const broken = await tool("write_card", {
    edition,
    expected: linked.head,
    page: { ...f1, parts: f1.parts.filter((b) => b.id !== "o1") },
  });
  assert(
    broken.warnings.some((w) => /^Card f3 depends on door=open/.test(w)),
    broken.warnings.join(),
  );
  console.log("Story check, knowledge, choices and blind readings passed");
}
async function flexible() {
  const { edition, head } = await tool("start_manuscript", {
    title: "Concert",
    world: (await tool("create_world", { title: "Festival" })).world,
  });
  const kind = "Ticket stub";
  const defined = await tool("define_page_kind", {
    name: kind,
    fields: ["Seat"],
  });
  assert.equal(defined.layout, "Generic");
  const { format } = await tool("read_page_kinds", { kind });
  assert.deepEqual(format.fields, ["Seat"]);
  assert.match(
    await tool("define_page_kind", { name: "Paper", layout: "Typo" }, true),
    /layout/,
  );
  const page = {
    id: "ticket",
    title: "Stub",
    kind,
    fields: { Seat: "West" },
    parts: [
      { kind: "paragraph", body: "A faded ticket." },
      { kind: "note", body: "A hidden note." },
    ],
  };
  const start = { edition, expected: head };
  assert.match(
    await tool("write_card", { ...start, page, mode: "unordered" }, true),
    /parent/,
  );
  assert.match(
    await tool(
      "write_card",
      { ...start, page: { ...page, fields: { Row: "B" } } },
      true,
    ),
    /no field/,
  );
  const order = [
    { id: "hall", page: "gallery" },
    { id: "intro", parent: "hall", page: "entry" },
    { id: "other", page: "exit" },
    {
      id: "stub",
      page: "ticket",
      parent: "hall",
      mode: "unordered",
      guard: "power=on",
    },
  ];
  const saved = await tool("arrange_storyboard", {
    ...start,
    order,
    pages: [
      { id: "gallery", kind: "Sequence", title: "First floor" },
      {
        id: "entry",
        kind: "Gallery intro",
        title: "Hall",
        parts: [{ kind: "paragraph", body: "Come inside." }],
      },
      {
        id: "exit",
        kind: "Ending",
        title: "Exit",
        parts: [{ kind: "paragraph", body: "Goodbye." }],
      },
      page,
    ],
  });
  const loose = await tool("write_card", {
    edition,
    expected: saved.head,
    mode: "unplaced",
    page: {
      kind: "Magazine",
      parts: [
        {
          kind: "image",
          alt: "A blue circle",
          body: "Private art brief",
          caption: "The emblem",
        },
      ],
      title: "Next issue",
      fields: { Publication: "The Times" },
    },
  });
  const route = { edition, route: ["power=on"] };
  const story = await tool("read_story", { edition, within: "hall" });
  assert.equal(story.discoveries.length, 1);
  const context = await tool("prepare_scene", { edition, placement: "stub" });
  assert.equal(context.placement.parent, "hall");
  assert(!context.before && !context.after);
  const idxFlex = await tool("read_index", { edition });
  assert.equal(idxFlex.order.filter((o) => o.mode === "unplaced").length, 1);
  assert.deepEqual(
    (await tool("read_experience", route)).screens.map((s) => s.placement),
    ["intro", "other"],
  );
  assert.deepEqual(await tool("read_discoveries", { edition }), []);
  assert.deepEqual(
    await tool("read_discoveries", { ...route, within: "other" }),
    [],
  );
  const finds = await tool("read_discoveries", { ...route, within: "hall" });
  assert.deepEqual(
    finds[0].passages.map((x) => x.text),
    ["West", "A faded ticket."],
  );
  assert.deepEqual(
    await tool("read_journal", { ...route, placement: "intro" }),
    [],
  );
  assert.deepEqual(
    await tool("read_journal", {
      ...route,
      placement: "intro",
      found: ["stub"],
    }),
    finds,
  );
  assert.match(
    await tool(
      "read_journal",
      { edition, placement: "intro", found: ["stub"] },
      true,
    ),
    /unavailable/,
  );
  await tool("arrange_storyboard", {
    edition,
    expected: loose.head,
    order: [
      ...order,
      { ...loose.placements[0], mode: "unordered", parent: "other" },
    ],
  });
  assert.equal(
    (await tool("read_discoveries", { ...route, within: "other" }))[0]
      .placement,
    loose.placements[0].id,
  );
  assert.match(
    await tool(
      "read_journal",
      { ...route, placement: "intro", found: [loose.placements[0].id] },
      true,
    ),
    /unavailable/,
  );
  const magazine = (
    await tool("read_discoveries", { ...route, within: "other" })
  )[0];
  assert.equal(magazine.passages.at(-1).alt, "A blue circle");
  assert.doesNotMatch(JSON.stringify(magazine), /Private art brief/);
  console.log("Custom pages, discoveries and journal passed");
}
async function gameplay() {
  const world = (await agent("create_world", { title: "Frontier" })).world;
  const { edition, manuscript, head } = await agent("start_manuscript", {
    title: "Tactics",
    world,
  });
  await agent("define_kind", { name: "Enemy" });
  const typed = await agent("define_folder_type", {
    edition,
    expected: head,
    name: "Level",
    fields: ["Location"],
    stages: [
      { id: "gameplay", display: "Gameplay", kinds: ["Gameplay"] },
      { id: "opening", display: "Opening", kinds: ["Scene"] },
      { id: "mission", display: "Mission", kinds: ["Mission"] },
      { id: "choice", display: "Choice", kinds: ["Choice"] },
    ],
  });
  // Create an Enemy, a Level with Opening + Mission + Choice (leaving Gameplay empty first),
  // plus a second Level whose Gameplay card links to the Enemy in the same save.
  const first = await agent("arrange_storyboard", {
    edition,
    expected: typed.head,
    references: [
      {
        id: "e-raider",
        kind: "Enemy",
        title: "Raider",
        scopes: ["product=" + manuscript],
        parts: [{ kind: "paragraph", body: "Marks targets on hit." }],
      },
    ],
    pages: [
      {
        id: "l1",
        kind: "Level",
        title: "Market dock",
        fields: { Location: "West quay" },
      },
      {
        id: "open1",
        kind: "Scene",
        parts: [{ kind: "action", body: "Alarm bells ring along the quay." }],
      },
      {
        id: "mis1",
        kind: "Mission",
        parts: [
          {
            kind: "objective",
            body: "Lift the gate",
            game: { key: "gate" },
          },
        ],
      },
      {
        id: "ch1",
        kind: "Choice",
        parts: [
          { kind: "option", body: "Warn the crew", cue: "warn=yes" },
          { kind: "option", body: "Stay silent", cue: "warn=no" },
        ],
      },
      {
        id: "l2",
        kind: "Level",
        title: "Bridge",
        fields: { Location: "High span" },
      },
      {
        id: "gp2",
        kind: "Gameplay",
        parts: [
          { kind: "unit", target: "e-raider", count: 1, role: "Scout" },
          {
            kind: "requirement",
            cue: "Effect",
            guard: "warn=yes",
            body: "Crew starts in cover.",
          },
        ],
      },
      {
        id: "open2",
        kind: "Scene",
        parts: [{ kind: "action", body: "Fog covers the span." }],
      },
    ],
    order: [
      { id: "lvl-1", page: "l1" },
      { id: "lvl-1-open", page: "open1", parent: "lvl-1", stage: "opening" },
      { id: "lvl-1-mis", page: "mis1", parent: "lvl-1", stage: "mission" },
      { id: "lvl-1-ch", page: "ch1", parent: "lvl-1", stage: "choice" },
      { id: "lvl-2", page: "l2" },
      { id: "lvl-2-gp", page: "gp2", parent: "lvl-2", stage: "gameplay" },
      { id: "lvl-2-open", page: "open2", parent: "lvl-2", stage: "opening" },
    ],
  });
  const l1 = first.named["lvl-1"];
  const l1Open = first.named["lvl-1-open"];
  const l1Mis = first.named["lvl-1-mis"];
  const l2Open = first.named["lvl-2-open"];
  const raider = first.named["e-raider"];

  // Missing Gameplay stage is reported in gaps.
  const sbBefore = await agent("read_index", { edition });
  assert.deepEqual(sbBefore.gaps[l1], ["gameplay"]);

  // Fill Gameplay stage in level 1.
  const gp1 = await agent("write_card", {
    edition,
    expected: first.head,
    parent: l1,
    stage: "gameplay",
    page: {
      synopsis: "First combat encounter.",
      parts: [
        {
          kind: "requirement",
          cue: "Combat",
          body: "Yes — two raiders block the market dock.",
        },
        {
          kind: "unit",
          target: raider,
          count: 2,
          role: "Initial",
          body: "Hold the upper crossing",
        },
        { kind: "requirement", cue: "Deadline", body: "7 rounds on Standard." },
      ],
    },
  });
  const gp1Id = gp1.placements[0].id;

  // read_index surfaces Gameplay items and author_only at a glance.
  const sb = await agent("read_index", { edition });
  const gpMeta = sb.pages.find((p) => p.id === gp1.pages[0].id);
  assert.equal(gpMeta.author_only, true);
  assert(
    gpMeta.stats.gameplay.some((x) => x.includes("2x Raider (Initial)")),
    JSON.stringify(gpMeta.stats.gameplay),
  );
  assert(
    gpMeta.stats.gameplay.some((x) => x.includes("Deadline: 7 rounds")),
    JSON.stringify(gpMeta.stats.gameplay),
  );

  // prepare_scene on sibling Opening card automatically surfaces folder, Gameplay card and Raider dossier.
  const ctx = await agent("prepare_scene", { edition, placement: l1Open });
  assert.equal(ctx.folder.title, "Market dock");
  assert.equal(ctx.folder.fields.Location, "West quay");
  assert.equal(ctx.gameplay.length, 1);
  assert.equal(ctx.gameplay[0].placement, gp1Id);
  assert(
    ctx.references.some((r) => r.id === raider),
    "Raider enemy entry should be surfaced automatically",
  );
  assert(!ctx.before, "Gameplay card should not appear as a story neighbor");

  // Level 2's Gameplay card linked e-raider in the same save and surfaces on l2Open.
  const ctx2 = await agent("prepare_scene", { edition, placement: l2Open });
  assert.equal(ctx2.gameplay.length, 1);
  assert.equal(ctx2.gameplay[0].page.parts[0].target, raider);
  assert(ctx2.references.some((r) => r.id === raider));

  // read_world_entry on the Enemy shows both Gameplay appearances.
  const entry = await agent("read_world_entry", { edition, id: raider });
  assert.equal(entry.appearances.length, 2);
  assert.equal(entry.appearances[0].mentions[0].count, 2);

  // read_story marks Gameplay author_only, while read_experience, blind reading, and .yarn exclude it.
  const story = await agent("read_story", { edition, within: l1 });
  const gpStory = story.cards.find((c) => c.placement === gp1Id);
  assert.equal(gpStory.author_only, true);
  assert.equal(gpStory.passages[1].target_name, "Raider");

  const exp = await agent("read_experience", { edition });
  assert(!exp.screens.some((x) => x.placement === gp1Id));
  assert.doesNotMatch(JSON.stringify(exp), /7 rounds|two raiders/);

  const blind = await agent("start_reading", { edition });
  const step1 = await agent("continue_reading", { reading: blind.reading });
  assert.doesNotMatch(JSON.stringify(step1), /7 rounds|two raiders/);

  // follow_choice and check_story see choice -> Gameplay effect without flagging warn as unused.
  const checked = await agent("check_story", { edition });
  assert.equal(checked.choices, undefined);
  const followed = await agent("follow_choice", { edition, choice: "warn" });
  assert.equal(
    followed.answers[0].changes[0].text,
    "Effect: Crew starts in cover.",
  );

  // Experience slots refuse Gameplay cards, and .yarn export excludes them.
  assert.match(
    await agent(
      "write_card",
      {
        edition,
        expected: gp1.head,
        page: {
          kind: "Experience",
          title: "Bad play",
          parts: [
            { kind: "screen", body: "S1" },
            { kind: "slot", destination: gp1Id },
          ],
        },
      },
      true,
    ),
    /author-only/,
  );
  const goodExp = await agent("write_card", {
    edition,
    expected: gp1.head,
    page: {
      kind: "Experience",
      title: "Playable",
      parts: [
        {
          kind: "screen",
          body: "Brief",
          game: { stage: "briefing", level: l1 },
        },
        { kind: "slot", destination: l1Open },
        {
          kind: "screen",
          body: "Play",
          game: { stage: "gameplay", level: l1 },
        },
        { kind: "slot", destination: l1Mis },
      ],
    },
  });
  const frozen = await agent("freeze_milestone", {
    edition,
    expected: goodExp.head,
    name: "M1",
  });
  const exported = await seed(
    "export_campaign",
    {
      edition: frozen.edition,
      experience: goodExp.pages[0].id,
      record: 0,
      offset: 0,
    },
    false,
  );
  const payload = JSON.parse(
    Buffer.from(JSON.parse(exported.chunk).data, "base64").toString("utf8"),
  );
  assert.doesNotMatch(JSON.stringify(payload), /7 rounds|two raiders/);
  console.log("Author-only Gameplay plans (MCP) passed");
}

async function gameplayUi() {
  const { world } = await seed(
    "create_world",
    { title: "Tactical bay" },
    false,
  );
  const made = await seed(
    "start_manuscript",
    { title: "Tactical UI", world },
    false,
  );
  const { edition, manuscript } = made;
  await seed("define_kind", { name: "Enemy" }, false);
  await call("/api/arrange_storyboard", {
    edition,
    expected: made.head,
    references: [
      {
        id: "scout",
        kind: "Enemy",
        title: "Scout",
        scopes: ["product=" + manuscript],
        parts: [{ kind: "paragraph", body: "Fast pursuit." }],
      },
    ],
    pages: [
      { id: "dock", kind: "Sequence", title: "Dock" },
      {
        id: "dock-gp",
        kind: "Gameplay",
        title: "Dock gameplay",
        parts: [
          { kind: "requirement", cue: "Combat", body: "Two scouts on deck." },
          { kind: "unit", target: "scout", count: 2, role: "Initial" },
        ],
      },
      {
        id: "dock-open",
        kind: "Scene",
        title: "Arrival",
        parts: [{ kind: "action", body: "Rain hits the deck." }],
      },
    ],
    order: [
      { id: "dock", page: "dock" },
      { id: "dock-gp", page: "dock-gp", parent: "dock" },
      { id: "dock-open", page: "dock-open", parent: "dock" },
    ],
  });
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  await p.addInitScript((id) => localStorage.setItem("edition", id), edition);
  await p.goto(base);
  const saved = () =>
    p.waitForFunction(
      () => document.querySelector("footer .state")?.textContent === "Saved",
    );
  const tile = p.locator("article.k.gp").first();
  await tile.waitFor();
  assert.match(await tile.innerText(), /2× Scout/);
  await tile.click();
  await p.getByText(/Author-only mechanical plan/).waitFor();
  const countBox = p.getByLabel("Count").first();
  assert.equal(await countBox.inputValue(), "2");
  await countBox.fill("3");
  const roleBox = p.getByLabel("Role or timing").first();
  await roleBox.fill("Boss");
  await saved();
  const ctx = await agent("prepare_scene", { edition, placement: "dock-open" });
  assert.equal(ctx.gameplay[0].page.parts[1].count, 3);
  assert.equal(ctx.gameplay[0].page.parts[1].role, "Boss");
  assert.deepEqual(errors, []);
  await p.close();
  console.log("Author-only Gameplay plans (UI) passed");
}

async function narrativeExtensions() {
  const { world } = await agent("create_world", { title: "The Berg" });
  const made = await agent("start_manuscript", {
    title: "The Ice Remembers",
    world,
  });
  const { manuscript, edition } = made;
  let expected = made.head;

  // Library kinds with custom fields + Era entries with chronology order.
  await agent("define_kind", { name: "Era" });
  await agent("define_kind", {
    name: "Faction",
    fields: ["Culture", "Status"],
  });
  const cat = await agent("studio", {});
  assert.deepEqual(cat.kind_fields.Faction, ["Culture", "Status"]);

  const refs = await agent("write_reference", {
    pages: [
      {
        id: "era-thaw",
        kind: "Era",
        title: "The Great Thaw",
        time: { order: 1, end: 27 },
        scopes: ["world=" + world],
        parts: [{ kind: "paragraph", body: "An age of expansion." }],
      },
      {
        id: "era-wars",
        kind: "Era",
        title: "The Faction Wars",
        time: { order: 2, end: 69 },
        scopes: ["world=" + world],
        parts: [{ kind: "paragraph", body: "Alliances fracture." }],
      },
      {
        id: "accord",
        kind: "Faction",
        title: "Flipper Accord",
        fields: { Culture: "Aurora Stack", Status: "dissolved" },
        scopes: ["world=" + world],
        parts: [{ kind: "paragraph", body: "Pressed-ice compact." }],
      },
    ],
  });
  const thawId = refs.named["era-thaw"] || "era-thaw";
  const warsId = refs.named["era-wars"] || "era-wars";
  const accordId = refs.named.accord || "accord";

  // Undeclared library field is refused.
  await agent(
    "write_reference",
    {
      page: {
        kind: "Faction",
        title: "Bad Faction",
        fields: { Unknown: "nope" },
        scopes: ["world=" + world],
      },
    },
    true,
  );

  // Prose card with paragraph, reader-visible annotation, image treatment and chronology,
  // plus a Thread with subject and beat chronology.
  const arranged = await agent("arrange_storyboard", {
    manuscript,
    expected,
    pages: [
      { id: "age-1", kind: "Sequence", title: "Age One" },
      {
        id: "ch-1",
        kind: "Prose",
        title: "Terrace Momiou",
        time: { era: warsId, order: 53 },
        parts: [
          {
            id: "p1",
            kind: "paragraph",
            body: "Seven subsequent renegotiations produced casualties.",
          },
          {
            id: "ann1",
            kind: "annotation",
            passage: "p1",
            anchor: "Seven subsequent renegotiations",
            category: "skepticism",
            display: "margin",
            body: "Three earlier drafts sit beneath Aurora Stack.",
          },
          {
            id: "img1",
            kind: "image",
            body: "Fractured ice terrace",
            caption: "Terrace Momiou after the conflagration.",
            treatment: "plate",
          },
        ],
      },
      {
        id: "t-accord",
        kind: "Thread",
        title: "The Flipper Accord",
        subject: accordId,
        parts: [
          {
            id: "b1",
            kind: "beat",
            body: "Compact drafted during the Thaw.",
            time: { era: thawId, order: 14 },
            destination: "ch-1",
          },
        ],
      },
    ],
    order: [
      { id: "age-1", page: "age-1" },
      { id: "ch-1", page: "ch-1", parent: "age-1" },
    ],
  });
  expected = arranged.head;
  const chPlace = arranged.named["ch-1"] || "ch-1";
  const chPage = arranged.pages.find((x) => x.title === "Terrace Momiou").id;

  // Audience reading keeps annotations and image treatment.
  const exp = await agent("read_experience", { edition });
  const kinds = exp.screens[0].passages.map((x) => x.kind);
  assert.deepEqual(kinds, ["paragraph", "annotation", "image"]);
  assert.equal(exp.screens[0].passages[1].category, "skepticism");
  assert.equal(exp.screens[0].passages[1].display, "margin");
  assert.equal(exp.screens[0].passages[2].treatment, "plate");

  // World entry inspection surfaces plans bound via subject.
  const entry = await agent("read_world_entry", { edition, id: accordId });
  assert.equal(entry.plans.length, 1);
  assert.equal(entry.plans[0].subject, true);
  assert.equal(entry.entry.fields.Culture, "Aurora Stack");

  // Clean story has zero broken annotations; editing the paragraph breaks the anchor.
  const cleanCheck = await agent("check_story", { edition });
  assert.equal((cleanCheck.broken_annotations ?? []).length, 0);

  const scene = await agent("prepare_scene", { edition, placement: chPlace });
  const p1 = scene.page.parts.find((x) => x.kind === "paragraph");
  const rev = await agent("revise_passage", {
    edition,
    expected,
    page_id: chPage,
    part: {
      ...p1,
      body: "Several talks ended in casualties.",
    },
  });
  expected = rev.head;
  const brokenCheck = await agent("check_story", { edition });
  assert.equal(brokenCheck.broken_annotations.length, 1);
  assert.equal(
    brokenCheck.broken_annotations[0].anchor,
    "Seven subsequent renegotiations",
  );

  // Phase 3: export_manuscript with asset streaming + round-trip copy-fit sync via revise_passage.
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const { id: artId } = await agent("upload_art", { base64: png });
  const beforeArt = await agent("prepare_scene", {
    edition,
    placement: chPlace,
  });
  const imgPart = beforeArt.page.parts.find((x) => x.kind === "image");
  const withArt = await agent("revise_passage", {
    edition,
    expected,
    page_id: chPage,
    part: { ...imgPart, art: artId },
  });
  expected = withArt.head;

  // Stream full manuscript package (record 0 JSON + record 1 PNG asset).
  let chunks = "";
  let cursor;
  do {
    const part = await agent("export_manuscript", { manuscript, ...cursor });
    chunks += part.chunk;
    cursor = part.next;
  } while (cursor);
  const records = chunks
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(records.length, 2);
  assert.equal(records[0].id, "manuscript");
  assert.equal(records[1].id, artId);
  assert.equal(records[1].mime, "image/png");
  const pkg = JSON.parse(Buffer.from(records[0].data, "base64").toString());
  assert.equal(pkg.format, 1);
  assert.equal(pkg.head, expected);
  assert.equal(pkg.frozen, false);
  assert.equal(pkg.sync.writable, true);
  assert.equal(pkg.sync.write_tool, "revise_passage");
  assert.equal(pkg.eras[0].id, thawId);
  const chNode = pkg.nodes.find((n) => n.page_id === chPage);
  const para = chNode.parts.find((x) => x.kind === "paragraph");
  assert.equal(para.id, p1.id);

  // Round-trip copy-fit edit back into Yarnomancy using exported sync metadata,
  // then fast re-export with include_assets: false.
  const copyFit = await agent("revise_passage", {
    edition: pkg.sync.edition,
    expected: pkg.sync.expected,
    page_id: chNode.page_id,
    part: { ...para, body: "Seven subsequent renegotiations cost lives." },
  });
  expected = copyFit.head;
  const fast = await agent("export_manuscript", {
    edition,
    include_assets: false,
  });
  assert.equal(fast.next, undefined);
  const fastPkg = JSON.parse(
    Buffer.from(JSON.parse(fast.chunk).data, "base64").toString(),
  );
  assert.equal(fastPkg.head, expected);
  const updatedPara = fastPkg.nodes
    .find((n) => n.page_id === chPage)
    .parts.find((x) => x.id === para.id);
  assert.equal(updatedPara.body, "Seven subsequent renegotiations cost lives.");

  // Frozen milestone export reports frozen: true and sync.writable: false.
  const frozen = await agent("freeze_milestone", {
    edition,
    expected,
    name: "Print Proof 1",
  });
  const frozenExp = await agent("export_manuscript", {
    edition: frozen.edition,
    include_assets: false,
  });
  const frozenPkg = JSON.parse(
    Buffer.from(JSON.parse(frozenExp.chunk).data, "base64").toString(),
  );
  assert.equal(frozenPkg.frozen, true);
  assert.equal(frozenPkg.sync.writable, false);
  console.log("Narrative extensions & manuscript export (MCP) passed");
}

async function importance() {
  const tiers = async () => (await agent("studio")).importance;
  assert.deepEqual(
    (await tiers()).map((t) => t.id),
    ["lead", "major", "minor", "incidental"],
  );
  const { world } = await agent("create_world", { title: "Tier Bay" });
  const scopes = ["world=" + world];
  const define = "define_importance";
  // A new tier fits between two others, and renaming keeps its ID.
  const made = await agent(define, { name: "Recurring", rank: 25 });
  assert.equal(made.id, "recurring");
  assert.deepEqual(
    (await tiers()).map((t) => t.id),
    ["lead", "major", "recurring", "minor", "incidental"],
  );
  const refuse = async (name, a, reason) =>
    assert.match(await agent(name, a, true), reason);
  await refuse(define, { name: "LEAD", rank: 5 }, /already an importance/);
  await refuse(define, { name: "Rankless" }, /whole number/);
  await refuse(define, { id: "nobody", rank: 5 }, /no importance tier nobody/);

  const page = (more) => ({
    kind: "Character",
    title: "Wren",
    scopes,
    ...more,
  });
  await refuse(
    "write_reference",
    { page: page({ profile: { importance: "star" } }) },
    /unknown importance star\. Use one of: lead, major, recurring/,
  );
  await refuse(
    "write_reference",
    { page: page({ kind: "Place", profile: { importance: "lead" } }) },
    /belongs to characters/,
  );
  const wren = await agent("write_reference", {
    page: page({ profile: { importance: "recurring" } }),
  });
  await agent(define, { id: "recurring", name: "Returning", rank: 5 });
  assert.equal((await tiers())[0].name, "Returning");
  const { library } = await agent("read_world", { world });
  const brief = library.find((x) => x.id === wren.id);
  assert.equal(brief.profile.importance, "recurring");
  assert.equal(brief.parts, undefined);

  // A tier stays while someone has it. Deleting it clears deleted characters.
  await refuse(define, { id: "recurring", removed: true }, /first: Wren/);
  const gone = await agent("write_reference", {
    page: page({
      id: wren.id,
      version: wren.version,
      profile: { importance: "recurring" },
      removed: true,
    }),
  });
  await agent(define, { id: "recurring", removed: true });
  assert.equal((await tiers())[0].id, "lead");
  await agent("write_reference", {
    page: page({ id: wren.id, version: gone.version, removed: false }),
  });
  console.log("Importance tiers (MCP) passed");
}

async function importanceUi() {
  const { world } = await seed("create_world", { title: "Tier UI" }, false);
  const { edition, manuscript } = await seed(
    "start_manuscript",
    { title: "Tiered", world },
    false,
  );
  const person = (title, importance) => ({
    kind: "Character",
    title,
    scopes: ["product=" + manuscript],
    ...(importance && { profile: { importance } }),
  });
  await seed(
    "write_reference",
    {
      pages: [
        person("Abel"),
        person("Bo", "minor"),
        person("Cy", "lead"),
        person("Di", "minor"),
      ],
    },
    false,
  );
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  await p.addInitScript((id) => localStorage.setItem("edition", id), edition);
  await p.goto(base);
  await p.getByRole("button", { name: "Cast", exact: true }).click();
  const section = p.locator('.rail section[aria-label="Tiered"]');
  // Headings and names in the order they appear.
  const shows = (want) =>
    p.waitForFunction(
      (want) =>
        [
          ...document.querySelectorAll(
            '.rail section[aria-label="Tiered"] :is(.kind, .r:not([aria-expanded]) span:not([aria-hidden]))',
          ),
        ]
          .map((x) => x.textContent)
          .filter((x) => x.length > 1)
          .join() === want,
      want,
    );
  await shows("Lead,Cy,Minor,Bo,Di,Not set,Abel");
  await section.getByText("Abel").click();
  const open = (name) => p.getByRole("button", { name, exact: true }).click();
  const menu = (name) =>
    p.locator(".pop").getByRole("button", { name }).click();
  await open("Importance: Not set");
  await menu("Major");
  await shows("Lead,Cy,Major,Abel,Minor,Bo,Di");
  // Reranking moves everyone in the tier.
  await open("Importance: Major");
  await menu("Edit tiers…");
  await menu(/^Minor/);
  await p.getByLabel("Name", { exact: true }).last().fill("Small part");
  await p.getByLabel("Rank").fill("5");
  await menu("Save");
  await shows("Small part,Bo,Di,Lead,Cy,Major,Abel");
  // A tier in use says who has it.
  await open("Importance: Major");
  await menu("Edit tiers…");
  await menu(/^Major/);
  await menu("Delete tier");
  await p.getByText(/another importance first: Abel/).waitFor();
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  assert.deepEqual(errors, []);
  await p.close();
  console.log("Importance tiers (UI) passed");
}

async function narrativeUi() {
  const { world } = await seed("create_world", { title: "Berg UI" }, false);
  const made = await seed(
    "start_manuscript",
    { title: "Ice Book UI", world },
    false,
  );
  const { edition, manuscript } = made;
  await seed("define_kind", { name: "Era" }, false);
  await call("/api/arrange_storyboard", {
    edition,
    expected: made.head,
    references: [
      {
        id: "era-1",
        kind: "Era",
        title: "First Age",
        time: { order: 1 },
        scopes: ["product=" + manuscript],
        parts: [],
      },
      {
        id: "era-2",
        kind: "Era",
        title: "Second Age",
        time: { order: 2 },
        scopes: ["product=" + manuscript],
        parts: [],
      },
    ],
    pages: [
      { id: "part-1", kind: "Sequence", title: "Part I" },
      {
        id: "ch-1",
        kind: "Prose",
        title: "Opening Chronicle",
        time: { era: "era-1", order: 10 },
        parts: [
          {
            id: "p1",
            kind: "paragraph",
            body: "The ice remembers every crack.",
          },
          {
            id: "a1",
            kind: "annotation",
            passage: "p1",
            anchor: "every crack",
            category: "commentary",
            display: "margin",
            body: "Verified in core sample IV.",
          },
        ],
      },
      {
        id: "t1",
        kind: "Thread",
        title: "Core Memory",
        parts: [
          {
            id: "b1",
            kind: "beat",
            body: "First fracture recorded.",
            destination: "ch-1",
            time: { era: "era-2", order: 42 },
          },
        ],
      },
    ],
    order: [
      { id: "part-1", page: "part-1" },
      { id: "ch-1", page: "ch-1", parent: "part-1" },
    ],
  });
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  const apiCalls = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (req) => {
    const url = req.url();
    const m = url.match(/\/api\/([a-z_]+)/);
    if (m) apiCalls.push(m[1]);
  });
  p.setDefaultTimeout(6000);
  await p.addInitScript((id) => localStorage.setItem("edition", id), edition);
  await p.goto(base);

  // Storyboard shows Export manuscript button on Story order, using read_index (never read_edition).
  await p.getByRole("button", { name: "Export manuscript" }).waitFor();
  assert(apiCalls.includes("read_index"));
  assert(!apiCalls.includes("read_edition"));
  assert(!apiCalls.includes("read_pages"));

  // Open the Prose card (hydrates via read_pages) and switch into Long-form mode.
  await p.getByText("Opening Chronicle").first().click();
  const modeBtn = p.getByRole("button", { name: "Long-form" });
  await modeBtn.waitFor();
  await modeBtn.click();
  await p.locator(".prose-sheet").waitFor();
  await p.getByText("Verified in core sample IV.").waitFor();
  assert(apiCalls.includes("read_pages"));

  // Reloading serves Opening Chronicle from the IndexedDB versioned cache with zero read_pages calls.
  apiCalls.length = 0;
  await p.reload();
  await p.getByText("Verified in core sample IV.").waitFor();
  assert(apiCalls.includes("read_index"));
  assert(!apiCalls.includes("read_pages"));

  // Switch to Threads, collapse the Part I folder, then toggle Chronology view.
  await p.getByRole("button", { name: "Threads" }).click();
  const folderBtn = p.locator(".over-btn", { hasText: "Part I" });
  await folderBtn.waitFor();
  await folderBtn.click();
  await p.locator(".col.folded", { hasText: "1 pages" }).waitFor();
  await p.getByRole("button", { name: "Chronology" }).click();
  await p.locator(".over", { hasText: "Second Age" }).waitFor();

  assert.deepEqual(errors, []);
  await p.close();
  console.log("Narrative extensions & Long-form/Threads (UI) passed");
}
