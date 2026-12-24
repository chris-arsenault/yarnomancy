import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";

const reviews = [];
const provider = createServer(async (req, res) => {
  let raw = "";
  for await (const b of req) raw += b;
  reviews.push(JSON.parse(raw).messages[1].content);
  res.setHeader("content-type", "application/json");
  res.end(
    JSON.stringify({ choices: [{ message: { content: "I heard a bell." } }] }),
  );
});
provider.listen(0, "127.0.0.1");
await once(provider, "listening");
const child = spawn("target/debug/yarnomancy", [], {
  env: {
    PORT: "0",
    DATABASE_URL:
      "postgres://postgres@127.0.0.1:" + process.env.PG_TEST_PORT + "/postgres",
    REVIEW_ENDPOINT: "http://127.0.0.1:" + provider.address().port,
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
  reviews.length = 0;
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
  assert.equal((await tool("read_library", { edition })).length, 1);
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
  const milestone = await tool("freeze_milestone", {
    ...context(),
    name: "First reading",
  });
  await tool("write_reference", {
    page: { ...character, title: "Captain Sara" },
  });
  const frozen = await tool("read_edition", { edition: milestone.edition });
  assert.equal(frozen.book.library[0].title, "Sara");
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
  for (const mode of ["editorial", "first", "manuscript", "continuity"])
    await tool("ask_editor", {
      ...context(),
      placement,
      mode,
      question: "What happened?",
    });
  assert.match(reviews[0][0].text, /secret notes/);
  assert.doesNotMatch(reviews[1][0].text, /secret|spoiler/i);
  assert.match(reviews[1][0].text, /I heard a bell/);
  assert.doesNotMatch(reviews[2][0].text, /secret identity/);
  assert.match(reviews[3][0].text, /secret identity/);
  const malformed = [{ ...first.order[0], parent: placement }];
  assert.match(
    await tool("arrange_storyboard", { ...context(), order: malformed }, true),
    /parent/,
  );
  assert.equal((await tool("read_storyboard", { edition })).order.length, 2);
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
  const ready = () => p.waitForSelector("dialog", { state: "detached" });
  try {
    await p.goto(base);
    await $(".example").click();
    await $(".card").first().waitFor();
    assert.equal(await $(".card").count(), 6);
    await click("Read The keeper’s signal");
    await $(".passage.line").first().click();
    await $('textarea[placeholder="Comment on selection"]').fill(
      "Let her hesitate.",
    );
    await click("Comment");
    await $(".reply").waitFor();
    await $(".inspector").getByText("Edit", { exact: true }).click();
    await $('dialog textarea[aria-label="Passage 3"]').fill(
      "Did we miss anyone?",
    );
    await click("Save");
    await ready();
    await p.getByText("Did we miss anyone?", { exact: true }).first().waitFor();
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
    await $('textarea[placeholder="Discuss the writing…"]').fill(
      "What do you see?",
    );
    await $(".reviews button.primary").click();
    await $(".answer").waitFor();
    assert.equal(reviews.at(-1).length, 5);
    assert.doesNotMatch(
      reviews.at(-1)[0].text,
      /Which channel|What happened|minute hand catches/,
    );
    for (let i = 0; i < 3; i++) await click("Next");
    await click("Follow the buoys");
    await click("Next");
    assert.match(await $(".experience").innerText(), /last buoy/);
    assert.doesNotMatch(await $(".experience").innerText(), /weathervane/);
    await click("Exit");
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
    const para = $('textarea[aria-label="Passage 1"]');
    await para.fill("The first sentence.");
    await para.press("Control+Enter");
    await $('textarea[aria-label="Passage 2"]').fill("The second sentence.");
    await click("Save");
    await ready();
    await p.reload();
    await click("Read First page");
    assert.match(await $(".sheet").innerText(), /second sentence/);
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
    assert.match(await $(".selected.sheet").innerText(), /GRETA/i);
    await click("Library");
    assert.match(await $(".sheet").innerText(), /Words/);
    assert.deepEqual(errors, []);
    console.log("Browser workflows passed at desktop and mobile widths");
  } catch (err) {
    console.log((await $("body").innerText()).slice(-1200), errors);
    await p.screenshot({ path: "target/browser-failure.png" });
    throw err;
  }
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
} finally {
  if (browser) await browser.close();
  child.kill();
  provider.close();
}
