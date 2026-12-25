# Writing over MCP

This guide is also the `read_manual` tool, whole or one section at a time with `topic`. Connect to the studio's `/mcp` endpoint. Call `studio` to list the worlds, manuscripts, editions, library vocabulary and card layouts. Use the IDs returned by your studio in place of the placeholders below.

## Choose the world and manuscript

A manuscript takes place in one world, and a world can hold many manuscripts. `studio` lists each manuscript with its ID and world.

Every ID is a readable slug, such as `the-low-gate`. The studio assigns it, from the title for a new page and the first words for a passage. An ID stays the same when the title or the words change. A card and its place in the story share one. A second thing with the same name ends in `-2`. Each edition names its manuscript as `product`. Use `create_world` and `start_manuscript` for new work.

Every library entry says where it applies in `scopes`:

| Scope | Applies to |
| --- | --- |
| `product=the-glass-frontier` | One manuscript |
| `world=bellwater` | Every manuscript in a world |
| `*` | Every world |

Reading with an `edition` returns only what applies to it, plus anything it refers to. Use `read_world` for what a whole world shares. A save warns when an entry links to one in another world, unless the link is `inspired by`.

Story responses omit empty fields. Send back only the fields you use.

## Name things and save them together

A `title` is a name of the card's own, such as `An empty boat`. Library entries, plans, acts, levels and cards outside a section need one. A card inside a level or section can go without, and is then known by its section and kind, such as `A room on land: Tutorial`. A save refuses a new title that repeats the section or another card, and a second untitled card of one kind in the same section. Combine those cards, or title each with what sets it apart. Instructions for a level fit in its Mission briefing or Mission, so they rarely need a card.

The studio assigns every ID. To let new things refer to each other in one save, give each any `id` you like and use it in the order, links, speakers, beats and destinations. It is a label for that request alone. `named` in the result gives the ID each label became. A new item has no `version`. For an edit, send back the version you read.

`arrange_storyboard` saves library entries in `references`, cards and plans in `pages`, and optionally a replacement `order` and plan IDs in remove_plans, all or nothing. Omit order when only the writing changes. `write_reference` takes several entries as `pages`. Order does not matter within a save, so entries can link to each other. A `preview` checks the whole request in the same way.

A save returns the new `head`, each card's ID and version, the `placements` it added or changed, and `warnings` about conditions that nothing in the story can satisfy, including ones this save broke on other cards. Saving one card also lists its `passages`, with the ID each was given. After saving several, read one with `prepare_scene` for its passage IDs.

## Fill the stages of a folder

A manuscript can define its own kinds of folder. A Level might have the stages Opening, Mission, Debrief and Journal. `read_index` returns the definitions in `types` and the stages without a card in `gaps`. An empty stage is somewhere to write next, not an error. A Sequence is a plain folder, with no stages, that holds anything in any order.

To fill a stage, call `write_card` with the folder in `parent` and the stage ID in `stage`. The stage decides where the card goes and which kinds it can be, so `kind` can be left out when there is only one.

```json
{"parent":"receiving-light","stage":"debrief","page":{"parts":[{"kind":"option","body":"Stay with the boats","cue":"stay=yes"}]}}
```

The card is known by its folder and stage, here `Receiving Light: Debrief`, and its ID is `receiving-light.debrief`. A stage that holds one card takes no title and refuses a second card, so edit the one that is there. Put a name the audience sees in the writing itself. A stage with `many` holds several cards, each with its own title. A Dossier or Lore card there is named after its subject.

In `arrange_storyboard`, give each entry of `order` its `parent` and `stage`. The folder itself is a page whose `kind` is the folder type, with a title and any `fields` the type has.

To give an existing Sequence a type, send that folder in `pages` with its new `kind`, and the whole `order` with a `stage` for each card inside. Do not resend the cards. A title that gives way to its stage is kept in the card's notes, and a card that moves from such a stage to another folder takes the stage's name as its title.

`define_folder_type` creates or replaces a type. Send all of its stages in order, each with `id`, `display`, `kinds` and optionally `many`. A stage can take another folder type, such as an Act whose one stage takes many Levels. Every folder of the type follows the change. A change that leaves a card without a stage is refused. Change a type only when asked to. Do not add a stage to make one card fit.

