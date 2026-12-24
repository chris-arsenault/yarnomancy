# MCP import findings: Homeomorph

Running log from loading `../homeomorph` into a new world and manuscript on 2026-12-24,
using only the MCP endpoint on the dev server (port 26004). No Yarnomancy source was read.
Severity: **high** changes what can be represented, **medium** costs time or risks mistakes,
**low** is wording.

## Changes since the import

This log records the original import. The current studio edits drafts in place, compares named editions and uses explicit scopes on `write_reference` for sharing. See [the authoring guide](../AUTHORING.md) for the current tools and page layouts.

## Fixes

Findings 2 to 20 were fixed on the same day. Finding 1 needs no change: call the HTTP endpoint directly. Homeomorph was then saved again without the workarounds the log
describes, and 150 simulated playthroughs matched the game's text with only the player's choices in the
route.

| Finding | Now |
| --- | --- |
| 2, 12 | Conditions accept `key=a\|b`, `one=a\|two=b` and `!key=value`, in the server and the workbench |
| 3 | `expected: 0` says that 0 is not a revision and where to find the right one |
| 4, 14 | Errors name the passage, the card and the value |
| 5 | A script in a manuscript with no characters says there are none yet |
| 6 | Saves and previews return `warnings` for conditions nothing can satisfy |
| 7 | A save warns about links to an entry in another world, except `inspired by` |
| 8 | IDs are described in the schema and the guide, and the preview note says which ones stay |
| 9, 15 | `write_reference` takes `pages`. `arrange_storyboard` takes `references`, so entries, cards and plans are checked and saved together |
| 10 | `outcome` passages work out a result and are never shown to readers |
| 11 | Option captions reach readers in `read_experience` and the workbench |
| 13 | `optional` passages are goals the player may finish |
| 16 | Saves return what changed. Reads take `within`, and `read_library` takes `kind` and `brief` |
| 17 | `screen` is described as a stopping point. `within` returns one screen |
| 18 | `review_canon` and `promote_reference` take a `world` |
| 19 | Balloon positions are described in the schema and the guide |
| 20 | Search matches whole words |

Discoverability: fields whose meaning is not clear from their name have a description, `read_manual` returns the authoring guide,
read-only tools are marked, unknown kinds and tools list the valid ones, and `read_storyboard` lists plans.

## Log

1. **medium · Connection.** The project registers no MCP server with Claude Code (no `.mcp.json`,
   nothing in `claude mcp list`), so no Yarnomancy tools were available in the session. The import
   used a hand-written JSON-RPC client against `http://192.168.66.4:26004/mcp`.
2. **high · Guards cannot say "or" or "not".** Only space-separated `key=value` terms, all of which
   must hold. `a=1|b=2`, `a=1 or b=2`, `!a=1`, `a!=1` and a bare `a` are all refused.
3. **low · `expected: 0` reports "Supply expected"**, as though the field were missing.
4. **medium · "Invalid crop or condition"** covers two unrelated fields and names neither the passage
   nor the value that failed.
5. **low · Unknown script speaker in a manuscript with no characters** ends "or use one of: " and an
   empty list.
6. **medium · Guards on undefined keys are accepted silently.** `guard: "zz=1"` passes preview with no warning
   when no option anywhere sets `zz`.
7. **medium · Entries can link into another world.** Preview accepted a Glass Frontier place that is
   "part of" Sallow Bridge in Cawdle Vale.
8. **medium · Client-chosen IDs work for new cards, placements and entries but are not documented.**
   `arrange_storyboard` needs them to save new cards and their order in one call.
9. **medium · No batch write for the library.** Each entry is its own `write_reference` call, and link
   targets must already exist, so entries have to be sorted by dependency first.
10. **high · No way to derive an outcome from several decisions.** Follows from 2. Homeomorph decides
    Renn's fate, Iven's departure, Sela's roof and Nera's future from "any of these" conditions across
    several choices. Workaround: four Choice cards titled "Outcome: …", with the rule in their notes.
    Whoever plays a route has to work out the right option, and the reader view shows these cards as
    if they were questions put to the player.
11. **high · Option captions disappear.** An option accepts `caption` and `prepare_scene` returns it, but
    `read_experience` omits it with no warning. All 19 consequence lines were invisible until they were
    moved into the option body.
12. **medium · Duplicated passages.** Without "or", the same line has to be entered once per matching
    branch (for example Mora's journal note for `tram=ari` and again for `tram=nera`). Later edits can
    make the copies differ.
13. **medium · No concept of an optional objective.** A Mission has objectives and options, so each side
    task is an objective marked "(optional)" plus a done / left undone pair of options.
14. **medium · "Missing reference 787b…"** names neither the card nor the passage. In a 118-card save
    the bad ID had to be traced by script.
15. **low · Preview cannot check a set of dependent writes.** An Arc that cites an Event plan fails
    preview until the Event is really saved. New library entries that link to each other do the same.
16. **medium · Write responses echo the whole board.** Resaving one card returned 15.7 KB, mostly the
    118 placements. `read_edition` is 242 KB, `read_story` 93 KB and `read_library` 80 KB for this
    manuscript, which is a lot for a chat client. None has paging or a chapter filter.
17. **low · `read_experience` with `screen`** returns every screen up to that one, not the one screen.
    The description does not say so.
18. **medium · No tool for moving an entry from manuscript to world.** `promote_reference` only goes to
    "everywhere". Homeomorph's proposal lore will need exactly this step; the route is to rewrite the
    entry with new `scopes`.
19. **low · Balloon `x,y`** is documented as percent, but not which point of the balloon it places.
    All 21 imported balloons use one default position and need a look in the workbench.
20. **low · Library search matches inside words.** "Pip" also returns Sela Om ("pips") and two art
    sheets ("pipes").

## What worked well

- `arrange_storyboard` saved 118 cards, their nesting and all guards in one call in 0.3 seconds.
- `preview` on every write made probing safe.
- Relationship errors explain themselves: `"keeps" goes from Character to Place, not from Character
  to Character`. So does an unknown route term, which lists the valid ones.
- Dossier and Lore cards with a `subject` reproduce the game's journal unlocks directly.
- `read_character` counts comic balloons as the character's lines.

## Verification

150 random playthroughs generated by Homeomorph's own content code were compared with
`read_experience` on the matching route: scenes, comics, journal notes, epilogue accounts and endings.
No expected text was missing and no text from another branch appeared. After the fixes the
route held only the player's choices and the server worked out the results. Missions, choices and result
passages were also checked in the workbench. The comic balloons still share one default position.

## Questions about the source

- Mara is 42 in the title illustration prompt and "in her thirties" in the reunion prompt.
- The Nacre Assembly has no content beyond its Convenor.
- `assets/comics/9.webp` is unused; the game shows `first-light.webp`. Only the latter was imported.
