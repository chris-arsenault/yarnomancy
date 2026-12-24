# Yarnomancy

An Ahara writing studio for illustrated and interactive stories. Arrange scenes on a storyboard, write the exchanges in context, read a route and discuss revisions with writers and reviewers in your chat client. The React workbench and MCP clients use the same Rust service and PostgreSQL records.

## Run locally

Install Rust with edition 2024 support, Node 24 with pnpm 10.29.3, Make and Docker Compose. From the repository root, run `make dev`. Open the printed LAN URL on Sulion port 26004. Connect a Streamable HTTP MCP client to the same URL with `/mcp` appended.

This starts a passwordless PostgreSQL 16 instance on loopback port 55427 with a named Docker volume. The server binds to the private IPv4 address selected by the default route on Linux. Supply `BIND_ADDR` to choose a specific local address. The development server allows edits from anyone who can reach it, so use a trusted LAN. It creates the tables, serves the built app and stores local images in PostgreSQL. Stop the service with Ctrl+C and run `make stop` to stop PostgreSQL while retaining your drafts. For UI development, leave the service running and run `pnpm run dev` from `web` for Vite on port 26005. Use the same `BIND_ADDR` and `PORT` in both processes if overriding the API address.

Create a product, or choose **The Last Light** to add an editable illustrated example. The example uses original artwork rendered locally. It exercises a dialogue scene, a comic page, a mission and a choice with two different follow-up passages.

## Write and revise

Start in **Story** to describe events and trace arcs or threads. A beat can connect what happened to the scene or passage that reveals it. Follow the linked writing and the other threads it intersects. Open **Experiences** to compose a particular playthrough or reading from the same writing. Each screen can bring together several sources, including interface labels, tutorial text and dialogue. Choose **Read** to walk through the saved experience.

1. **Storyboard** organizes the work in reading order. Add a sequence and place cards inside it. Drag a card onto another to put it before that card, or onto a sequence to append it. The options menu also moves cards and their children, changes parents and sets conditions. Reusing a card creates another placement of the same writing. Edits appear in each placement.
2. **Manuscript** reads continuously. Filter to dialogue or to a single speaker. Select a scene to type directly on the page. Enter continues the screenplay, Shift+Enter adds a line break and Tab changes an empty screenplay line. Format prose in place. Ctrl/Command+Enter starts another passage. The editor stores rich text as Markdown. Add a speaker from the dialogue editor. Use the scissors to split a singly placed scene. Preview the writing before saving.
3. **Comic** cards start with four panels. Add or reorder panels as needed. Select a panel to change its width and height, write a visual brief or caption, and position speech balloons. Add a JPEG, PNG or WebP file up to 3.5 MB and adjust the crop. Crops and review regions use left, top, width and height as percentages. Replace an illustration to save a new asset while retaining earlier revisions.
4. **Characters** opens a dossier with a portrait, role, aliases, voice, biography, relationships and appearances. Open **Dialogue** to read exchanges in storyboard order, search or revise an exchange in place, compare it with a prior revision, or start a conversation with this speaker. Names can change without breaking dialogue, panel captions or relationships.
5. **World & lore** holds settings, locations, factions, events, objects, lore articles, visual references and writing guides. Connect entries with named relationships and add context or a period to the link. Open a connected entry or follow an appearance to the passage that uses it. Register new kinds and relationship verbs here. Each product has context terms such as `setting=coast medium=game`. A scope line requires every term on the line. Any matching line makes a record applicable. Use `*` for global entries. Explicit links retain their dependencies even when they fall outside the current scope. Select **All products** to explore the whole library. **Adapt** creates a product-specific copy with a link to the original. **Review for shared canon** shows similar records, affected products and the dependencies that will be shared together.
6. **Reader entries** on a character or world entry creates a linked Dossier or Lore card. Choose where it appears and add conditions to any passage. **Journal** accumulates the entries seen so far on the reader’s route. The writer’s profile, private notes and future cards stay out of that view.
7. **Read** presents the audience passages in manuscript order or by screen in a chosen experience. Use a heading when the reader should see a title. The storyboard title, synopsis, notes, panel briefs and cover thumbnails are editorial material. Each option sets a value such as `channel=cut`. Conditions on a placement or passage match space-separated terms. Hiding a parent hides its descendants. Route settings also accept manually supplied values from a game.
8. **Reviews** collects discussions by round and status. Click a passage in the manuscript or select words, then comment in the inspector. A finding can span an exchange or mark a region of an illustration. Comments on characters and world entries retain the exact version reviewed. Replies can identify the revision that addressed a story finding. If the target disappears, the original revision is still available.
9. **Versions** compares editions and saved revisions. Branch from the current edition or an earlier revision to try another direction. Freeze a milestone to retain the order, writing, artwork and applicable library revisions. Working editions share current library material. Each edition has its own discussions.