## Read only what you need

No read tool returns an entire manuscript or world library body in one call. Start with `read_index` to get the lightweight index of an edition or world: structure, placements, folder types, gaps, outcomes, findings, and header-only metadata with version tokens and derived stats. Pass `within` (a folder or card placement ID) to narrow `read_index` to one section; a partial index lists `placements` rather than `order`, because `arrange_storyboard` removes placements left out of the order it receives.

To read writing, call `read_pages` with up to 25 explicit IDs (cards, plans or library entries), `prepare_scene` for a single scene with full surrounding context, `read_story` with a required `within` folder (at most 25 placements), or `search` for compact passage and header matches across an edition or world. `read_library` and `read_world` always return headers only; fetch full entry bodies with `read_pages` or `read_world_entry`. `read_experience` returns bounded screen windows (`screens`, `toc`, `cursor`, `next`, `total`) so large manuscripts never exceed response limits.

## Follow the writing guides

Before drafting or reviewing, call `read_guides` with the edition. It returns the guides the authors wrote for this work in full, with the manuscript's own first, then its world's, then general ones. `use_when` says which tasks a guide is for. When two disagree, follow the narrower one. A review comment that relies on a guide should name it.

To add a guide, use `write_reference` with kind `Writing guide`, the task it is for in `synopsis` and the advice in `parts`.

## Prepare the scene

Every tool that works on a story takes a manuscript ID as `manuscript`, meaning its working edition. Supply `edition` for a particular version, or when a manuscript has several working editions.

Call `read_index`. Its ordered placements refer to cards by page ID. A placement represents a use of that writing in a particular context. The same card can appear more than once.

Call `prepare_scene` with `edition` and `placement` to retrieve the current writing with its enclosing `folder`, any author-only `Gameplay` cards for that folder (alongside the enemies or mechanics they reference), every card that can come right before or after it (`only_if` gives the route), linked material, writing guides, review findings and the plans that use the scene. It includes the card's version and the edition's `head`, which is all a save needs. Pass `guides` as false for later scenes, once you have read the guides. Use `read_library` with the edition and a query for additional material. Read an image with `read_art` when the actual visual matters.

## Choose a page layout

Call `read_page_kinds` to list layouts. Supply the exact kind to see its fields and the passages it allows. Each page has a kind, and a title when it has a name of its own. Each passage in parts has its own kind. Keep their IDs when editing. The workbench uses the same choices.

- Dialogue pairs lines with speakers and delivery directions, with action between them.
- Interlude lays out an illustrated break with a heading, image and narrative paragraphs.
- Mission briefing separates location, briefing, objectives, optional goals and instructions. Mission covers the play itself, including triggered dialogue, outcomes and endings.
- Gameplay holds an author-only mechanical plan for a level or encounter: fights, counted units or bosses, reinforcements, clocks, rules and conditional gameplay effects. Readers never see it, and `read_experience`, blind readings and `.yarn` exports leave it out.
- Comic lays out panels with art, captions, crops and balloons.
- Choice holds the prompt, answers, consequences and hidden results.
- Dossier and Lore reveal journal material. Interface and Tutorial hold player-facing labels and instructions.

Generic combines text, dialogue, pictures, panels and instructions. Use it directly for a one-off page. To give a recurring page its own name, call `define_page_kind` with a name, a built-in layout and optional text field labels. The layout defaults to Generic. Definitions are shared across manuscripts. Sequence is reserved for structure.

```json
{"name":"Field notebook","layout":"Prose","fields":["Station","Date"]}
```

Supply values in the page's `fields` object using the declared labels. Fields are visible to readers. Keep private information in notes. Use `subject` for a related library entry. For a recording, call `upload_audio` with base64 or a stage from `stage_art` and put the returned ID in the page's `audio` field. MP3, WAV and Ogg recordings up to 3.5 MB are supported. Put a transcript in the passages.

## Place a discovery or hold a draft

Choose a page kind for the content and a placement mode for each use. `write_card` accepts mode, parent and guard alongside a new page.

