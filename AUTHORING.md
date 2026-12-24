# Writing over MCP

Connect to the studio's `/mcp` endpoint. Call `studio` to list the worlds, manuscripts, editions, library vocabulary, card kinds and passage types. Use the IDs returned by your studio in place of the placeholders below.

## Choose the world and manuscript

A manuscript takes place in one world, and a world can hold many manuscripts. `studio` lists each manuscript with its ID and world. Each edition names its manuscript as `product`. Use `create_world` and `start_manuscript` for new work.

Every library entry says where it applies in `scopes`:

| Scope | Applies to |
| --- | --- |
| `product=MANUSCRIPT_ID` | One manuscript |
| `world=WORLD_ID` | Every manuscript in a world |
| `*` | Every world |

Reading with an `edition` returns only what applies to it, plus anything it refers to. Use `read_world` for what a whole world shares.

Empty fields are left out of every response. Send back only the fields you use.

## Follow the writing guides

Before drafting or reviewing, call `read_guides` with the edition. It returns the guides the authors wrote for this work in full, with the manuscript's own first, then its world's, then general ones. `use_when` says which tasks a guide is for. When two disagree, follow the narrower one. A review comment that relies on a guide should name it.

To add a guide, use `write_reference` with kind `Writing guide`, the task it is for in `synopsis` and the advice in `parts`.

## Prepare the scene

Every tool that works on a story takes a manuscript ID as `manuscript`, meaning its working edition. Supply `edition` for a particular version, or when a manuscript has several working editions.

Call `read_storyboard`. Its ordered placements refer to cards by page ID. A placement represents a use of that writing in a particular context. The same card can appear more than once.

Call `prepare_scene` with `edition` and `placement` to retrieve the current writing with every card that can come right before or after it (`only_if` gives the route), linked material, writing guides and review findings. Use `read_library` with the edition and a query for additional material. Read an image with `read_art` when the actual visual matters.

## Write a complete scene

Use `write_card` with the current edition head as `expected`. For a new page the service assigns its ID, version, placement and passage IDs. Supply an optional parent placement to append to a sequence.

```json
{
  "edition": "EDITION_ID",
  "expected": 12,
  "page": {
    "kind": "Scene",
    "title": "On the ferry",
    "synopsis": "A passenger recognizes the old harbor."
  },
  "script": "# EXT. FERRY DECK\n\nThe bell rings below the hull.\n\n@Finn (to Eda): Did you hear that?"
}
```

Separate paragraphs with a blank line. A heading begins with `# `. Lines begin with `@` and a character name, one of their other names or an ID. Create the character first with `write_reference` if needed.

For structured writing, supply the page's `parts` instead of a script. Each part has a `kind` and `body`. A line uses a character ID in `speaker` and optionally a delivery `direction`. Use `refs` for related library IDs. A panel stores its visual brief in `body`, its lettering in `caption`, and the ID from `upload_art` in `art`. An option uses a `cue` such as `channel=cut`. A later passage or placement can require it in `guard`.

To revise an exchange, call `revise_passage` with `edition`, `expected`, `page_id` and the complete edited `part` including its ID. When replacing a card, preserve its page ID, version and the IDs of continuing passages. Script shorthand assigns fresh passage IDs. For a large change, `arrange_storyboard` accepts several revised or new pages with the complete ordered placement list in one transaction. Place each subtree immediately after its parent. Removing a placement removes that occurrence from the working manuscript.

Preview writing operations with `preview: true`. Nothing is saved, so the result has no `head` and new IDs are provisional. If a write conflicts, retrieve the current edition and reconcile the writing before resubmitting.

## Review the result

Read the audience view with `read_experience` through the intended placement and supply the selected route as an array of terms. For a blind reading, give a fresh chat client the edition, stopping placement ID and route. Have it use only `read_experience` and `read_art` with each panel's crop. For a wider review, call `read_edition` with `view` set to `manuscript`, `continuity` or `editorial`.

The chat client can submit a review with `comment_on_story`. Supply the edition head as `expected`, the finding as `body`, and the review round. Use `page_id`, `placement`, `part_id` and an optional `through` passage to target a particular exchange.

Retrieve comments with `read_review_findings`. Supply `manuscript`, or leave it out for every manuscript, and set `status` to `open` for those still to address. Reply using `reply_to_finding` with the finding ID, the most recent reply ID as `last`, how you dealt with it in `body`, status `resolved` and the saved revision as `addressed`. Do not repeat the new wording. Use `rejected` for a comment that will not be done, and `ready` only when someone asked to check it themselves. Anyone can reopen it.

## Characters, world and lore

Create named objects with `write_reference`. A character’s page ID survives changes to their name, profile, relationships and artwork. Use that ID for dialogue and speaking panels. Preserve the returned version on edits. To delete an entry, send it back with `removed` set to `true`. Lines that name it keep the name, frozen editions are unchanged, and `false` restores it. For example, a character living in a previously authored Place can use this page.

