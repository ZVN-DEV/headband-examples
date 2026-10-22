# Headband from a Node backend

Plain `fetch`, no SDK. Two scripts:

- `walkthrough.mjs` uses an admin key to create an index, set its searchable,
  filterable and sortable attributes, add ten products, search with a filter
  and a sort, run a multi-search, read the index stats, and delete the index.
- `server.mjs` is a small search proxy: your frontend calls `GET /search?q=`,
  the server calls Headband with a search key. No key reaches the browser.

`headband.mjs` holds the two helpers both use: `hb()` for a request and
`waitForTask()` for writes that return a task.

## Prerequisites

- Node 20.6 or later (for `--env-file`). No npm install is needed.
- A Headband project with an admin key (`hb_adm_...`) and a search key
  (`hb_src_...`), from Settings, API keys.

## Run

```bash
cp .env.example .env        # then fill in both keys
npm run walkthrough         # node --env-file=.env walkthrough.mjs
```

Expected output (Meilisearch, the default engine):

```
created: products on meilisearch status succeeded
settings applied
documents added: 10
search "running": 2 hits -> Trail running shoes ($129), Road running shoes ($149)
brand facets: {"Contoso":1,"Fabrikam":1}
multi-search products "jacket": 3 hits
multi-search products "": 4 hits
stats: {"numberOfDocuments":10,"isIndexing":false,"fieldDistribution":{...}}
deleted index, status enqueued
```

To try the proxy, keep the index and start the server:

```bash
npm run seed                # same walkthrough, but keeps the index
npm start                   # listening on http://localhost:3001/search?q=
curl "http://localhost:3001/search?q=jacket"
```

## Notes

- Writes answer `202` with a `taskUid`. On Meilisearch the task can still be
  running, so `waitForTask()` polls `GET /v1/tasks/{taskUid}?index=<uid>`
  (admin key) until it is `succeeded` or `failed`. Typesense, Elasticsearch
  and Visor apply the write before answering, so the task is already done.
- Search answers are not wrapped: `hits`, `estimatedTotalHits`,
  `facetDistribution` are at the top level. Multi-search answers `results[]`,
  one entry per query.
- The filter and sort syntax here is Meilisearch's. Other engines differ in
  places (for example exact string filters on Elasticsearch). See the Headband
  docs on indexing into more than one engine.