| Mode | How the reader encounters the page |
| --- | --- |
| ordered | In story order by default. A parent puts it inside a section. |
| unordered | Supply the level or section placement ID as parent. For campaign-wide availability leave parent empty and set game.anywhere to true. |
| unplaced | Available to authors until assigned. Leave parent empty. |

A condition can apply to either an ordered page or a discovery. This magazine is available anywhere on the level once power returns.

```json
{
  "edition":"the-glass-frontier-draft", "expected":12,
  "mode":"unordered", "parent":"the-lower-kitchen", "guard":"power=on",
  "page":{"kind":"Magazine","title":"Break room copy",
          "fields":{"Publication":"The Bulletin","Issue":"4"},
          "parts":[{"kind":"paragraph","body":"The night shift returns on Monday."}]}
}
```

`read_story` separates ordered cards, discoveries and unplaced pages. `read_experience` follows story order or a named experience. Use `read_discoveries` with the same route and optional `within` placement to see available finds. Pass their recovered placement IDs as `found` to `read_journal` with the ordered stopping placement. Each discovery requires its own ID, even when two share a subject.

To move an existing placement, preserve its ID and change its mode, parent or guard in the full `order` sent to `arrange_storyboard`. Include all discoveries and unplaced drafts in that list. Only the ordered placements need to follow reading order.

## Plan what a scene is for

A page can carry a private `purpose` with `wants` (who wants what from whom), `obstacle` (what makes it hard) and `change` (what is different at the end). The storyboard card shows the change. Readers never see any of it, and `read_experience` and the manuscript view leave it out.

## Record gameplay outcomes

Use a `Gameplay` card to keep mechanical descriptions separate from story prose. A manuscript can include a `Gameplay` stage in its Level folder type, or place a `Gameplay` card directly inside any folder. Readers never see a `Gameplay` card: `read_experience`, blind readings, `export_manuscript` and `export_campaign` exclude it, and audience screens cannot include it as a slot.

Two passage kinds record the mechanics alongside headings, paragraphs, notes and board images:

- `requirement` records a rule, constraint, clock, shift, boss mechanic or gameplay outcome. Put a short category in `cue` (such as `Combat`, `Map`, `Shift`, `Deadline`, `Hold` or `Teaches`), the mechanical statement in `body`, and optional `refs` or `guard`.
- `unit` records a counted enemy, boss, reinforcement, tower or other element. Put a library entry ID in `target` (for example an `Enemy` created with `define_kind` and `write_reference`), the number in `count`, a role or timing in `role` (such as `Initial`, `Boss`, `Reinforcement (round 5)` or `Wave 3`), and optional notes in `body` or `guard`.

```json
{
  "kind": "Gameplay",
  "synopsis": "First combat encounter on the market dock.",
  "parts": [
    {"kind": "requirement", "cue": "Combat", "body": "Yes — first fight; explain who the crew are fighting and why."},
    {"kind": "unit", "target": "retrieval-officer", "count": 2, "role": "Initial"},
    {"kind": "requirement", "cue": "Shift", "body": "Crossings shift at round 2."},
    {"kind": "requirement", "cue": "Deadline", "body": "7 rounds on Standard."},
    {"kind": "requirement", "cue": "Effect", "guard": "guard=yes", "body": "Field coordinator steps out of the fight."}
  ]
}
```

When you call `prepare_scene` on any card inside a folder, the studio automatically returns that folder, its `Gameplay` cards and every library entry those cards target or reference. `read_index` lists each `Gameplay` card's mechanical items in its stats so levels with or without combat stand out at a glance. A `guard` on a `requirement` or `unit` works with `follow_choice` and `check_story`, and `read_world_entry` lists every level where a targeted unit appears. Put game-wide combat rules and narrative constraints in a `Writing guide`.

## Write a complete scene

Use `write_card` with the current edition head as `expected`. For a new page the service assigns its ID, version, placement and passage IDs. Supply an optional parent placement to append to a sequence.

