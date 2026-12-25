#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
db=$(docker run -d --rm -p 127.0.0.1::5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine)
trap 'docker stop "$db" >/dev/null' EXIT
for n in {1..50}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep .25
done
# Exercise the upgrade and rollback in isolation before the fresh install.
docker cp db "$db":/tmp/db
docker exec -i -w /tmp "$db" psql -Xq -U postgres -v ON_ERROR_STOP=1 <<SQL
BEGIN;
$(cat db/migrations/00[1-4]_*.sql tests/migration.sql)
ROLLBACK;
BEGIN;
$(cat db/migrations/00[1-8]_*.sql tests/slugs.sql)
ROLLBACK;
BEGIN;
$(cat db/migrations/00[1-9]_*.sql tests/folders.sql)
ROLLBACK;
BEGIN;
$(cat db/migrations/00[1-9]_*.sql db/migrations/01[01]_*.sql tests/importance.sql)
ROLLBACK;
SQL
export PG_TEST_PORT=$(docker port "$db" 5432 | cut -d: -f2)
docker exec "$db" createdb -h 127.0.0.1 -U postgres browser
node web/test.mjs browser & browser=$!
api=0
node web/test.mjs || api=$?
wait "$browser"
(( api == 0 ))
if [[ "${1:-}" == "lambda" ]]; then
  python3 tests/runtime.py
fi
