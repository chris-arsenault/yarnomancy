# Yarnomancy

An Ahara writing studio for illustrated and interactive stories. Arrange scenes on a storyboard, write the exchanges in context, read a route and discuss revisions with writers and reviewers in your chat client. The React workbench and MCP clients use the same Rust service and PostgreSQL records.

## Run locally

Install Rust with edition 2024 support, Node 24 with pnpm 10.29.3, Make and Docker Compose. From the repository root, run `make dev`. Open the printed LAN URL on Sulion port 26004. Connect a Streamable HTTP MCP client to the same URL with `/mcp` appended.

This starts a passwordless PostgreSQL 16 instance on loopback port 55427 with a named Docker volume. The server binds to the private IPv4 address selected by the default route on Linux. Supply `BIND_ADDR` to choose a specific local address. The development server allows edits from anyone who can reach it, so use a trusted LAN. It creates the tables, serves the built app and stores local images in PostgreSQL. Stop the service with Ctrl+C and run `make stop` to stop PostgreSQL while retaining your drafts. For UI development, leave the service running and run `pnpm run dev` from `web` for Vite on port 26005. Use the same `BIND_ADDR` and `PORT` in both processes if overriding the API address.

Name a world, and the first manuscript that takes place in it if you have one in mind. A new studio is empty. Every world, manuscript and guide is content in the database.

On an existing local database, stop older writers before starting the new server. Migration 005 takes each edition’s current pages, preserves frozen libraries and converts old tags to explicit manuscript scopes. The previous tables are archived once in `pre_005` for rollback. The rollback script refuses to discard later writing. Apply each migration or rollback in one transaction.

## Worlds, manuscripts and versions

The header has a selector for each. A manuscript takes place in one world, and a world can hold many manuscripts. Choose **All of** the world to open its own page and work on what its manuscripts share, or **General** for what applies in every world. Each menu creates, renames, deletes and restores its own kind of thing.

**Cast**, **Lore** and **Guides** show what applies to the selected manuscript: its own entries, its world's and general ones. Lists are grouped that way, and the + beside each group adds to it. **This manuscript**, **This world** and **Everywhere** set where an entry applies. Use **Choose…** to share with several worlds or manuscripts.

## Deliver a game

Bind Mission placements and Experience screens to game keys in the workbench. The **Banter** and **Discoveries** tabs hold optional writing. Use **Check** to start an Experience reading with a selected route and optional encounters. Freeze a milestone, select its Experience on the storyboard and use **Export .yarn**. The [campaign library](runtime/README.md) includes the package specification, the MCP download command and Vite integration.

## Write and revise

Writing saves in place as you type. Name a version when you want to keep or compare it. The status bar shows whether everything is saved and what Undo will take back. Ctrl/Command+Z works across the whole studio. Ctrl/Command+K finds a scene, a line, a character or a place. Right-click a card, or use its menu, for everything that can be done to it.

Use **More** above the storyboard to start **Discoveries**, pages found by exploring an act or section, **Banter**, or **Unplaced** drafts awaiting a home. Each gets its own tab once it holds a page. Choose **Placement** in a page's menu to move it and **Show only if…** to add a condition. The same menu has **Add purpose**, private notes on what a scene is for. Neighbouring character and lore reveals fold into one **Reveals** row in the outline and on the storyboard. In the reader, open a discovery to add it to the journal for this reading session.

Use **Define page kind** in the page menu to reuse a layout with your own text fields. **Generic** combines writing, pictures, panels and dialogue. A level can contain an ordered introduction alongside independent discoveries such as Dog tag and Oral history. Link both to the same character to keep the biography and spoken account separate. Use Illustration for a complete printed page with its own alt text and Comic for individually editable panels.

