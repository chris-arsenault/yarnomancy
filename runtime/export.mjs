// Download one frozen campaign with the same client as yarnomancy prepare.
import { writeFile } from "node:fs/promises";
import { download, studio } from "./delivery/studio.mjs";
import { parseCampaign } from "./vite.mjs";
const [url, edition, experience, path] = process.argv.slice(2);
if (!path)
  throw Error("Usage: node export.mjs MCP_URL EDITION EXPERIENCE OUTPUT.yarn");
const bytes = await download(studio(url), edition, experience);
const { data } = parseCampaign(bytes);
if (data.edition !== edition || data.experience !== experience)
  throw Error("Wrong campaign received");
await writeFile(path, bytes);