```json
{
  "page": {
    "id": "eda",
    "kind": "Character",
    "title": "Eda",
    "profile": {
      "role": "Ferry pilot",
      "aliases": "Captain Vale",
      "voice": "Gives orders as questions."
    },
    "scopes": ["world=WORLD_ID"],
    "parts": [{"kind":"paragraph","body":"Her first crossing was in the laundry boat."}],
    "links": [{"verb":"lives in","target":"bellwater","detail":"Above the old quay"}]
  }
}
```

Call `read_character` with `edition` and `id` to read that character’s exchanges in order. Use the returned head, placement’s page ID and a complete dialogue part with `revise_passage`. For a world entry, use `read_world_entry` to inspect its links in both directions and where the manuscript uses it. World entries accept `profile.era` and `profile.aliases`. Link a Lore article to its subject with the relationship `about`. Use `define_kind` and `define_relationship` for setting-specific vocabulary.

For a reader-facing entry use `write_card` with kind `Dossier` and the character ID in `subject`, or kind `Lore` with a world entry ID in `subject`. Place the card at the reveal. Use `read_journal` with the same edition, route and stopping placement as `read_experience` to check what the reader knows. A reference comment uses `page_id` and `reference_version` with `comment_on_story`. Retrieve the reviewed text via `reference_revision` with `id` and `reference_version`.

To upload a hosted image above 550 KB, call `stage_art` with the size in bytes. PUT the exact bytes to the returned URL within five minutes using only the signed URL. Pass the returned stage ID to `upload_art` as `stage` to validate and store the image. A hosted `read_art` can return a smaller JPEG for review.

## Follow a thread across scenes

Write an `Event`, `Arc` or `Thread` with `write_card`. The edition retains these plans separately from the storyboard. Give each `beat` a stable ID and write what happens in its body. Put the fictional time in `cue`. A thread or arc beat can refer to an Event plan by ID in `event`. Link the reveal using the placement ID in `destination` and optionally select passages on that placement by ID. An unlinked beat can exist before a scene is written.

Use `read_plans` with an optional plan ID to follow the writing, intersections and placement distances. The number of intervening cards uses the supplied route in storyboard order. A plan's step order is independent of its reveals. Use `prepare_scene` to see which plans and missions use a placement. Keep those links current when splitting or removing writing. Use `arrange_storyboard` to update affected plans and placements together.

## Build the audience view

A Mission can combine original writing with linked passages. Start a stage with a `screen` and follow it with writing such as a briefing, an objective, instructions or dialogue. Use a `slot` to draw from an existing scene or another non-mission card. A guard on a screen applies to the whole stage. For example, use `result=success` on the victory stage and `result=failure` on the retry stage.

Write separate Experience plans for each audience path. The following page groups a line and the interface text visible beside it, then shows a mission. Use placement IDs from `read_storyboard` and passage IDs from `prepare_scene`. Omitting `passages` includes the full visible source. Slots follow their authored order, and selected passages within a slot follow source order.

```json
{
  "kind": "Experience",
  "title": "First play",
  "parts": [
    {"kind":"screen","id":"intro","body":"Before the first move","cue":"Level opens"},
    {"kind":"slot","destination":"SCENE_PLACEMENT","passages":["LINE_ID"]},
    {"kind":"slot","destination":"MENU_PLACEMENT","passages":["UNLOCK_LABEL_ID"]},
    {"kind":"screen","id":"turn","body":"First turn"},
    {"kind":"slot","destination":"MISSION_PLACEMENT"}
  ]
}
```

Give a fresh review client only the edition ID, Experience ID, stopping screen ID and route. It can call `read_experience` with `edition`, `experience`, `screen` and `route`. The result groups visible passages by screen through that point. It omits planning names, triggers, hidden screens, author notes and visual briefs. This view includes only authored material. Add any player-visible prompts, hints and unlock labels to the appropriate screens.

For comics, set panel `span` in sixths of the page width and `height` from 1 to 4. Each item in `balloons` has a `body`, optional character ID in `speaker`, and `x` and `y` positions as percentages. The reader receives the speech and resolved names. Keep the art direction in the panel body.

## Review a revision

Use `compare_exchange` with `edition`, `page_id`, `part_id`, optional `through` and the earlier edition revision in `at`. The response includes the selected range in both versions, the cast and neighboring passages. Replace the complete page in one `write_card` call when revising several lines together.

Set `scopes` to `["product=MANUSCRIPT_ID"]` for inventions that belong to one manuscript. A new adaptation may link to the original with `inspired by`. Before recommending it for shared canon, inspect `review_canon` with the entry ID. Then call `promote_reference` with the entry's version and the returned `versions` to share it and what it links to.