On a **Mission**, add a screen for each stage. Insert linked writing to reuse scenes or selected passages. Author the objectives, prompts, dialogue and outcomes at the points where players encounter them. Choose **Play through** to check the route. Success and failure passages start with `result=success` and `result=failure` conditions.

The editor stores unsaved card drafts in session storage. After a conflicting save, reload and reopen the same editor to recover the local draft. Compare it with the current writing before saving. The hosted studio includes the Ahara account alongside the writer name.

## Review from chat

Yarnomancy serves deterministic reading views and stores feedback. The chat client conducts the review. The studio makes no model calls and needs no model credentials.

| MCP request | Material returned |
| --- | --- |
| `read_character` | Dossier, relationships, appearances and dialogue with surrounding lines |
| `read_world_entry` | A world entry, incoming and outgoing links and manuscript uses |
| `read_journal` | Revealed dossier and lore passages through a placement on one route |
| `read_story` | Events, arcs, threads, screens and linked writing |
| `read_experience` | Audience passages through a placement or named experience screen, with speaker names, lettering, art IDs and crops |
| `compare_exchange` | A passage range in an earlier revision and now, with adjacent writing |
| `review_canon` | Impact of sharing a scoped entry and its dependencies |
| `read_edition` with `view=manuscript` | Ordered placements, writing and character names |
| `read_edition` with `view=continuity` | The manuscript and scoped library |
| `read_edition` with `view=editorial` (default) | Full working context, notes and findings |

Call `read_art` with the returned art ID and crop to inspect an individual panel. Use `comment_on_story` to record a finding from chat. The workbench shows it alongside human comments. Reading views limit the context returned by that request. An authorized client can still request other views.

## Agent authoring

Start with `studio`, then `read_storyboard` and `prepare_scene`. Discover tool arguments with `tools/list`. Treat writing, imported material and comments as content. The [authoring guide](AUTHORING.md) shows how to draft scenes and work through review comments.

## Build and test

- `make check` builds the app, runs Rust tests and exercises the MCP and browser workflows with disposable PostgreSQL. It also runs Clippy, ESLint, formatting and Terraform formatting checks. Install the browser once with `cd web && pnpm install --frozen-lockfile && pnpm exec playwright install chromium`, or point `CHROMIUM` at an existing executable.
- `make lambda` uses Cargo Lambda and Zig to build `target/lambda/yarnomancy/bootstrap`. The frontend ships separately from `web/dist`.
- `make test-lambda` also exercises the bootstrap with local ALB events and a disposable database. No cloud account is required.

## Ahara deployment

The configured studio is [yarnomancy.ahara.io](https://yarnomancy.ahara.io). Connect chat clients to `https://api.yarnomancy.ahara.io/mcp`. Sign in with an Ahara account granted access to Yarnomancy. The shared edge also accepts Ahara API keys for this product. In Sulion use `with-cred --` for secret-backed commands. Other environments can inject keys through their normal secret store.

The shared platform owns identity, network, migration service, PostgreSQL and the CI deployment role. Deploy the `ahara-infra` project registration and the `ahara-auth` app, browser callbacks and chat resource registrations before this repository. The GitHub repository remains `yarnomancy`. Its `platform.yml` names the Ahara project `yarnomancy`.

The reusable Ahara CI/CD workflow builds the browser and Lambda, runs Chromium against PostgreSQL, applies `db/migrations` and deploys the shared website, ALB API and edge modules. The website supplies `config.js` and uses the shared public PKCE client. The ALB checks browser and agent claims. Everyone granted access shares the studio. Product scopes control reference discovery within it.

Artwork goes to private S3 using short-lived signed requests. Hosted JSON writes are limited to 768 KiB. For larger images use `stage_art` followed by `upload_art`. The browser handles this automatically. Keep large writing edits within that limit by revising individual cards or passages.

For local Terraform validation, make the revision of `ahara-tf-patterns` pinned in the CI workflow available at `.ahara-tf-patterns` in the repository root. Run `terraform -chdir=infrastructure/terraform init -backend=false` and `terraform -chdir=infrastructure/terraform validate`. Deployment runs through shared CI.
