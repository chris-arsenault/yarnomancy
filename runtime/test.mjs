import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCampaign, matches } from "./index.ts";
import { readCampaign } from "./vite.mjs";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const record = (id, bytes) =>
  JSON.stringify({
    id,
    mime: "application/json",
    data: bytes.toString("base64"),
    sha256: createHash("sha256").update(bytes).digest("hex"),
  });
test("read version one, reject missing media and damaged records", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "campaign-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "sample.yarn");
  const manifest = record(
    "campaign",
    Buffer.from(JSON.stringify({ format: 1, assets: ["art"] })),
  );
  const media = record("art", Buffer.from("image"));
  writeFileSync(path, manifest);
  assert.throws(() => readCampaign(path), /missing assets/);
  writeFileSync(path, manifest + "\n" + media + "\n");
  assert.equal(readCampaign(path).media[0].bytes.toString(), "image");
  writeFileSync(path, manifest + "\n" + media.replace("aW1h", "ZGVh"));
  assert.throws(() => readCampaign(path), /Damaged/);
});
test("conditions, first applicable outcome and stored overrides", () => {
  assert(matches("a=x|y !b=z", ["a=y"]));
  assert(!matches("a=x|y !b=z", ["a=y", "b=z"]));
  assert(matches("a=x|b=z", ["b=z"]));
  const story = loadCampaign({
    data: {
      format: 1,
      levels: [{ id: "one" }],
      outcomes: [
        { guard: "a=x", sets: "b=z" },
        { guard: "", sets: "b=fallback" },
        { guard: "b=z", sets: "c=v" },
      ],
    },
    assets: {},
  });
  assert.deepEqual(story.resolve(["a=x"]), ["a=x", "b=z", "c=v"]);
  assert.deepEqual(story.resolve(["a=x", "b=y"]), ["a=x", "b=y"]);
});
