# Headband from a Python backend

Python standard library only (`urllib`), nothing to install. Two scripts:

- `walkthrough.py` uses an admin key to create an index, set its searchable,
  filterable and sortable attributes, add ten products, search with a filter
  and a sort, run a multi-search, read the index stats, and delete the index.
- `server.py` is a small search proxy: your frontend calls `GET /search?q=`,
  the server calls Headband with a search key. No key reaches the browser.

`headband.py` holds the helpers: `hb()` for a request (raises `HeadbandError`
with the status and the error body) and `wait_for_task()` for writes that
return a task. `env.py` reads `.env` so you need no extra package.

## Prerequisites

- Python 3.9 or later.
- A Headband project with an admin key (`hb_adm_...`) and a search key
  (`hb_src_...`), from Settings, API keys.

## Run

```bash
cp .env.example .env        # then fill in both keys
python3 walkthrough.py
```

Expected output (Meilisearch, the default engine):

```
created: products on meilisearch
settings applied
documents added: 10
search "running": 2 hits -> Trail running shoes ($129), Road running shoes ($149)
multi-search "jacket": 3 hits
multi-search "": 4 hits
documents in index: 10
deleted index
```

To try the proxy, keep the index and start the server:

```bash
KEEP_INDEX=1 python3 walkthrough.py
python3 server.py           # listening on http://localhost:3002/search?q=
curl "http://localhost:3002/search?q=jacket"
```

## Notes

- The same calls work from Django, Flask or FastAPI: put `hb()` in a module
  and call it from a view. Keep the admin key on the server.
- Writes answer `202` with a `taskUid`. On Meilisearch the task can still be
  running, so `wait_for_task()` polls `GET /v1/tasks/{taskUid}?index=<uid>`
  (admin key). Typesense, Elasticsearch and Visor apply the write before
  answering, so the task is already done.
- Search answers are not wrapped: `hits` and `estimatedTotalHits` are at the
  top level. Multi-search answers `results`, one entry per query.
