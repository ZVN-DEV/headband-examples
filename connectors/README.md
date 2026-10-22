# Headband connector scripts

Small Node scripts that copy records from a database or a store into a Headband index.
Each run is a bounded backfill: it reads up to a set number of records, upserts them
through `POST /v1/bulk`, deletes the ids you name, runs a sample search, and can compare
counts. Run them on a schedule (cron, GitHub Actions, a worker) to keep an index fresh.

| Script         | Source                                          | Connector slug  |
| -------------- | ----------------------------------------------- | --------------- |
| `postgres.mjs` | Postgres, Neon, Supabase, RDS, BataDB           | `postgres` (or `batadb-search` with `BATADB_DATABASE_URL`) |
| `mysql.mjs`    | MySQL 8, PlanetScale                            | `mysql`         |
| `shopify.mjs`  | Shopify products (Admin GraphQL API)            | `shopify`       |
| `stripe.mjs`   | Stripe products and prices                      | `stripe`        |

What these scripts do not do: they do not stream changes (no CDC, no triggers, no
binlog), Headband does not schedule or retry them for you, and a row deleted from your
source stays in the index until you pass its id in a delete variable. For Postgres
without a script, see managed Sync in the Headband docs (early access).

## Setup

Node 20.6 or later.

```bash
npm install
cp .env.example .env   # then fill in the values
npm run sync:postgres  # or sync:mysql, sync:shopify, sync:stripe
```

Use a project admin key (`hb_adm_...`) for `HEADBAND_ADMIN_KEY`. It writes documents,
creates the index on the first run and reads the document count. Keep it on the server.
If the index does not exist, the script creates it with the source's primary key
(`/v1/bulk` does not create indexes).

## Shared settings (every script)

| Variable | Required | Default | What it does |
| --- | --- | --- | --- |
| `HEADBAND_ADMIN_KEY` | yes | | Project admin key. |
| `HEADBAND_URL` | no | `https://headband.dev` | API base URL. |
| `HEADBAND_INDEX` | no | the table name, `shopify_products` or `stripe_catalog` | Index to write to. |
| `HEADBAND_SEARCH_KEY` | no | the admin key | Key used for the sample search. |
| `HEADBAND_ENGINE` | no | the project's default | Engine for a newly created index: `meilisearch`, `typesense`, `elasticsearch` or `visor`. |
| `HEADBAND_CREATE_INDEX` | no | `true` | Set `false` to fail instead of creating a missing index. |
| `HEADBAND_FIELDS` | no | every column | Comma-separated columns to keep. The primary key must stay in. |
| `HEADBAND_EXCLUDE_FIELDS` | no | none | Comma-separated columns to drop, for example `internal_cost,email`. |
| `HEADBAND_DELETE_IDS` | no | none | Comma-separated document ids to delete from the index. |
| `HEADBAND_BATCH_SIZE` | no | `10000` | Documents per bulk request and per engine batch (100 to 50000). Requests are also split to stay under the 4 MB body limit. |
| `HEADBAND_RETRY_ATTEMPTS` | no | `3` | Attempts per request. 429 and 5xx answers are retried. |
| `HEADBAND_RETRY_BASE_DELAY_MS` | no | `500` | First backoff, doubled each attempt. A longer `Retry-After` wins. |
| `HEADBAND_RECONCILE` | no | `false` | After writing, compare the source count with the index's document count. |
| `HEADBAND_RECONCILE_STRICT` | no | `false` | Exit 1 when the counts differ. |
| `HEADBAND_RECONCILE_DELAY_MS` | no | `2000` | Wait before counting, so the engine has applied the writes. |
| `HEADBAND_SYNC_LOG_PATH` | no | none | Append one JSON line per step to this file. Keys and secrets are redacted. |
| `HEADBAND_DEAD_LETTER_PATH` | no | none | Append failed bulk or delete payloads to this file, to replay later. |
| `HEADBAND_REPORT_RUNS` | no | `false` | Record each run with `POST /v1/connectors/runs`, so it shows on the project overview. |

## postgres.mjs

| Variable | Required | Default | What it does |
| --- | --- | --- | --- |
| `POSTGRES_DATABASE_URL` | one of the three | | Connection string. `BATADB_DATABASE_URL` and `DATABASE_URL` also work. |
| `POSTGRES_TABLE` | no | `products` | Table to read (also `BATADB_TABLE`). A plain identifier, no schema prefix. |
| `POSTGRES_PRIMARY_KEY` | no | `id` | Primary key column; it becomes the document id. |
| `POSTGRES_SYNC_LIMIT` | no | `1000` | Most rows read per run, lowest keys first. |
| `POSTGRES_DELETE_IDS` | no | | Ids to delete (`BATADB_DELETE_IDS` with BataDB; `HEADBAND_DELETE_IDS` also works). |