```json
{
  "edition": "the-glass-frontier-draft",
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

For structured writing, supply the page's `parts` instead of a script. Each part has a `kind` and `body`. A line uses a character ID in `speaker` and optionally a delivery `direction`. Use `refs` for related library IDs. An image stores alternative text in `alt` separately from the visible caption and private visual brief. A panel stores its visual brief in `body`, its lettering in `caption`, and the ID from `upload_art` in `art`. [Choices and conditions](#choices-conditions-and-endings) covers options and branches.

To link plan beats in the same save, add `beats` to `write_card`. Each item has a `beat` ID and `words` quoted from the one passage that shows it. Leave out `words` to link the whole card, and repeat a beat to select several passages.

```json
"beats": [{"beat":"the-bell-rings","words":"the bell rings below"}]
```

To revise an exchange, call `revise_passage` with `edition`, `expected`, `page_id` and the complete edited `part` including its ID. When replacing a card, preserve its page ID, version and the IDs of continuing passages. Script shorthand names passages from their words, so a line you leave alone keeps its ID and the beats linked to it. For a large change, `arrange_storyboard` accepts several revised or new pages with the complete ordered placement list in one transaction. Place each subtree immediately after its parent. Removing a placement removes that occurrence from the working manuscript.

A save checks everything before it changes anything, and returns the same warnings as a preview. Preview a large rearrangement with `preview: true`. Nothing is saved, so the result has no `head`. Until you save, the IDs in it are not reserved. If a write conflicts, retrieve the current edition and reconcile the writing before resubmitting.

## Choices, conditions and endings

An `option` is one answer the audience can choose. Its `body` is the answer, `cue` is the outcome it sets as `key=value`, and `caption` can say what is at stake. The options of one choice share a key. A card of kind `Choice` holds the options, and options can also sit inside a scene.

`guard` says when a passage, a `screen` or a placement appears:

| Condition | Appears when |
| --- | --- |
| `tram=ari` | That outcome happened |
| `tram=ari\|nera` | Either value of `tram` |
| `tram=ari\|medic=saved` | Either outcome, from different choices |
| `!tow=garden` | That outcome did not happen, which includes a choice not made |
| `tram=ari !tow=garden` | Both terms hold |

A placement also needs the conditions of its parents.

An `outcome` passage works out a result from earlier ones. The audience never sees it. Put the result in `cue`, what it means in `body` for other writers, and the rule in `guard`. The first outcome for a key that applies in story order wins, so finish with one that has no guard for the remaining case. Later guards use the result like any other outcome.

```json
[
  {"kind":"outcome","body":"Renn stays","cue":"renn=stays","guard":"tram=ari|medic=saved"},
  {"kind":"outcome","body":"Renn leaves","cue":"renn=leaves"}
]
```

Missions end with `result=success` or `result=failure`. Guard the `success` and `failure` passages, and anything that follows from them, with those terms.

Reading tools take a `route`, a list with one term for each choice made, each optional goal finished and the mission result. `sets` in `read_story` and `read_experience` gives the terms, and `ends` marks where a mission waits for its result. Results from `outcome` passages follow from the route. To check a branch on its own, put a result in the route and it replaces the rule.

To see what a choice does, call `follow_choice` with the key its answers share, such as `tram`. Each answer lists the writing it changes with the nearest first, with its distance from the choice in cards.

## Check the whole story

`check_story` plays the routes and reports facts, with no score. When there are more than 1000 routes it plays a fixed sample and `every` is false. Writing the sample missed is then listed as reached by 0 of 1000 and may still be reachable.

- Choices and results that nothing later depends on.
- Passages that no route reaches, or very few do, and cards with nothing written.
- Beats that no scene shows yet.
- Threads that share no beat with another plan and have no cause or consequence in one.
- Beats that nothing led to and that lead to nothing.
- Questions that are never answered, that only a discovery answers, or that a scene needs before the answer, with an example route. Each answer quotes the passages its beat selects.
- Words per route, and each character's lines, words and longest silence.

Some of these are intended. Treat the list as places to look, and change the story only for a problem you can describe from the reader's side. A report with nothing in it says the structure holds together. Whether the writing works takes a reader.

## Review the result

Read the audience view with `read_experience` through the intended placement and supply the selected route as an array of terms; page through large manuscripts using `cursor` and `next`, or pass `within` for one act alone. [Blind readings](#run-a-blind-reading) hold back what comes next. For editorial review of specific cards or chapters, fetch the structure with `read_index` and read target cards with `read_pages` or `prepare_scene`.

The chat client can submit a review with `comment_on_story`. For comments on a library entry, include its current version as `reference_version`. Supply the edition head as `expected`, the finding as `body`, and the review round. Use `page_id`, `placement`, `part_id` and an optional `through` passage to target a particular exchange.

Retrieve comments with `read_review_findings`. Supply `manuscript`, or leave it out for every manuscript, and set `status` to `open` for those still to address. Reply using `reply_to_finding` with the finding ID, the most recent reply ID as `last`, how you dealt with it in `body`, status `resolved`. Do not repeat the new wording. Use `rejected` for a comment that will not be done, and `ready` only when someone asked to check it themselves. Anyone can reopen it.

## Run a blind reading

`start_reading` prepares a reading for someone who does not know the story. Supply `route` for particular choices and `stops` for placement IDs to pause at. The result includes a `connect` address. A client connected there has only `continue_reading` and `read_art`, so it cannot look ahead. Give a fresh agent that address and the reading ID.

The reader calls `continue_reading` with the ID to get the first part. Each later call records `happening`, `wondering` and `expecting` for the part just read, with optional `stumbled` and `held` quoting the words that lost or held them, and returns the next part. Recorded notes cannot be changed. The last call returns `done`.

`read_readings` returns the notes at each stop beside the questions the plans leave open there. The result says whether the story was edited after the reading was set up.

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
    "scopes": ["world=bellwater"],
    "parts": [{"kind":"paragraph","body":"Her first crossing was in the laundry boat."}],
    "links": [{"verb":"lives in","target":"bellwater","detail":"Above the old quay"}]
  }
}
```

