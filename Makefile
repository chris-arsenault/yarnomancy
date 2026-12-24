.PHONY: dev db web server test check lambda stop
.DEFAULT_GOAL := dev

web/node_modules/.package-lock.json: web/package-lock.json web/package.json
	cd web && npm ci --no-audit --no-fund

web: web/node_modules/.package-lock.json
	cd web && npm run build

server:
	cargo build --locked

db:
	docker compose up --wait -d db

dev: db web server
	DATABASE_URL=postgres://postgres@127.0.0.1:55427/yarnomancy target/debug/yarnomancy

stop:
	docker compose down

test: web server
	cargo test --locked
	bash tests/run.sh

check: test
	cargo fmt --check
	cargo clippy --locked --all-targets -- -D warnings
	cd web && npx prettier --check src test.mjs

lambda: web
	cargo lambda build --locked --release --output-format zip --include web/dist
	unzip -tq target/lambda/yarnomancy/bootstrap.zip

.PHONY: test-lambda
test-lambda: lambda server
	bash tests/run.sh lambda
