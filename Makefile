.PHONY: dev db web server test check ci lambda deploy stop
.DEFAULT_GOAL := dev

web/node_modules/.modules.yaml: web/pnpm-lock.yaml web/package.json
	cd web && pnpm install --frozen-lockfile

web: web/node_modules/.modules.yaml
	cd web && pnpm run build

server:
	cargo build --locked

db:
	docker compose up --wait -d db

# Resolve the LAN interface locally without sending traffic.
BIND_ADDR ?= $(shell ip -4 route get 192.0.2.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($$i=="src") print $$(i+1)}')
PORT ?= 26004

dev: db web server
	@echo "Yarnomancy on http://$(or $(BIND_ADDR),127.0.0.1):$(PORT)"
	BIND_ADDR=$(or $(BIND_ADDR),127.0.0.1) PORT=$(PORT) DATABASE_URL=postgres://postgres@127.0.0.1:55427/yarnomancy target/debug/yarnomancy

stop:
	docker compose down

test: web server
	node --test runtime/test.mjs runtime/delivery.test.mjs
	cargo test --locked
	bash tests/run.sh

check: test
	cargo fmt --check
	cargo clippy --locked --all-targets -- -D warnings -W clippy::cognitive_complexity
	cd web && pnpm exec eslint . && pnpm exec prettier --check src test.mjs
	terraform fmt -check -recursive infrastructure/terraform

# The checks shared CI runs, plus formatting.
ci: check

lambda:
	cargo lambda build --locked --release --bin yarnomancy

.PHONY: test-lambda
test-lambda: lambda server web
	bash tests/run.sh lambda

deploy:
	scripts/deploy.sh
