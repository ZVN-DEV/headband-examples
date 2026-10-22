# Headband from a plain JS page

One HTML file and one script, no build step and no framework. The page calls
`POST https://headband.dev/v1/search` with `fetch()` and a search key, filters
by category, and highlights matches.

## Which key goes where

- `config.js` holds a **search key** (`hb_src_...`). A search key can search,
  list indexes and send analytics and experiment events. It cannot read raw
  documents, settings or stats, and cannot change anything, so it is the only
  key that may ship in page code.
- `.env` holds an **admin key** (`hb_adm_...`) for `seed.mjs`, which runs on
  your machine. Never put an admin key in a page.

The Headband API answers CORS for any origin, so the page can call it from
`localhost` or your own domain.

## Prerequisites

- Node 20.6 or later, only to seed the index and serve the folder. The page
  itself needs nothing but a browser.
- A Headband project with an admin key and a search key.

## Run

```bash
cp .env.example .env              # admin key, for seeding only
cp config.example.js config.js    # search key, for the page
node --env-file=.env seed.mjs     # creates products, 10 products
node serve.mjs                    # http://localhost:4173
```

Open http://localhost:4173. You should see "10 results", then:

- type `runing` (with the typo): 2 results, "Trail running shoes" and
  "Road running shoes", with the match highlighted;
- pick "Jackets": 3 results.

Any static server works in place of `serve.mjs`. When you are done:

```bash
node --env-file=.env seed.mjs --delete
```

## The search call

```js
const res = await fetch("https://headband.dev/v1/search", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${HEADBAND_SEARCH_KEY}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    index: "products",
    q: "running",
    filter: 'category = "shoes"',
    attributesToHighlight: ["title"],
  }),
});
const { hits, estimatedTotalHits } = await res.json();
```

`_formatted.title` on each hit wraps matches in `<em>`. `search.js` turns that
into `<mark>` elements with `textContent` rather than `innerHTML`, so document
text is never parsed as HTML.
