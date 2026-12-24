// Use the same download operation as the workbench, through Streamable HTTP MCP.
import { writeFile } from "node:fs/promises";
const [url, edition, experience, path] = process.argv.slice(2);
if (!path)
  throw Error("Usage: node export.mjs MCP_URL EDITION EXPERIENCE OUTPUT.yarn");
const headers = { "Content-Type": "application/json" };
if (process.env.YARNOMANCY_TOKEN)
  headers.Authorization = "Bearer " + process.env.YARNOMANCY_TOKEN;
let next;
const lines = [];
do {
  const r = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "export_campaign",
        arguments: { edition, experience, ...next },
      },
    }),
  });
  if (!r.ok) throw Error(r.status + " " + r.statusText);
  const { result, error } = await r.json();
  if (error || result.isError)
    throw Error(error?.message || result.content[0].text);
  const part = JSON.parse(result.content[0].text);
  lines.push(part.chunk);
  next = part.next;
} while (next);
await writeFile(path, lines.join(""));
