# Yarnomancy

## Critical rules

- Deploy only through GitHub Actions from `main`, and push only when asked. Never run `terraform apply` or `scripts/deploy.sh` without authorization.
- Platform registrations live in other repositories and must deploy first: `ahara-infra` (deployer role, database, WAF), then `ahara-auth` (app access, MCP audience, browser callbacks). Follow the [Ahara integration guide](https://github.com/chris-arsenault/ahara/blob/main/INTEGRATION.md).
- Never edit an applied migration. Add the next number, a matching file in `db/migrations/rollback/`, and its `include_str!` line in `src/main.rs`.
- Writing advice, worlds and manuscripts are database content. Keep them out of the code.
- Listener priorities 550–554 belong to this project. Search every sibling repository before taking another.

## Overview

A writing studio for illustrated and interactive stories. A manuscript takes place in one world. Writers use the React workbench and reviewers use MCP clients, on the same records.

## Code layout

| Path | Purpose |
| --- | --- |
| `src/main.rs` | Startup, HTTP routes, account check, operation dispatch |
| `src/tools.rs` | MCP tool catalog and JSON-RPC |
| `src/model.rs` · `src/store.rs` | Page layouts, validation, editions and queries |
| `src/folders.rs` · `src/naming.rs` | Folder types with stages, card names and readable IDs |
| `src/composition.rs` · `src/reference.rs` · `src/review.rs` · `src/world.rs` | Story structure, library, comments and art, worlds and guides |
| `src/analysis.rs` · `src/reading.rs` | Playing routes for the story check, choices and knowledge; blind readings |
| `web/src/query.ts` · `web/src/merge.ts` | Server data and merging of concurrent edits |
| `web/src/folders.ts` · `web/src/FolderMenus.tsx` | The same folder rules in the editor, and their menus |
| `web/src/store.ts` · `web/src/studio.tsx` · `web/src/ui.tsx` | Editor state, workbench and shared controls |
| `db/migrations/` | PostgreSQL schema |
| `tests/` · `web/test.mjs` | MCP, browser and Lambda workflows on a disposable database |
| `infrastructure/terraform/` · `platform.yml` | Ahara modules and CI manifest |

## Architecture

- **Hosting:** CloudFront and S3 serve `web/dist`. The shared ALB validates tokens and forwards `/api/*`, `/assets/*` and `/mcp` to one Rust Lambda. PostgreSQL is the shared RDS, over TLS verified against `certs/`.
- **One set of operations:** `/api/<operation>` and MCP tools both go through `run` in `src/main.rs`, so the workbench and agents cannot drift apart.
- **Axum on Lambda:** the guide prefers plain `lambda_http`. This project keeps Axum because the same router is also the long-running LAN server, and the tests exercise it there.
- **Editions** store current pages in place. Only an explicit branch or freeze creates a version. Frozen editions pin their library.
- **Art:** private S3 with short-lived signed URLs when hosted, PostgreSQL locally.
- **Queries:** SQL through sqlx, in a transaction per operation. Independent edition edits lock their edition row. Shared library and catalog changes take the studio lock exclusively.

## Commands

| Command | Purpose |
| --- | --- |
| `make dev` | PostgreSQL, build and server on port 26004 |
| `make ci` | Build, all tests, Clippy, ESLint and formatting |
| `make test-lambda` | Build the Lambda and run the tests including its bootstrap |
| `make deploy` | Authorized workstation deployment |