Call `read_character` with `edition` and `id` to read that character’s exchanges in order. Use the returned head, placement’s page ID and a complete dialogue part with `revise_passage`. For a world entry, use `read_world_entry` to inspect its links in both directions and where the manuscript uses it. World entries accept `profile.era` and `profile.aliases`. Link a Lore article to its subject with the relationship `about`. Use `define_kind` and `define_relationship` for setting-specific vocabulary.

`profile.importance` says how much story a character carries. It holds the ID of a tier listed under `importance` in `studio`, and the cast is ordered by the tier's rank, lowest first. Leave it out when it has not been decided. `define_importance` adds a tier, or changes the one whose `id` you supply. The whole studio shares the tiers, so ask before changing one. A tier can be deleted with `removed` once no character uses it.

For a reader-facing entry use `write_card` with kind `Dossier` and the character ID in `subject`, or kind `Lore` with a world entry ID in `subject`. Place the card at the reveal. Use `read_journal` with the same edition, route and stopping placement as `read_experience` to check what the reader knows. A reference comment uses `page_id` and `reference_version` with `comment_on_story`.

To upload a hosted image above 550 KB, call `stage_art` with the size in bytes. PUT the exact bytes to the returned URL within five minutes using only the signed URL. Pass the returned stage ID to `upload_art` as `stage` to validate and store the image. A hosted `read_art` can return a smaller JPEG for review.

## Follow a thread across scenes

Write an `Event`, `Arc` or `Thread` with `write_card`. The edition retains these plans separately from the storyboard. Write what happens in the body of each `beat`. Put the fictional time in `cue`. A thread or arc beat can refer to an Event plan by ID in `event`. Link the reveal using the placement ID in `destination` and optionally select passages on that placement by ID. An unlinked beat can exist before a scene is written.

Use `read_plans` with an optional plan ID to follow the writing, intersections and placement distances. The number of intervening cards uses the supplied route in storyboard order. A plan's step order is independent of its reveals. Use `prepare_scene` to see which plans and missions use a placement. Keep those links current when splitting or removing writing. Use `arrange_storyboard` to update affected plans and placements together. When a save removes writing that a beat links to, the beat loses that link and the result has a warning. A screen source has to be relinked first, because the audience sees it.

## Connect the threads

A story holds together when its threads act on each other. Two fields on a beat record that.

