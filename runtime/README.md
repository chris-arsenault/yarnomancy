# Campaigns for browser games

An author freezes an edition, selects an Experience and downloads a single .yarn file.
The workbench and the Node 24 command use the same export operation.

```sh
node runtime/export.mjs "$MCP_URL" "$EDITION" "$EXPERIENCE" campaign.yarn
node --test runtime/test.mjs runtime/delivery.test.mjs
```

The local studio accepts its LAN URL with /mcp appended. For an authenticated installation,
supply YARNOMANCY_TOKEN in the process environment. On Sulion use with-cred for secret-backed commands.

## Prepare a game update

Run `pnpm pack` here with Node 24. Installing the resulting tarball provides the
`yarnomancy` command. You can also use `node /path/to/yarnomancy/runtime/cli.mjs`
from a game checkout, including one with an older runtime. Keep a trusted
`yarnomancy.json` at the game root. Use manuscript and Experience IDs from the studio.

```json
{
  "manuscript": "homeomorph",
  "experience": "the-campaign-as-played",
  "output": "frontend/src/content/homeomorph.yarn",
  "format": 1,
  "verify": "make ci",
  "routes": [["tram=ari", "tow=garden", "enemy=spared"]]
}
```

```sh
export YARNOMANCY_URL="$MCP_URL"
yarnomancy status
yarnomancy diff
yarnomancy prepare
```

The first two commands are read-only. **Prepare** chooses the newest frozen edition
containing that Experience. It downloads and validates the export, compares the writing
and game bindings, checks it against the studio, then installs the candidate and runs
the local shell command in `verify` from the configuration directory. Use the game's
existing test and build target. It owns map sites, event hooks, objective requirements,
playthroughs, save migrations and build outputs. The CLI never commits or publishes.

- Use `--config path/to/yarnomancy.json` from another directory. The optional `url`
  setting supplies the MCP endpoint when YARNOMANCY_URL is absent. Keep tokens in the environment.
- Use `--edition ID` with status, diff, sync or prepare for a specific frozen milestone.
  Only `prepare --from WORKING_ID --freeze "Milestone name"` creates a new one.
  It checks the working edition's edit token. A created milestone survives local failure.
  Retry with its printed ID and `--edition`.
- Use `sync` to install a validated export without the studio reading or game build.
  Commit the campaign and `yarnomancy.lock` together after review. The lock records the
  manuscript, frozen edition, milestone name, Experience, format, SHA-256 and the installed
  @yarnomancy/campaign version nearest the output, falling back to the CLI package version.
  `sync --locked` can restore a missing file from the studio with the recorded digest and library.
- Use `verify` in game CI to check the lock, package, references and local consumer
  command without contacting the studio. Keep the consumer command independent of
  `yarnomancy verify` to avoid recursion.
- Use `diff OLD.yarn NEW.yarn` for an offline comparison. Add `--json` to any command
  for machine-readable results on stdout. Build logs go to stderr.

### Reading the report

The comparison follows screen, placement and passage IDs in order. It reports changed
writing, choices, conditions, presentation, incidental material and asset digests.
When comparing a legacy generated Experience ID to a readable ID, it pairs generated
IDs using position and kind, character names and media hashes. Inspect the inferred
renames in JSON during that migration. Removed level, character, objective, decision,
incidental placement and declared input or consumption keys require compatibility review
before installation.

Prepare reports editorial findings from `check_story`. It compares the runtime and
studio on the empty route, shortest and longest sampled readings and any additional
`routes` supplied in the config. It replays decisions so the runtime computes outcomes.
Each level also checks eligible discoveries, journal recovery and nonrepeating banter
with the full cast. Sample counts and unvisited optional material appear in the report.

The CLI refuses to overwrite a modified pinned campaign. It replaces each file by
rename and restores the prior campaign and lock on a failed consumer check. Build
artifacts and other files written by the consumer are outside that rollback.
A hard kill can leave `yarnomancy.lock.pending` with the process ID. Verify the process
has stopped and inspect both files before removing the marker.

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
