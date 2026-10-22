# The same data in more than one engine

`index.mjs` puts the same 8 products in one index per engine (Meilisearch,
Typesense, Elasticsearch and Visor), gives each the settings that mean the same
thing on that engine, runs the same searches on all of them and prints the
results side by side. Then it deletes the indexes.

Guide: https://headband.dev/docs/multi-engine

## Run

Node 20.6 or later; nothing to install.

```bash
cp .env.example .env                  # HEADBAND_ADMIN_KEY, HEADBAND_SEARCH_KEY
node --env-file=.env index.mjs        # all four engines
ENGINES=meilisearch,visor node --env-file=.env index.mjs
KEEP_INDEXES=1 node --env-file=.env index.mjs   # keep them to look around
```

Each index is `<INDEX_PREFIX>_<engine>` (default prefix `products`). A new index
goes on your project's engine of that type. If the project has none yet, Headband
creates one on first use, within your plan's engines.

## What it shows

On Meilisearch, Typesense and Visor (run 2026-10-22):

```
q "running", sort price:asc
  meilisearch   2 hit(s) [1,2]
  typesense     2 hit(s) [1,2]
  visor         2 hit(s) [1,2]

brand = "Contoso", facets brand
  meilisearch   4 hit(s) [1,3,5,8] facets={"brand":{"Contoso":4}}
  typesense     4 hit(s) [8,5,3,1] facets={"brand":{"Contoso":4}}
  visor         4 hit(s) [1,3,5,8] facets={"brand":{"Contoso":4}}

price < 100
  meilisearch   3 hit(s) [6,7,8]
  typesense     3 hit(s) [8,7,6]
  visor         3 hit(s) [6,7,8]

q "coat" (synonym of jacket)
  meilisearch   3 hit(s) [6,4,5]
  typesense     6 hit(s) [6,5,4,8,3,1]
  visor         6 hit(s) [6,4,5,1,3,8]
```

- Same hits for keyword search with a sort, filters and facets.
- With no sort and an empty query, the order differs by engine.
- `coat` finds the three jackets through the synonym everywhere. Typesense and
  Visor also match `Contoso` for it: their typo and prefix matching is looser on
  short words than Meilisearch's, which allows no typo in a word under 5 letters.

On Elasticsearch the script sends no settings, and filters and facets on
`brand.keyword` instead of `brand`: a text field matches its analysed words, so
`brand = "Contoso"` finds nothing there.