- `threads` lists the IDs of the other arcs and threads the same beat belongs to. When Mara counts Nera as the fifth, that is one beat in Mara's arc, Nera's arc and the thread about the count. Write it once in the plan it matters to most, and list the others. `read_plans` shows it in all of them, with `shared_from` where another plan holds it. Edit it in that plan.
- `because` lists the IDs of the earlier beats that led to this one, in any thread or Event. Name what made it happen. Something that only came before is not a cause.

```json
[
  {"kind":"Thread","title":"The count","id":"count","parts":[
    {"kind":"beat","id":"fifth","body":"Mara counts Nera as the fifth.","threads":["mara","nera"]}]},
  {"kind":"Arc","title":"Mara","id":"mara","parts":[
    {"kind":"beat","id":"stay","body":"Mara holds the door for five.","because":["fifth"]}]},
  {"kind":"Arc","title":"Nera","id":"nera","parts":[]}
]
```

A save warns about new beats with no `because`, except the one that opens a thread and the beats of an Event. Add the cause where there is one. Where nothing caused the beat, consider whether the story needs it. Removing a plan leaves its shared beats in the next thread they belong to. Causes cannot form a circle.

To connect a story written without these, read all of its plans together. Merge beats that describe the same moment by keeping one, listing the other threads in it and deleting the copies. Then add causes, starting with those that cross from one thread to another.

## Track what the audience knows

A beat can take part in a question. Set `role` to `raises`, `hints`, `answers` or `needs`, and write the question in `question`. Use the same words in every beat about it. `learner` is the character who learns the answer, and leaving it out means the audience. Link the beat to its scene with `destination`, and select the lines that do it in `passages`. A beat with selected lines counts only on routes that show one of them.

```json
[
  {"kind":"beat","body":"The bell rings in an empty tower.","role":"raises","question":"Who rang the bell?","destination":"TOWER"},
  {"kind":"beat","body":"The rope is tied to the tide gate.","role":"answers","question":"Who rang the bell?","destination":"GATE"},
  {"kind":"beat","body":"The crew stops waiting for a ringer.","role":"needs","question":"Who rang the bell?","destination":"QUAY"}
]
```

`prepare_scene` returns `knowledge`: what the audience and each character know, or are still wondering, on arriving at that scene. `check_story` reports the gaps.

## Build the audience view

A Mission can combine original writing with linked passages. Start a stage with a `screen` and follow it with writing such as a briefing, an objective, instructions or dialogue. Use a `slot` to draw from an existing scene or another non-mission card. An `objective` is a goal the player must meet. An `optional` passage is one they may, with its label in `body`, what is at stake in `caption` and the outcome of finishing it in `cue`, such as `medic=saved`. Guard what follows with that term, and what follows from leaving it undone with `!medic=saved`. A guard on a screen applies to the whole stage. For example, use `result=success` on the victory stage and `result=failure` on the retry stage.

Write separate Experience plans for each audience path. The following page groups a line and the interface text visible beside it, then shows a mission. Use placement IDs from `read_index` and passage IDs from `prepare_scene`. Omitting `passages` includes the full visible source. Slots follow their authored order, and selected passages within a slot follow source order.

```json
{
  "kind": "Experience",
  "title": "First play",
  "parts": [
    {"kind":"screen","id":"intro","body":"Before the first move","cue":"Level opens"},
    {"kind":"slot","destination":"the-low-gate","passages":["is-it-open"]},
    {"kind":"slot","destination":"unlock-menu","passages":["open-the-gate"]},
    {"kind":"screen","id":"turn","body":"First turn"},
    {"kind":"slot","destination":"MISSION_PLACEMENT"}
  ]
}
```

Give a fresh review client only the edition ID, Experience ID, stopping screen ID and route. It can call `read_experience` with `edition`, `experience`, `screen` and `route`. The result groups visible passages by screen, from the first through that one. Pass a screen ID as `within` for one screen alone. It omits triggers, hidden screens, author notes and visual briefs. Its IDs come from titles, so use `start_reading` for someone who must not see those. This view includes only authored material. Add any player-visible prompts, hints and unlock labels to the appropriate screens.

