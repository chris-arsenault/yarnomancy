import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
const child = spawn("target/debug/yarnomancy", [], {
  env: {
    PORT: "0",
    DATABASE_URL:
      "postgres://postgres@127.0.0.1:" + process.env.PG_TEST_PORT + "/postgres",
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
  let { edition, head: expected } = await tool("start_product", {
    title: "Harbor",
    context: ["genre=adventure", "place=coast"],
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
  const p = await browser.newPage({
    viewport: { width: 1366, height: 800 },
    hasTouch: true,
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  const $ = (s) => p.locator(s);
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const ready = () =>
    p.waitForSelector("dialog, main > .composer", { state: "detached" });
  try {
    await p.goto(base);
    await $(".example").click();
    await $(".card").first().waitFor();
    assert.equal(await $(".card").count(), 6);
    await p.screenshot({ path: "target/board.png" });
    await click("Characters");
    await p.screenshot({ path: "target/dossier.png" });
    await $(".connection button")
      .filter({ hasText: "Bellwater Sound" })
      .click();
    assert.equal(await $(".identity h1").innerText(), "Bellwater Sound");
    await $("select[aria-label='Filter by kind']").selectOption("Lore");
    assert.equal(await $(".identity h1").innerText(), "The linen signal");
    await $(".appearance").click();
    await $(".inspector .related button").filter({ hasText: "Eda" }).click();
    await click("Dialogue · 3");
    await p.screenshot({ path: "target/lines.png" });
    await $("input[type=search][aria-label='Search dialogue']").fill("bag");
    await click("Review line");
    await $(".inspector blockquote").filter({ hasText: "bag" }).waitFor();
    await click("Revise exchange");
    await $(".exchangeEdit textarea").fill("I packed three myself.");
    await click("Include previous");
    await $(".exchangeEdit textarea")
      .first()
      .fill("They watch five more flashes.");
    await click("Save exchange");
    await $(".exchangeEdit").waitFor({ state: "detached" });
    await ready();
    await click("Compare exchange");
    await $("dialog .compare section")
      .first()
      .filter({ hasText: "bag" })
      .waitFor();
    await $("dialog .compare section")
      .last()
      .filter({ hasText: "packed three" })
      .waitFor();
    assert.match(
      await $("dialog .compare section").last().innerText(),
      /five more flashes/,
    );
    await click("Close");
    await $("input[aria-label='Search dialogue']").fill("");
    await $(".spoken").filter({ hasText: "packed three" }).waitFor();
    await click("Overview");
    await $("textarea[placeholder='Comment on this entry']").fill(
      "Keep the pilot’s voice.",
    );
    await click("Comment");
    await $(".reply").waitFor();
    await click("Edit");
    const title = $("input[aria-label=Title]");
    await title.fill("Captain Eda");
    await title.press("End");
    await title.press("x");
    await title.press("Control+z");
    assert.equal(await title.inputValue(), "Captain Eda");
    await click("Save");
    await ready();
    await $(".thread button").filter({ hasText: "Original" }).click();
    assert.equal(await $("dialog h1").innerText(), "Eda");
    await p.keyboard.press("Escape");
    await ready();
    await p.reload();
    assert.equal(await $(".identity h1").innerText(), "Captain Eda");
    await click("Storyboard");
    await click("Read The keeper’s signal");
    await $(".passage.line").first().click();
    await $('textarea[placeholder="Comment on selection"]').fill(
      "Let her hesitate.",
    );
    await click("Comment");
    await $(".reply").waitFor();
    await p.screenshot({ path: "target/manuscript.png" });
    await $('textarea[aria-label="Passage 3"]').fill("Did we miss anyone?");
    await click("Save");
    await ready();
    await p.waitForFunction(
      () =>
        document.querySelector(".composeBar .primary")?.disabled &&
        !document
          .querySelector(".composeBar small")
          ?.textContent.includes("Draft"),
    );
    await $('select[aria-label="Filter dialogue"]').selectOption({
      label: "Finn",
    });
    assert.equal(await $(".passage:not(.line)").count(), 0);
    await click("Storyboard");
    await click("Options for Six minutes");
    await click("Move up");
    await ready();
    assert.equal(await $(".card h3").nth(1).innerText(), "Six minutes");
    await click("Read");
    await click("Next");
    await $(".panel img").first().waitFor();
    assert.equal(await p.getByText("Ask editor").count(), 0);
    const { editions } = await tool("studio");
    const edition = editions[0].id;
    const board = await tool("read_storyboard", { edition });
    const comic = board.pages.find((x) => x.kind === "Comic");
    const placement = board.order.find((o) => o.page === comic.id).id;
    const reading = await tool("read_experience", { edition, placement });
    assert.deepEqual(
      reading,
      await tool("read_experience", { edition, placement }),
    );
    const panels = reading.at(-1).passages;
    assert.equal(panels.length, 4);
    for (const panel of panels) {
      const art = await rpc("tools/call", {
        name: "read_art",
        arguments: { id: panel.art, crop: [0, 0, 50, 50] },
      });
      assert.equal(art.content[0].type, "image");
      assert.equal(art.content[0].mimeType, "image/jpeg");
    }
    assert.doesNotMatch(
      JSON.stringify(reading),
      /Which channel|minute hand catches|Let her hesitate/,
    );
    await $('textarea[placeholder="Comment on this card"]').fill(
      "Show the bell in panel four.",
    );
    await click("Comment");
    await $(".reply").waitFor();
    assert(
      (await tool("read_review_findings", { edition })).some(
        (f) =>
          f.placement === placement &&
          f.replies[0].body === "Show the bell in panel four.",
      ),
    );
    for (let i = 0; i < 3; i++) await click("Next");
    await click("Follow the buoys");
    await click("Next");
    assert.match(await $(".experience .sheet").innerText(), /last buoy/);
    assert.doesNotMatch(
      await $(".experience .sheet").innerText(),
      /weathervane/,
    );
    await click("Exit");
    await click("Story");
    await $(".rail").getByText("Reading the flashes").click();
    await $(".beat .tiptap").first().waitFor();
    await p.screenshot({ path: "target/story.png" });
    await click("Preview");
    assert.match(await $(".beatPreview").first().innerText(), /Eda sees/);
    await click("Experiences");
    await click("Play through");
    await $(".sequencePreview").getByText("Next").click();
    await $(".sequencePreview .panel img").first().waitFor();
    await click("Read");
    await $(".sequencePreview").getByText("Next").click();
    await $(".sequencePreview .panel img").first().waitFor();
    assert.doesNotMatch(
      await $(".sequencePreview").innerText(),
      /minute hand catches|Under the bell/,
    );
    await click("Exit");
    await click("Read Six minutes");
    await $(".composer .panel").first().click();
    await click("Speech balloon");
    await p.getByLabel("Balloon text").fill("Turn back.");
    await p.getByLabel("Balloon speaker").selectOption({ label: "Finn" });
    await p.screenshot({ path: "target/comic.png" });
    await click("Save");
    await p.waitForFunction(
      () =>
        document.querySelector(".composeBar .primary")?.disabled &&
        !document
          .querySelector(".composeBar small")
          ?.textContent.includes("Draft"),
    );
    const lettered = (await tool("read_experience", { edition, placement })).at(
      -1,
    ).passages[0];
    assert.equal(lettered.balloons[0].speaker, "Finn");
    assert.equal(lettered.balloons[0].text, "Turn back.");
    await click("Versions");
    await $('select[aria-label="Create version"]').selectOption(
      "freeze_milestone",
    );
    await $('input[placeholder="Version name"]').fill("Table read");
    await click("Create");
    await p.getByText("Frozen", { exact: true }).waitFor();
    assert.equal(
      await $(".inspector")
        .getByRole("button", { name: "Edit", exact: true })
        .count(),
      0,
    );
    await p.setViewportSize({ width: 390, height: 770 });
    await p.getByRole("button", { name: "Toggle outline" }).tap();
    await $(".rail").getByText("Six minutes").tap();
    await p.getByRole("button", { name: "Review", exact: true }).tap();
    assert.equal(await $(".inspector").isVisible(), true);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await $(".inspector button.compact").tap();
    await click("New product");
    await $('input[placeholder="Untitled story"]').fill("New story");
    await click("Create product");
    await ready();
    await click("Add card");
    await click("Prose");
    await $('input[aria-label="Title"]').fill("First page");
    const para = $('[contenteditable][aria-label="Passage 1"]');
    await para.fill("The first sentence.");
    await para.press("Control+a");
    await click("Bold");
    await para.press("End");
    await para.press("Control+Enter");
    await $('[contenteditable][aria-label="Passage 2"]').fill(
      "The second sentence.",
    );
    await click("Save");
    await ready();
    await p.reload();
    await click("Read First page");
    assert.match(await $(".sheet").innerText(), /second sentence/);
    await $(".composer .tiptap strong").first().waitFor();
    await click("Storyboard");
    await click("Add card");
    await click("Dialogue");
    await $('input[aria-label="Title"]').fill("Words");
    await $('select[aria-label="Speaker"]').selectOption("!new");
    await $('input[placeholder="Character name"]').fill("Greta");
    await click("Add to library");
    await $('select[aria-label="Speaker"] option:checked')
      .filter({ hasText: "Greta" })
      .waitFor({ state: "attached" });
    await $('textarea[aria-label="Passage 1"]').fill("Where is the boat?");
    await click("Save");
    await ready();
    await click("Read Words");
    assert.equal(
      await $(".selected.sheet .cue option:checked").first().innerText(),
      "Greta",
    );
    await click("Characters");
    assert.match(await $(".sheet").innerText(), /Words/);
    await click("Reader entries");
    await click("Add dossier");
    await $(".metadata select").nth(1).selectOption({ label: "Words" });
    await $("[contenteditable][aria-label='Passage 1']").fill(
      "Greta runs the ferry.",
    );
    await click("Save");
    await ready();
    await click("Read");
    await click("Journal");
    assert.match(await $("dialog").innerText(), /No dossiers/);
    await click("Close");
    await ready();
    await click("Next");
    await click("Next");
    await click("Journal");
    assert.match(await $("dialog").innerText(), /Greta runs the ferry/);
    await click("Close");
    await ready();
    await click("Characters");
    await click("New character");
    await $(".composer input[aria-label=Title]").fill(
      "Captain of the Eastern Reach and the Sunken Lands of Bellwater",
    );
    await p.getByLabel("Role", { exact: true }).fill("Navigator");
    await p
      .getByLabel("Voice", { exact: true })
      .fill("Speaks in short sentences.");
    await click("Save");
    await ready();
    await p.screenshot({ path: "target/mobile.png" });
    assert(
      await p.evaluate(() =>
        [document.documentElement, document.querySelector("main")].every(
          (x) => x.scrollWidth <= x.clientWidth,
        ),
      ),
    );
    await p.getByRole("button", { name: "Browse entries" }).tap();
    await $(".rail").getByText("Greta").tap();
    assert.equal(await $(".refTabs .active").innerText(), "Reader entries");
    await click("Overview");
    assert.equal(await $(".identity h1").innerText(), "Greta");
    await click("World & lore");
    await click("New entry");
    await click("Place");
    await $(".composer input[aria-label=Title]").fill("Reach");
    await $("[contenteditable][aria-label='Passage 1']").fill("A safe harbor.");
    await click("Save");
    await ready();
    assert.equal(await $(".identity h1").innerText(), "Reach");
    await p.setViewportSize({ width: 1280, height: 760 });
    await click("Review for shared canon");
    await click("Share 1 entry with all products");
    await ready();
    await $(".scopeLine").filter({ hasText: "all products" }).waitFor();
    await click("Storyboard");
    await click("Read Words");
    const firstLine = $('.composer textarea[aria-label="Passage 1"]');
    await firstLine.press("End");
    await firstLine.press("Enter");
    await p.keyboard.type("Still tied to the pier.");
    assert.equal(
      await $('.composer textarea[aria-label="Passage 2"]').inputValue(),
      "Still tied to the pier.",
    );
    await click("Save");
    await p.waitForFunction(
      () =>
        !document
          .querySelector(".composeBar small")
          ?.textContent.includes("Draft"),
    );
    await click("Storyboard");
    await click("Add card");
    await click("Mission");
    const titleControl = $(".composer input[aria-label=Title]");
    await titleControl.fill("Find the ferry");
    await $('.composer textarea[aria-label="Passage 1"]').fill("At the pier");
    await $(".composer .tiptap").fill("The boat is missing.");
    const insert = $("select[aria-label='Add passage']");
    const picker = $("select[aria-label='Source card']");
    await insert.selectOption("slot");
    await picker.selectOption({ index: 2 });
    await insert.selectOption("success");
    await $(".composer .success .tiptap").fill("Ferry recovered.");
    await click("Play through");
    assert.match(await $(".sequencePreview").innerText(), /Still tied/);
    assert.doesNotMatch(await $(".sequencePreview").innerText(), /recovered/);
    await $(".sequencePreview input").fill("result=success");
    assert.match(await $(".sequencePreview").innerText(), /Ferry recovered/);
    await click("Save");
    await ready();
    await click("Experiences");
    await click("New experience");
    await titleControl.fill("Player arrival");
    await $('.composer textarea[aria-label="Passage 1"]').fill("At launch");
    await click("Choose source");
    await picker.selectOption({ index: 1 });
    await insert.selectOption("slot");
    await picker.selectOption({ index: 2 });
    await click("Save");
    await ready();
    await click("Read");
    assert.match(await $(".sequencePreview").innerText(), /first sentence/i);
    assert.match(await $(".sequencePreview").innerText(), /Still tied/);
    await click("Exit");
    await click("Story");
    await click("New arc");
    await titleControl.fill("Leaving port");
    await $(".composer .beat .tiptap").fill("Greta decides to turn back.");
    await picker.selectOption({ index: 2 });
    await click("Save");
    await ready();
    await click("Preview");
    assert.match(await $(".beatPreview").innerText(), /Still tied/);
    await click("Storyboard");
    await click("Read Words");
    await $('.composer textarea[aria-label="Passage 2"]').click();
    await click("Split here");
    await click("Save & split");
    await $(".rail").getByText("Words · continued").waitFor();
    await click("Experiences");
    await click("Read");
    assert.match(await $(".sequencePreview").innerText(), /Still tied/);
    assert.deepEqual(errors, []);
    console.log("Browser workflows passed at desktop and mobile widths");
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
  await ui();
  await editorial();
  await composition();
  await hostedLogin();
} finally {
  if (browser) await browser.close();
  child.kill();
}

async function composition() {
  const draft = await tool("start_product", { title: "Pilot training" });
  const { edition, product } = draft;
  const other = await tool("start_product", { title: "Second product" });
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
