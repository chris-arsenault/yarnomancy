# Writing over MCP

Connect to the studio's `/mcp` endpoint. Call `studio` to list the products, editions, library vocabulary, card kinds and passage types. Use the IDs returned by your studio in place of the placeholders below.

## Prepare the scene

Call `read_storyboard` with an edition ID. Its ordered placements refer to cards by page ID. A placement represents a use of that writing in a particular context. The same card can appear more than once.

Call `prepare_scene` with `edition` and `placement` to retrieve the current writing with neighboring cards, linked material, writing guides and review findings. Use `read_library` with the edition and a query for additional material. Read an image with `read_art` when the actual visual matters.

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

Separate paragraphs with a blank line. A heading begins with `# `. Lines begin with `@` and a unique character name or ID. Create the character first with `write_reference` if needed.

For structured writing, supply the page's `parts` instead of a script. Each part has a `kind` and `body`. A line uses a character ID in `speaker` and optionally a delivery `direction`. Use `refs` for related library IDs. A panel stores its visual brief in `body`, its lettering in `caption`, and the ID from `upload_art` in `art`. An option uses a `cue` such as `channel=cut`. A later passage or placement can require it in `guard`.

To revise an exchange, call `revise_passage` with `edition`, `expected`, `page_id` and the complete edited `part` including its ID. When replacing a card, preserve its page ID, version and the IDs of continuing passages. Script shorthand assigns fresh passage IDs. For a large change, `arrange_storyboard` accepts several revised or new pages with the complete ordered placement list in one transaction. Place each subtree immediately after its parent. Removing a placement removes that occurrence from the working manuscript.

Preview writing operations with `preview: true`. Preview writes roll back and the returned IDs are provisional. If a write conflicts, retrieve the current edition and reconcile the writing before resubmitting.

## Review the result

Read the audience view with `read_experience` through the intended placement and supply the selected route as an array of terms. For a blind reading, give a fresh chat client the edition, stopping placement ID and route. Have it use only `read_experience` and `read_art` with each panel's crop. For a wider review, call `read_edition` with `view` set to `manuscript`, `continuity` or `editorial`.

The chat client can submit a review with `comment_on_story`. Supply the edition head as `expected`, the finding as `body`, and the review round. Use `page_id`, `placement`, `part_id` and an optional `through` passage to target a particular exchange.

Retrieve findings with `read_review_findings`. Reply using `reply_to_finding` with the finding ID, the most recent reply ID as `last`, your explanation in `body`, status `ready` and the saved revision as `addressed`. A reviewer can resolve, reject or reopen the finding.

## Characters, world and lore

Create named objects with `write_reference`. A character’s page ID survives changes to their name, profile, relationships and artwork. Use that ID for dialogue and speaking panels. Preserve the returned version on edits. For example, a character living in a previously authored Place can use this page.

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
    "scopes": ["setting=bellwater"],
    "parts": [{"kind":"paragraph","body":"Her first crossing was in the laundry boat."}],
    "links": [{"verb":"lives in","target":"bellwater","detail":"Above the old quay"}]
  }
}
```

Call `read_character` with `edition` and `id` to read that character’s exchanges in order. Use the returned head, placement’s page ID and a complete dialogue part with `revise_passage`. For a world entry, use `read_world_entry` to inspect its links in both directions and where the manuscript uses it. World entries accept `profile.era` and `profile.aliases`. Link a Lore article to its subject with the relationship `about`. Use `define_kind` and `define_relationship` for setting-specific vocabulary.

For a reader-facing entry use `write_card` with kind `Dossier` and the character ID in `subject`, or kind `Lore` with a world entry ID in `subject`. Place the card at the reveal. Use `read_journal` with the same edition, route and stopping placement as `read_experience` to check what the reader knows. A reference comment uses `page_id` and `reference_version` with `comment_on_story`. Retrieve the reviewed text via `reference_revision` with `id` and `reference_version`.

To upload a hosted image above 550 KB, call `stage_art` with the size in bytes. PUT the exact bytes to the returned URL within five minutes using only the signed URL. Pass the returned stage ID to `upload_art` as `stage` to validate and store the image. A hosted `read_art` can return a smaller JPEG for review.
