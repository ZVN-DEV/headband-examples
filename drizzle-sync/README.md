# Keep a Headband index in sync with Postgres, using Drizzle

Your Postgres tables stay the source of truth. `@headband/drizzle` wraps your
Drizzle `db` so every insert, update and delete is captured, and the
`headband` CLI creates the index, backfills it and pushes the changes.

Packages (all on npm):

| Package             | Version |
| ------------------- | ------- |
| `@headband/sync`    | 0.1.0   |
| `@headband/drizzle` | 0.1.0   |
| `@headband/cli`     | 0.6.0   |
| `drizzle-orm`       | 0.45.4 (peer: 0.40 or later, below 1.0) |

## What is in here

- `schema.ts`: two tables, `brands` and `products` (with a `brand_id` foreign key).
- `db.ts`: the Drizzle instance (`drizzle-orm/node-postgres`).
- `headband.config.ts`: one index, `products`. It indexes
  `title`, `price` and the brand's name through `rel("brands", "name")`, and
  leaves out rows where `active` is false.
- `synced-db.ts`: `withHeadbandSync(db, { adapter, mode: "outbox" })`.
- `scripts/setup-db.ts`: creates the tables and 5 products (1 inactive).
- `scripts/demo.ts`: an insert, two updates and a delete through `syncedDb`.
- `scripts/demo-inline.ts`: the same idea in inline mode (no outbox, no worker).
- `scripts/search.ts`: lists what the index holds, with a search key.

## Prerequisites

- Node 18 or later, and a Postgres database. For a throwaway one:
  `docker run -d --rm --name hb-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16-alpine`
- A Headband project: its id, an admin key and a search key.
- `npx headband login` once. `schema apply` needs the key your CLI login
  creates; a project admin key cannot create schema state.

## Run

```bash
npm install
cp .env.example .env            # DATABASE_URL, HEADBAND_PROJECT_ID, the two keys
npm run db:setup                # tables ready, 5 products (1 inactive)
npx headband login              # once; opens the browser to approve

# The CLI does not read .env, and headband.config.ts needs DATABASE_URL and
# HEADBAND_PROJECT_ID, so export it into the shell first.
set -a; source .env; set +a

# Schema commands use your login, so hide the admin key from them.
env -u HEADBAND_API_KEY npx headband schema diff        # create-index products
env -u HEADBAND_API_KEY npx headband schema generate    # writes headband/migrations/0001_migration.json
env -u HEADBAND_API_KEY npx headband schema apply --yes
# Backfilled "products": 4 document(s) pushed, 1 row(s) left out by shouldIndex.

npx tsx --env-file=.env scripts/search.ts
# 4 document(s): Trail running shoes, Road running shoes, Lightweight rain jacket, Waterproof hiking boots
```

Capture changes through the outbox and push them with the worker. These
commands use `HEADBAND_API_KEY`, your project's admin key:

```bash
npx headband sync init --apply  # creates the headband_outbox table in DATABASE_URL
npm run demo                    # 4 writes done, 4 outbox row(s) waiting for the worker
npx headband sync worker --budget-ms 15000
# Drained 4 row(s): pushed 2, deleted 2, dead-lettered 0, left for retry 0. Outbox depth: 0.

npx tsx --env-file=.env scripts/search.ts
# 3 document(s):
#   #1 Trail running shoes | Contoso | $99        (price updated)
#   #4 Lightweight rain jacket | Fabrikam | $159
#   #6 Insulated down jacket | Fabrikam | $249    (inserted)
# Road running shoes (set inactive) and Waterproof hiking boots (deleted) are gone.

npx headband sync status        # outbox pending 0, dead letters 0
npx headband sync reconcile     # sourceCount 3, remoteCount 3, missing 0, extra 0
```

In production run `npx headband sync worker --loop` as a long-lived process
(`npx headband sync worker --scaffold docker` writes a Dockerfile for it).
Without `--loop` or `--budget-ms` the worker also keeps running.

Inline mode instead pushes from your app process after each write:

```bash
npm run demo:inline             # flushed: pushed 1, deleted 0, failed 0
```

## Clean up

```bash
curl -X DELETE https://headband.dev/v1/indexes/products \
  -H "Authorization: Bearer $HEADBAND_API_KEY"
env -u HEADBAND_API_KEY npx headband schema forget products --yes
```

`schema forget` clears the schema state Headband keeps for the index. Without
it, later `schema diff` runs warn that the state names an index that no
longer exists.

## Notes

- Which key does what: `schema diff|generate|apply|forget` need your CLI
  login (it carries `schema.manage`, which no dashboard key has). The worker,
  `sync reconcile` and inline mode use a project admin key in
  `HEADBAND_API_KEY`. The CLI uses `HEADBAND_API_KEY` over a stored login
  whenever it is set, hence `env -u HEADBAND_API_KEY` on the schema commands.
  With an admin key they fail with 403 `permission_denied` (`schema.manage`).
- `projectId` in `headband.config.ts` matters: the CLI login key is
  org-wide, and without it `schema apply` creates the index in your Default
  project.
- `headband.config.ts` casts `db` for `drizzleAdapter`. Version 0.1.0 types
  `db.execute` more narrowly than Drizzle does, so a strict TypeScript build
  fails without the cast. It works at runtime either way.
- A foreign key with `ON DELETE CASCADE` or `SET NULL` can hide a parent
  delete from `rel()` fan-out; see the `@headband/drizzle` README.
