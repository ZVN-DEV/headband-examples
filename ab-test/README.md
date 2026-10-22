# A/B test two engines

`ab.mjs` runs an A/B test between the same products on Meilisearch (baseline)
and Typesense (candidate). Simulated visitors get a variant, search it, then
view, click and buy, and every step is reported to Headband so the dashboard's
Analytics > Experiments tab can compare the two.

Guide: https://headband.dev/docs/ab-testing

## Run

Node 20.6 or later; nothing to install.

```bash
cp .env.example .env               # HEADBAND_ADMIN_KEY, HEADBAND_SEARCH_KEY
node --env-file=.env ab.mjs setup  # products_meili and products_typesense, 6 products each
```

Then create the rule in the dashboard: Analytics, pick this project (not All
projects), Experiments, Managed experiment rules:

- Experiment key `products-engine-test`, Status Active, Traffic % 100
- Variant 1: `baseline`, index `products_meili`, weight 50
- Variant 2: `candidate`, index `products_typesense`, weight 50
- Save rules

```bash
node --env-file=.env ab.mjs assign   # who gets which variant; each visitor asked twice
node --env-file=.env ab.mjs run      # 20 visitors: assign, search, view, click, buy
node --env-file=.env ab.mjs teardown # delete both indexes
```

Without a rule, `run` serves everyone the baseline and records nothing.
`ASSIGNMENT=local node --env-file=.env ab.mjs run` splits 50/50 in the script
instead of asking Headband, and still reports every step.

## What a run looked like (2026-10-22)

Hosted assignment against a rule with Traffic % 30 and two variants at 50:

```
40 visitors, each asked twice (same variant both times): { baseline: 5, 'not assigned': 29, candidate: 6 }
```

A local-assignment run:

```
user_1: baseline (products_meili), 2 hit(s) for "running"
user_2: candidate (products_typesense), 2 hit(s) for "running"
user_3: baseline (products_meili), 3 hit(s) for "jacket"
...
```

## Notes

- Everything a visitor does uses the search key: assignment, tagged searches
  and events (a search key has `analytics.write`). The admin key is only for
  `setup` and `teardown`.
- `subjectId` decides the variant. Use your user id, or an anonymous id you
  keep in a cookie, so a visitor keeps the same variant.
- Experiment responses are wrapped in `{ "data": ... }`; search responses are not.
