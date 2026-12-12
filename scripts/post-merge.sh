#!/bin/bash
set -e
pnpm install --frozen-lockfile
# The line "pnpm --filter db push" was removed on purpose: it pushed the old five-table drizzle schema in lib/db against the real database, which now has about 150 tables made by migrations, so every merge would try to reshape or drop them.