The query is `select * from <table> order by <primary key> asc limit <limit>`. To shape
documents, point `POSTGRES_TABLE` at a view. `numeric` and `bigint` columns arrive as
strings (that is how node-postgres reads them); cast them in the view if you want to
filter or sort on them as numbers. `sslmode=require` is upgraded to `verify-full`.

## mysql.mjs

| Variable | Required | Default | What it does |
| --- | --- | --- | --- |
| `MYSQL_URL` | one of the three | | `mysql://user:password@host:3306/database`. `MYSQL_DATABASE_URL` and `DATABASE_URL` also work. |
| `MYSQL_TABLE` | no | `products` | Table or view to read. |
| `MYSQL_PRIMARY_KEY` | no | `id` | Primary key column. |
| `MYSQL_SYNC_LIMIT` | no | `1000` | Most rows read per run. |
| `MYSQL_SSL_MODE` | no | off | `REQUIRED` turns TLS on; `VERIFY_IDENTITY` also checks the certificate. PlanetScale needs one of them. |
| `MYSQL_TIMEZONE` | no | `Z` (UTC) | Zone that DATETIME and TIMESTAMP values are read in. |
| `MYSQL_DELETE_IDS` | no | | Ids to delete. |

Uses the `mysql2` package, so no `mysql` command-line client is needed. `TINYINT(1)`
columns are sent as `true`/`false`; `DECIMAL` columns as numbers.

## shopify.mjs

| Variable | Required | Default | What it does |
| --- | --- | --- | --- |
| `SHOPIFY_SHOP_DOMAIN` | yes | | `your-store.myshopify.com`. |
| `SHOPIFY_ADMIN_TOKEN` | yes | | Admin API access token of a custom app with `read_products`. |
| `SHOPIFY_API_VERSION` | no | `2026-07` | Admin API version. |
| `SHOPIFY_PRODUCT_QUERY` | no | `status:active` | Shopify search filter. Set it empty to read every product. |
| `SHOPIFY_PRODUCT_LIMIT` | no | `100` | Most products read per run. |
| `SHOPIFY_PAGE_SIZE` | no | `50` | Products per GraphQL page (at most 250). |
| `SHOPIFY_DELETE_PRODUCT_IDS` | no | | Product ids or gids to delete. |
| `SHOPIFY_ADMIN_API_URL` | no | | Replaces the GraphQL URL. Only for testing against `test/shopify-stub.mjs`. |

Each product becomes one document with id `shopify_product_<numeric id>`, its variants
nested, `minPrice`/`maxPrice`, and a `searchableText` field. HTML is stripped from the
description. No customer, order or payment data is read.

`lib/shopify-catalog.mjs` also exports `verifyShopifyWebhookHmac({ rawBody, hmacHeader,
secret })` for a webhook route of your own (`products/update`, `products/delete`). Pass the
raw request body, not parsed JSON, and the `X-Shopify-Hmac-Sha256` header.

## stripe.mjs

| Variable | Required | Default | What it does |
| --- | --- | --- | --- |
| `STRIPE_SECRET_KEY` | yes | | A restricted key with read access to Products and Prices is enough. |
| `STRIPE_ACTIVE_ONLY` | no | `true` | Only active products and prices. |
| `STRIPE_PRODUCT_LIMIT` | no | `100` | Most products read per run. |
| `STRIPE_PRICE_LIMIT` | no | `100` | Most prices read per run. |
| `STRIPE_DELETE_PRODUCT_IDS` | no | | Product ids to delete (`prod_...`). |
| `STRIPE_API_BASE` | no | | Points the client elsewhere, for example stripe-mock at `http://localhost:12111`. Only for testing. |

Each product becomes one document with id `stripe_product_<prod id>` and its prices nested.

## Deletes and reconcile

The scripts only add and update. When you delete records at the source, pass their ids
in the delete variable on the next run. `HEADBAND_RECONCILE=true` then tells you whether
the index and the source agree. For Postgres and MySQL the source count is the whole
table, so it only matches when the table has no more rows than the sync limit. For
Shopify and Stripe it is the number of records this run read.

## Run on a schedule

`.github/workflows/headband-sync.yml` runs the Postgres script every 15 minutes. Put the
connection string and the admin key in the repository's secrets.

## Tests

`npm test` runs offline checks (mapping, projection, request splitting, and the Shopify
HMAC against a vector computed with openssl).
