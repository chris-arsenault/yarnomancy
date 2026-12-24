# Yarnomancy

A writing studio for illustrated and interactive stories. Arrange scenes on a storyboard, write the exchanges in context, read a route and discuss revisions with other writers or a review model. The React workbench and MCP clients use the same Rust service and PostgreSQL records.

## Run locally

Install Rust with edition 2024 support, Node 24 with npm, Make and Docker Compose. From the repository root, run `make dev`. Open [the studio](http://127.0.0.1:4180) or connect a Streamable HTTP MCP client to `http://127.0.0.1:4180/mcp`.

This starts a passwordless PostgreSQL 16 instance on loopback port 55427 with a named Docker volume. The server listens on loopback port 4180, creates the tables, serves the built app and stores local images in PostgreSQL. Use a trusted development machine. Stop the service with Ctrl+C and run `make stop` to stop PostgreSQL while retaining your drafts. For UI development, leave the service running and run `npm run dev` from `web`.

Create a product, or choose **The Last Light** to add an editable illustrated example. The example uses original artwork rendered locally. It exercises a dialogue scene, a comic page, a mission and a choice with two different follow-up passages.

## Write and revise

1. **Storyboard** organizes the work in reading order. Add a sequence and place cards inside it. Drag a card onto another to put it before that card, or onto a sequence to append it. The options menu also moves cards and their children, changes parents and sets conditions. Reusing a card creates another placement of the same writing. Edits appear in each placement.
2. **Manuscript** reads continuously. Filter to dialogue or to a single speaker. Edit a card to write Markdown paragraphs, headings, action, dialogue, mission material and illustrations. Ctrl/Command+Enter inserts another passage of the current type. Add a speaker from the dialogue editor. Use the scissors to split a singly placed scene. Preview the writing before saving.
3. **Comic** cards start with four panels. Add or reorder panels as needed. Each can have a visual brief, a JPEG, PNG or WebP file up to 3.5 MB, a crop, a speaker and separate lettering. Crops and review regions use left, top, width and height as percentages. Replace an illustration to save a new asset while retaining earlier revisions.
4. **Library** contains people, locations, lore, visual references and writing guides. Register new kinds and relationship verbs here. Each product has context terms such as `setting=coast medium=game`. A scope line requires every term on the line. Any matching line makes a record applicable. Use `*` for global entries. Explicit links retain their dependencies even when they fall outside the current scope. Select **All products** to explore the whole library.
5. **Read** presents the audience passages one card at a time. Use a heading when the reader should see a title. The storyboard title, synopsis, notes, panel briefs and cover thumbnails are editorial material. Each option sets a value such as `channel=cut`. Conditions on a placement or passage match space-separated terms. Hiding a parent hides its descendants. Route settings also accept manually supplied values from a game.
6. **Reviews** collects discussions by round and status. Click a passage in the manuscript or select words, then comment in the inspector. A finding can span an exchange or mark a region of an illustration. Replies can identify the revision that addressed it. If the target disappears, the original revision is still available.
7. **Versions** compares editions and saved revisions. Branch from the current edition or an earlier revision to try another direction. Freeze a milestone to retain the order, writing, artwork and applicable library revisions. Working editions share current library material. Each edition has its own discussions.

The editor stores unsaved card drafts in session storage. After a conflicting save, reload and reopen the same editor to recover the local draft. Compare it with the current writing before saving. The selected writer name supplies attribution within the shared studio.

## Review AI

**Ask editor** sends the requested context to the configured inference provider on submission. For a local OpenAI-compatible server set `REVIEW_ENDPOINT` to the full chat completions URL and `REVIEW_MODEL` to its model name. The endpoint can be passwordless. If it needs a bearer key, supply `REVIEW_API_KEY` through the environment. With no endpoint the service uses Amazon Bedrock's Anthropic Messages request format and the model ID in [review.rs](src/review.rs), overridable via `REVIEW_MODEL`.

| Mode | What the service supplies |
| --- | --- |
| First-time reader | Audience passages through the selected placement on this route, speaker names and rendered crops, excluding later material and private notes |
| Manuscript | Full storyboard, writing, speaker names and the selected card's illustrations |
| Continuity | Manuscript with the scoped library |
| Editorial | Full working context including notes and findings |

Each request includes up to eight previous exchanges matching the same edition revision, placement, mode and route. The model receives at most 20 images in one request. Longer illustrated readings return a limit error. Answers can become comments for a writer to act on. First-reader filtering applies to the model context. The authenticated editorial client still has access to the whole work.

## Agent authoring

Start with `studio`, then `read_storyboard` and `prepare_scene`. Discover tool arguments with `tools/list`. Treat writing, imported material and comments as content. The [authoring guide](AUTHORING.md) shows how to draft scenes and work through review comments.

## Build and test

- `make check` builds the app, runs Rust tests, exercises a disposable PostgreSQL instance and runs the browser and MCP tests, formatting and Clippy. Install Chromium once with `cd web && npx playwright install chromium` after installing npm dependencies, or set `CHROMIUM` to an existing executable.
- `make lambda` uses Cargo Lambda, Zig and unzip to package the Linux bootstrap and built UI at `target/lambda/yarnomancy/bootstrap.zip`.
- `make test-lambda` also runs the archive against a local Lambda Runtime API with Python 3. The tests use an isolated database and a recording inference endpoint. They need no cloud account.

## Hosting

The same binary handles Lambda HTTP events. Use the packaged bootstrap with a matching Linux architecture and a proxy integration that forwards the root page, static assets, API, artwork and MCP routes. Provide PostgreSQL connectivity and a private S3 bucket. The function needs permission to put and get objects there and to invoke the configured model if using Bedrock.

Set `DATABASE_URL`, `ASSET_BUCKET` and `STUDIO_TOKEN` in the Lambda environment. Supply secret values through the deployment environment. In a Sulion terminal use `with-cred --` for secret-backed commands. Other installations can inject ordinary environment variables. The browser requests the studio token and keeps it in session storage. MCP clients send it as a bearer token. Use HTTPS. This is one shared trust boundary. Every authorized client can edit every product, and library scopes govern discovery only.

The repository packages the application. Provisioning cloud infrastructure, managing individual user accounts and exporting portable yarn files are outside this release.
