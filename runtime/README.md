# Campaigns for browser games

An author freezes an edition, selects an Experience and downloads a single .yarn file.
The workbench and the Node 24 command use the same export operation.

```sh
node runtime/export.mjs "$MCP_URL" "$EDITION" "$EXPERIENCE" campaign.yarn
node --test runtime/test.mjs
```

The local studio accepts its LAN URL with /mcp appended. For an authenticated installation,
supply YARNOMANCY_TOKEN in the process environment. On Sulion use with-cred for secret-backed commands.

## Version 1

The file is UTF-8 JSON Lines with LF terminators. Every line has id, mime, sha256 (lowercase hex
of the decoded bytes) and data (standard padded base64). The first record has ID campaign and
MIME type application/json. Its decoded object is the Data interface in [index.ts](index.ts).
The remaining records contain image and audio bytes in the exact order of the assets list.
The exporter sorts IDs, uses a frozen library and omits timestamps. The loader verifies digests,
format version and asset order. Digests detect corruption and confer no trust in the sender.

- The manifest identifies the frozen edition and Experience. Ordered screens contain a stage,
  an optional level key and ordered pages. Each slot selects an entire source or a subset of
  its passages, in source order. Each page keeps its placement ID, layout, public fields and
  presentation data. Character keys resolve to names and portrait asset IDs.
- A route contains key=value terms. Whitespace joins requirements. A vertical bar separates
  alternatives, a bare value inherits the preceding key and ! negates a term. Outcomes run once
  in manuscript order. The first value for a key wins, including explicit values in the route.
  Persist decisions and observed events. Resolve derived outcomes from that state when reading.
- Journal pages, banter and discoveries are separate lists. A parent limits an encounter to
  levels whose placement ancestry includes it. After requires a completed level key. A site
  names an authored map location. The game decides when to look, where to place eligible
  material, and which IDs to remember across saves and rewinds. Banter checks all speakers
  against the participants and skips already played exchanges.
- A future incompatible representation must change format. Keep level, character, objective,
  event, option and placement IDs stable across writing revisions.

## Use with Vite

Package the library with pnpm pack from this directory and install the tarball in the game.
The package exports TypeScript source for bundlers and a Node build plugin. Include
yarnCampaign(validateBindings) from @yarnomancy/campaign/vite in the Vite plugins.
The optional callback receives Data and can reject missing game bindings before play.
Development and offline mode use data URLs. Other production builds emit individual media files.
Declare *.yarn modules with a default export of type Package.

```ts
import { loadCampaign } from "@yarnomancy/campaign"
import file from "./campaign.yarn"

const story = loadCampaign(file)
const state = story.record([], "gate=open")
const level = story.level(story.data.levels[0].id, state)
const call = level.objective("gate").onProgress(1, true)
```

The keys above are illustrative. The host advances through screens, presents the choices,
records the selected term with choose, and supplies completed level IDs and current facts
when querying incidental content. It owns all gameplay changes and serialization. No service
or browser storage is needed by the library itself.
