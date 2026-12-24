import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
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
async function tool(name, args = {}, error = false) {
  const v = await rpc("tools/call", { name, arguments: args });
  assert.equal(
    !!v.isError,
    error,
    name + " " + v.content[0].text?.slice(0, 220),
  );
  return error ? v.content[0].text : JSON.parse(v.content[0].text);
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
    product,
    head: expected,
  } = await tool("start_manuscript", {
    title: "Harbor",
    world: (await tool("create_world", { title: "Harbor" })).world,
    context: ["genre=adventure", "place=coast"],
  });
  const reach = await tool("write_reference", {
    page: { title: "Reach", kind: "Place", scopes: ["product=" + product] },
  });
  await call("/api/promote_reference", {
    id: reach.id,
    reference_version: reach.version,
    versions: (await tool("review_canon", { id: reach.id })).versions,
  });
  const context = () => ({ edition, expected });
  const character = await tool("write_reference", {
    page: {
      title: "Sara",
      kind: "Character",
      scopes: ["place=coast genre=adventure"],
      notes: "secret identity",
    },
  });
  await tool("write_reference", {
    page: {
      title: "Secret region",
      kind: "Place",
      scopes: ["place=coast genre=horror"],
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
  const page = first.pages[0],
    part = page.parts[1],
    placement = first.order[0].id;
  assert.equal(part.speaker, character.id);
  const change = await tool("write_card", {
    ...context(),
    page: {
      title: "Resolution",
      kind: "Prose",
      parts: [{ kind: "paragraph", body: "future spoiler" }],
    },
  });
  expected = change.head;
  const old = await tool("read_edition", { edition, at: first.head });
  assert.equal(old.book.pages.length, 1);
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
  assert.match(await tool("revise_passage", newLine, true), /changed/);
  const findings = await tool("read_review_findings", { edition });
  assert.equal(findings[0].part, part.id);
  const reply = {
    edition,
    finding: finding.finding,
    last: finding.last,
    status: "ready",
    addressed: expected,
    body: "Revised",
  };
  await tool("reply_to_finding", reply);
  assert.match(await tool("reply_to_finding", reply, true), /changed/);
  const scene = await tool("prepare_scene", { edition, placement });
  assert.equal(scene.findings[0].replies[1].addressed, expected);
  // Work on different cards never conflicts. The same card or order still does.
  const opened = expected;
  const elsewhere = await tool("write_card", {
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
  const reversed = [...result.order].reverse();
  assert.match(
    await tool(
      "arrange_storyboard",
      { edition, expected: opened, order: reversed },
      true,
    ),
    /order changed/,
  );
  const kept = await tool("arrange_storyboard", {
    edition,
    expected: opened,
    order: result.order,
  });
  assert.equal(kept.order.length, 3, "a stale unchanged order keeps new cards");
  const restored = await tool("arrange_storyboard", {
    edition,
    expected: kept.head,
    pages: [{ ...beside.pages[0], parts: result.pages[0].parts }],
    order: elsewhere.order.slice(0, 2),
  });
  expected = restored.head;
  const milestone = await tool("freeze_milestone", {
    ...context(),
    name: "First reading",
  });
  await tool("write_reference", {
    page: { ...character, title: "Captain Sara" },
  });
  const frozen = await tool("read_edition", { edition: milestone.edition });
  assert.equal(
    frozen.book.library.find((x) => x.id === character.id).title,
    "Sara",
  );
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
    at: first.head,
  });
  assert.equal(
    (await tool("read_edition", { edition: branch.edition })).book.pages.length,
    1,
  );
  const firstReader = await tool("read_experience", { edition, placement });
  assert.equal(firstReader[0].passages[1].speaker, "Captain Sara");
  assert.doesNotMatch(JSON.stringify(firstReader), /secret|spoiler/i);
  const manuscript = await tool("read_edition", {
    edition,
    view: "manuscript",
  });
  assert.equal(
    manuscript.book.library.find((x) => x.id === character.id).title,
    "Captain Sara",
  );
  assert.doesNotMatch(
    JSON.stringify(manuscript),
    /secret identity|secret ending|secret notes/i,
  );
  const continuity = await tool("read_edition", {
    edition,
    view: "continuity",
  });
  assert.equal(
    continuity.book.library.find((x) => x.id === character.id).notes,
    "secret identity",
  );
  assert.doesNotMatch(
    JSON.stringify(continuity),
    /secret ending|secret notes/i,
  );
  const full = await tool("read_edition", { edition, view: "editorial" });
  assert.match(JSON.stringify(full), /secret notes/);
  assert.match(JSON.stringify(full), /secret ending/);
  assert.deepEqual(full, await tool("read_edition", { edition }));
  assert.equal("discussion" in full, false);
  assert(!tools.some((t) => t.name === "ask_editor"));
  assert.match(await tool("ask_editor", { edition }, true), /Unknown MCP tool/);
  const malformed = [{ ...first.order[0], parent: placement }];
  assert.match(
    await tool("arrange_storyboard", { ...context(), order: malformed }, true),
    /parent/,
  );
  assert.equal((await tool("read_storyboard", { edition })).order.length, 2);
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
      scopes: ["place=coast"],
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
      await tool("reference_revision", {
        id: updated.id,
        reference_version: character.version,
      })
    ).title,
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
  const last = { edition, placement: journal.order.at(-1).id };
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
      await tool("read_journal", { edition, placement: lore.order.at(-1).id })
    )[1].name,
    "Harbor",
  );
  console.log(
    "MCP, PostgreSQL revisions, scopes, concurrency, branching, snapshots, findings and review contexts passed",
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
    const { edition, book } = await call("/api/read_edition", {
      edition: editions.find((e) => e.title === "The Last Light" && !e.frozen)
        .id,
    });
    return { ...book, id: edition.id, head: edition.head };
  };
  const card = async (title) =>
    (await story()).pages.find((x) => x.title === title);
  try {
    await p.goto(base);
    await $(".sample").click();
    await $(".k").first().waitFor();
    assert.equal(await $(".k").count(), 6);
    for (const v of ["Storyboard", "Writing", "Cast", "Lore", "Threads"]) {
      await tab(v);
      await $("main .page, main .ct, main .th, main .bd").first().waitFor();
      await fits(v);
      await p.screenshot({ path: `target/${v.toLowerCase()}.png` });
    }

    // Writing saves itself, and one undo takes a run of typing back.
    await tab("Writing");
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
    await p.locator('.chips button[aria-label="1 open comments"]').click();
    await $(".note").filter({ hasText: "Let her hesitate." }).click();
    await thread.getByRole("button", { name: "Resolve", exact: true }).click();
    await $(".note").waitFor({ state: "detached" });
    await click("0 open comments");

    // Comic lettering
    await outline("Six minutes");
    const panel = $(".pn").first();
    await panel.hover();
    await panel.getByRole("button", { name: "Add speech" }).click();
    await panel.locator(".bl textarea").fill("Turn back.");
    await saved();
    await p.screenshot({ path: "target/comic.png" });
    assert.equal(
      (await card("Six minutes")).parts[0].balloons[0].body,
      "Turn back.",
    );

    // A mission grows its own parts, with both endings side by side.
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
    await six.getByRole("button", { name: "Card actions" }).click();
    await choose("Move earlier");
    assert.match(await $(".k").nth(1).innerText(), /Six minutes/);
    await saved();
    now = await story();
    const comic = now.pages.find((x) => x.title === "Six minutes");
    const edition = now.id;
    const placement = now.order.find((o) => o.page === comic.id).id;
    const reading = await tool("read_experience", { edition, placement });
    const panels = reading.at(-1).passages;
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
    assert.match(await $(".rs").innerText(), /tie up/);
    await p.screenshot({ path: "target/mission-read.png" });
    await click("Next");
    assert(await p.getByRole("button", { name: "Choose first" }).isDisabled());
    await click("Follow the buoys");
    await click("Next");
    assert.match(await $(".rs").innerText(), /last buoy/);
    assert.doesNotMatch(await $(".rs").innerText(), /weathervane/);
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
    await click("Add a beat to Reading the flashes in Which channel?");
    await p.keyboard.type("They argue about the route.");
    await saved();
    await fits("Threads");
    await p.screenshot({ path: "target/threads.png" });
    await tab("Storyboard");
    await click("The crossing · player view");
    await p.screenshot({ path: "target/audience.png" });
    await click("Read in this order");
    await click("Next");
    await p.keyboard.press("Escape");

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
    await tab("Writing");
    assert.equal(await $(".page textarea:not([readonly])").count(), 0);
    assert.equal(await p.getByLabel("Add to this scene").count(), 0);
    await $(".version").click();
    await choose("Draft");
    await $("footer").filter({ hasText: "Saved" }).waitFor();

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
    for (const v of ["Storyboard", "Writing", "Cast", "Lore", "Threads"]) {
      await tab(v);
      await fits("Phone " + v);
      await p.screenshot({ path: `target/phone-${v.toLowerCase()}.png` });
    }
    await tab("Writing");
    await p.getByRole("button", { name: "Outline", exact: true }).tap();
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
    await $(".start button").filter({ hasText: "Prose" }).click();
    await p.keyboard.type("First page");
    assert.equal(await field("Scene title").inputValue(), "First page");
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
    await tab("Writing");
    await $(".page strong").first().waitFor();
    assert.match(await $(".page").innerText(), /second sentence/);
    await click("Next scene");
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

    // Cast and world
    await tab("Cast");
    await click("Add a character");
    await $(".pop input").fill("Greta");
    await p.keyboard.press("Enter");
    await field("Role").fill("Navigator");
    await saved();
    await tab("Lore");
    await click("Add lore");
    await choose("Place");
    await $(".pop input").fill("Reach");
    await p.keyboard.press("Enter");
    await saved();
    assert.equal(await field("Name").inputValue(), "Reach");
    await click("All of Bellwater");
    await p.screenshot({ path: "target/share.png" });
    await choose("Everywhere");
    await $(".pop .go").click();
    await p.getByRole("button", { name: "Everywhere", exact: true }).waitFor();
    await fits("Lore");

    // The new manuscript shares Bellwater's lore, not the other one's cast.
    await outline("Bellwater Sound");
    await tab("Cast");
    assert.equal(await $(".rail .r").filter({ hasText: "Eda" }).count(), 0);
    await tab("Lore");
    await $('.levels button[aria-label$="for every world"]').click();
    assert.equal(await $(".rail").getByText("Bellwater Sound").count(), 0);
    await outline("Reach");
    await $('.levels button[aria-label$="for every world"]').click();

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
    await choose("No manuscript");
    await $(".title.no").waitFor();
    assert.deepEqual(await $("header nav button:visible").allInnerTexts(), [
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

    // Deleting is a new version: undo, the Deleted list and old lines all work.
    await click("Delete Reach");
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
    await click("Delete Odo");
    await p.screenshot({ path: "target/delete.png" });
    await $(".pop .go").click();
    await saved();
    await tab("Writing");
    assert.match(await scene("Words").innerText(), /Odo[^]*Where is the boat/);
    await tab("Cast");
    await outline("Deleted");
    await outline("Odo");
    assert.equal(await $('.rail [aria-current="true"]').innerText(), "Odo");
    await p.screenshot({ path: "target/deleted.png" });
    await click("Restore");
    await saved();
    await click("Delete Odo");
    // Taking back a new entry removes it.
    await p.keyboard.press("Escape");
    await click("Add a character");
    await $(".pop input").fill("Mistake");
    await p.keyboard.press("Enter");
    await saved();
    await p.keyboard.press("Control+z");
    await saved();
    assert.equal(
      (await tool("read_library")).some((x) => x.title === "Mistake"),
      false,
    );
    assert.deepEqual(errors, []);
    console.log("Browser workflows passed at desktop and phone widths");
  } catch (err) {
    console.log((await $("body").innerText()).slice(-1200), errors);
    await p.screenshot({ path: "target/browser-failure.png" });
    throw err;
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
    await hostedLogin();
  } else {
    await editorial();
    await composition();
    await worlds();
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
  await write("A lore", "product=" + a.product);
  await write("North lore", "world=" + north);
  await write("South lore", "world=" + south);
  for (const [title, scope] of [
    ["General guide", "*"],
    ["North guide", "world=" + north],
    ["A guide", "product=" + a.product],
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
  await tool("update_manuscript", { product: b.product, world: south });
  assert.deepEqual(await lore(b.edition), ["South lore"]);
  assert.deepEqual(await lore(frozen.edition), ["North lore"]);

  // A world is deleted once nothing takes place in it.
  const gone = { world: north, removed: true };
  assert.match(await tool("update_world", gone, true), /manuscripts/);
  await tool("update_manuscript", { product: a.product, removed: true });
  await tool("update_world", gone);
  const back = { product: a.product, removed: false };
  assert.match(await tool("update_manuscript", back, true), /Restore/);
  await tool("update_world", { ...gone, removed: false });
  await tool("update_manuscript", { ...back, title: "A again" });
  const cat = await tool("studio");
  const again = cat.editions.find((e) => e.id === a.edition);
  assert.deepEqual([again.title, again.world], ["A again", north]);
}
async function composition() {
  const draft = await tool("start_manuscript", {
    title: "Pilot training",
    world: (await tool("create_world", { title: "Docks" })).world,
  });
  const { edition, product } = draft;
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
  assert.deepEqual(
    blind[0].passages.map((p) => p.text),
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
    ).length,
    2,
  );
  assert.match(
    await tool("read_experience", { ...scope, screen: "two" }, true),
    /route/,
  );
  assert.equal((await tool("read_storyboard", { edition })).pages.length, 3);
  const [arc] = await tool("read_story", { edition, id: "arc" });
  assert.equal(arc.steps[1].intervening_cards, 1);
  assert(arc.steps[0].intersections.some((p) => p.id === "thread"));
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
    (await tool("read_experience", scope))[0].passages[0].text,
    "Hold fast.",
  );
  assert.deepEqual(
    await tool("read_experience", { ...scope, edition: locked.edition }),
    blind,
  );
  const compare = await tool("compare_exchange", {
    edition,
    page_id: "intro",
    at: saved.head,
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
    JSON.stringify(await tool("read_edition", { edition, view: "manuscript" })),
    /Spare/,
  );
  // The story that still names a deleted character can go on being edited.
  await tool("revise_passage", {
    edition,
    expected: spoken.head,
    page_id: "intro",
    part: { ...pages[0].parts[0], body: "Hold on." },
  });
  const report = await tool("review_canon", { id: mara.id });
  assert.deepEqual(report.versions, [location.version]);
  assert(report.products.some((x) => x.id === other.product));
  assert.match(
    await tool("promote_reference", { id: mara.id }, true),
    /Unknown MCP/,
  );
  await call("/api/promote_reference", {
    id: mara.id,
    reference_version: mara.version,
    versions: report.versions,
  });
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
    "Story links, composed screens, mission outcomes, frozen exchanges and canon promotion passed",
  );
}