For comics, set panel `span` in sixths of the page width and `height` from 1 to 4. Each item in `balloons` has a `body`, optional character ID in `speaker`, and `x` and `y` positions. These are percentages of the free space around the balloon: 0 touches the left or top edge, 50 is centred and 100 touches the right or bottom edge. Vary them so speech reads in order and leaves faces clear. The reader receives the speech and resolved names. Keep the art direction in the panel body. Plan the shot with `framing` (how close), `angle` (seen from where) and `focus` (the one thing to notice). Upload a rough sketch as the panel's art to try a layout, and replace it with the final picture later.

## Export a game campaign and write banter

Use a Mission placement per level. In a folder with stages, the folder is the level: its ID is the key, its title is the public title, and its `Location` field is the location. A journal card in its stages unlocks when the level is complete. Elsewhere, give the Mission a stable key, a public title and a location under game. Use the same character key on each Dossier placement for that person. Use game.after on a journal placement for the level that unlocks it. Internal titles remain editorial.

On each Experience screen, set game.stage to opening, introduction, briefing, gameplay, debrief, interlude or ending. Add game.level for the five level stages. Arrange slots in the order the player should see them. Give objectives a game.key. Put game.trigger on the writing that follows an event. The game defines the event names. Declare external facts in game.inputs and mechanical consequences in game.consumes as lists of key=value terms. Use normal outcome passages for the rules. Review those links with `follow_choice` and `check_story`.

An unordered Dialogue placement with game.banter set to true is an incidental exchange. Its speakers determine who must be available. Use ordinary lines, actions and delivery directions. Other unordered pages are discoveries. Set game.after to a completed level key, game.site to a fixed discovery site, and guard to a condition as needed. To preview these with `read_discoveries`, pass completed level keys in completed and pass banter as true to include exchanges.

Pass an Experience ID to `start_reading` as experience to use screen stops. Each key of encounters is a screen ID and its value is a list of optional placement IDs to read there. Omit encounters for a reading of the required writing alone. The reading preserves the screen content from the moment it was created.

Use `freeze_milestone` and pass the frozen edition ID and the Experience ID to `export_campaign`. Append each chunk verbatim and send back record and offset from next until next is absent. Save the result with the .yarn extension.

## Export a manuscript for print layout

Call `export_manuscript` with `manuscript` (working edition) or `edition` (any working edition or frozen milestone). Like `export_campaign`, it streams content-addressed NDJSON records with SHA-256 digests (`record` 0 is the `manuscript` JSON; records `1..N` are the referenced image and audio assets). Pass include_assets as false to fetch only the manuscript JSON record when a downstream tool already caches assets by ID or digest.

The `manuscript` JSON preserves every stable placement ID, `page_id`, `version`, passage `id`, and asset ID across folders, prose paragraphs, reader-visible `annotation` parts, illustrations (with semantic `treatment`: `inline`, `plate`, or `opener`), ordered `eras`, and curated `library` entries, while stripping private studio material (`note`, `purpose`, `Gameplay` cards, `Writing guide` entries, plans, unplaced drafts, and review comments).

For round-trip copy-fitting from a print layout app, bind laid-out blocks to (`page_id`, `id`) and use sync.edition and sync.expected (the edition head) to push text tweaks back via `revise_passage` on a working edition, then re-export with include_assets set to false to refresh layout without losing formatting overrides.

## Name a version

Autosave updates the open draft in place. The numbers in `head` and `version` guard against conflicting edits. Keep the latest ones for the next save.

Use `freeze_milestone` with edition, expected and name to preserve the text, storyboard, plans and library exactly as they are. Use `branch_edition` with the same fields to create an independent working copy that uses live shared knowledge. Choose either source from `studio`. When there are several working editions, name the one to edit by its edition ID.

Compare a passage or range with `compare_exchange` using edition, other (the other edition ID), page_id, part_id and optionally through.

## Share knowledge

Use `write_reference` with the entry, its version and its complete scopes list. Include each world or manuscript that should share it. Use ["*"] alone for everywhere. An entry linked from another one keeps its own scope and appears as linked material. To share several entries directly, send them together in pages.