1. **Storyboard** shows every scene in story order, grouped by act. Drag cards to rearrange them. Double-click one to open it in Pages. **Show again later** places the same writing a second time, and edits appear in both places. Use the tabs above the board to arrange the same scenes for a particular audience or playthrough, screen by screen.
2. **Pages** lays out the manuscript by page kind. Dialogue pairs each line with its speaker and direction. Interludes combine a location, illustration and narration. A mission briefing separates objectives from instructions. Click and type. Enter on an empty line starts dialogue, and after a line it continues the conversation with the next speaker. Type `@Name:` to give someone a line, Tab changes an empty line between dialogue, action and heading, and Backspace joins lines. Click a name to change who speaks. Paste a script to turn it into lines. Start a pasted line with `@Name:` to add someone new to the cast. Prose keeps its formatting as Markdown.
3. **Comic pages** are edited as pages. Drag the gaps between panels to resize them, drag speech into place, and type captions on the panel. Add a JPEG, PNG or WebP picture up to 3.5 MB and reframe it from the panel menu.
4. **Missions** run from briefing through goals and play to an ending, with success and failure side by side. **Optional goals** set an outcome when the player finishes them. **Gameplay** cards hold author-only mechanical plans beside them—fights, counted units, bosses, clocks and rules—hidden from readers and exports, and surfaced automatically when drafting any scene in the same level. **Player choices** each name the scene they lead to. A scene or line can follow any of several answers, or appear only if something did not happen. A **Result** works out what earlier choices add up to, and the audience never sees it.
5. **Cast** and **Lore** hold characters, places, lore and their relationships. Give a character an **importance** to group and order the cast. The whole studio shares the tiers, and **Edit tiers** in the same menu renames, ranks, adds or deletes them. A character's lines are listed in story order and can be edited there. **What the audience learns** reveals a journal entry after a scene. **Everywhere** shares the selected entry. The things it links to remain visible as linked material and keep their own scopes. Deleting an entry leaves the lines that name it as they are. Restore it from **Deleted** at the end of the list.
6. **Threads** lays each thread, character arc and event against the scenes. Click an empty cell to add a beat and drag a beat to another scene. **Also part of** puts one beat in several threads, and their lines meet there. **Because of** names the beats that led to it, drawn as arrows. Scenes with no beats fold into a `>|<` strip. Hover for their names or click to open it. The last column holds what the audience has not been shown.
7. **Read** plays the story as the audience meets it, stopping at choices and mission endings. Titles, notes, synopses and art briefs stay hidden. Use a heading when the audience should see a title.
8. **Comments** sit beside the line they are about. Comment on a line, a range, a scene, part of a picture, a character or a thread. The counts above the outline list open, ready to check and finished comments for the whole story.
9. **Guides** hold style rules, voice notes and review checklists. Write one or bring in a text or Markdown file. Agents call `read_guides` to get the ones that apply. The studio comes with none of its own.
10. Use the version menu to create a named edition. **Try a different version** branches your writing and continues to use the live library. **Freeze a copy** keeps the current order, writing, plans, artwork and library together. **See what changed** compares two named editions.

When someone else, or an agent, changes the same story, their changes appear alongside yours. The studio checks every ten minutes, when you press the reload button in the header, and as soon as something you do meets a newer version. If you both changed the same line, the line shows both and asks which to keep. Unsaved writing is kept in the browser and restored when the story is next opened there.

## Review from chat

Yarnomancy serves deterministic reading views and stores feedback. The chat client conducts the review. The studio makes no model calls and needs no model credentials.

