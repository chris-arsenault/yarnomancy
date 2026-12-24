// Node does not strip TypeScript in node_modules. Ship the same resolver as JS.
import { stripTypeScriptTypes } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
writeFileSync(
  "index.mjs",
  stripTypeScriptTypes(readFileSync("index.ts", "utf8")),
);