| MCP request | Material returned |
| --- | --- |
| `read_character` | Dossier, relationships, appearances and dialogue with surrounding lines |
| `read_world_entry` | A world entry, incoming and outgoing links and manuscript uses |
| `define_page_kind` | Name a page kind, reuse a layout and declare optional text fields |
| `read_discoveries` | Preview finds available in a level on a route |
| `read_journal` | Revealed entries through a placement, including discoveries supplied in found |
| `upload_audio` | Attach a supplied MP3, WAV or Ogg recording by asset ID |
| `read_story` | Story order, discoveries and unplaced pages, every branch included |
| `read_plans` | Events, arcs, threads, screens and linked writing |
| `read_experience` | Audience passages through a placement or named experience screen, with speaker names, lettering, art IDs and crops |
| `compare_exchange` | A passage range across two named editions, with adjacent writing |
| `read_guides` | The writing guides that apply to a manuscript, in full |
| `read_world` | Knowledge a whole world shares, and its manuscripts |
| `read_manual` | How to use the studio over MCP, whole or by topic |
| `read_page_kinds` | Available page layouts, allowed passages and fields for a particular kind |
| `read_edition` with `view=manuscript` | Ordered placements, writing and character names |
| `read_edition` with `view=continuity` | The manuscript and scoped library |
| `read_edition` with `view=editorial` (default) | Full working context, notes and findings |

Call `read_art` with the returned art ID and crop to inspect an individual panel. Use `comment_on_story` to record a finding from chat. The workbench shows it alongside human comments. Reading views limit the context returned by that request. An authorized client can still request other views.

## Agent authoring

Start with `studio`, which lists manuscripts with their open comment counts. Pass a manuscript ID as `manuscript` to work on its working edition, or `edition` for a particular version. Then use `read_storyboard` and `prepare_scene`. Use `read_page_kinds` for page fields and `write_reference` to change where an entry applies. `tools/list` describes the operations, and `read_manual` returns the guide below. Treat writing, imported material and comments as content. The [authoring guide](AUTHORING.md) shows how to draft scenes and work through review comments.

## Build and test

- `make check` builds the app, runs Rust tests and exercises the MCP and browser workflows with disposable PostgreSQL. It also runs Clippy, ESLint, formatting and Terraform formatting checks. Install the browser once with `cd web && pnpm install --frozen-lockfile && pnpm exec playwright install chromium`, or point `CHROMIUM` at an existing executable.
- `make lambda` uses Cargo Lambda and Zig to build `target/lambda/yarnomancy/bootstrap`. The frontend ships separately from `web/dist`.
- `make test-lambda` also exercises the bootstrap with local ALB events and a disposable database. No cloud account is required.

## Ahara deployment

The configured studio is [yarnomancy.ahara.io](https://yarnomancy.ahara.io). Connect chat clients to `https://api.yarnomancy.ahara.io/mcp`. Sign in with an Ahara account granted access to Yarnomancy. The shared edge also accepts Ahara API keys for this product. In Sulion use `with-cred --` for secret-backed commands. Other environments can inject keys through their normal secret store.

The shared platform owns identity, network, migration service, PostgreSQL and the CI deployment role. Deploy the `ahara-infra` project registration and the `ahara-auth` app, browser callbacks and chat resource registrations before this repository. The GitHub repository remains `yarnomancy`. Its `platform.yml` names the Ahara project `yarnomancy`.

The reusable Ahara CI/CD workflow builds the browser and Lambda, runs Chromium against PostgreSQL, applies `db/migrations` and deploys the shared website, ALB API and edge modules. The website supplies `config.js` and uses the shared public PKCE client. The ALB checks browser and agent claims. Everyone granted access shares the studio. Product scopes control reference discovery within it.

Artwork goes to private S3 using short-lived signed requests. Hosted JSON writes are limited to 768 KiB. For larger files use `stage_art` followed by `upload_art` or `upload_audio`. The browser handles this automatically. Keep large writing edits within that limit by revising individual cards or passages.

For local Terraform validation, make the revision of `ahara-tf-patterns` pinned in the CI workflow available at `.ahara-tf-patterns` in the repository root. Run `terraform -chdir=infrastructure/terraform init -backend=false` and `terraform -chdir=infrastructure/terraform validate`. Pushing `main` deploys through shared CI. `make deploy` runs the same steps from a workstation that already has AWS access.

## License

[MIT](LICENSE)
