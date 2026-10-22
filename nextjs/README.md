# Headband with Next.js (App Router)

A Next.js 16 app with a faceted product search built on `@headband/react`
0.1.1, the version on npm today. The search runs in the browser: the SDK
calls `https://headband.dev/v1/search` with a search key.

- `scripts/seed.mjs` runs on your machine with an **admin key**. It creates
  the index `products`, sets searchable, filterable and sortable
  attributes, and adds 20 products.
- `app/product-search.tsx` is a client component: search box, result count,
  category and brand facets, price sort, highlighted titles and pagination.
- `app/page.tsx` is a server component that renders it.

## Why a search key in the browser

`NEXT_PUBLIC_` variables are inlined into the JavaScript bundle, so anyone can
read them. That is fine for a **search key** (`hb_src_...`): it can search,
list indexes and send analytics events, and cannot read raw documents or
change anything. The Headband API answers CORS for any origin. Never give an
admin key a `NEXT_PUBLIC_` name.

If you would rather keep every key on the server, call `/v1/search` from a
Route Handler instead (see the `node-backend` example for the request).

## Prerequisites

- Node 20.9 or later.
- A Headband project with an admin key and a search key.

## Run

```bash
npm install
cp .env.example .env.local      # fill in the search key and the admin key
npm run seed                    # seeded 20 products into products (meilisearch)
npm run dev                     # or: npm run build && npm start
```

Open http://localhost:3000. You should see "20 results" with Category and
Brand facets. Type `jacket`: 5 results, the match highlighted. Pick
"Price, low to high": Fleece jacket ($89) comes first.

When you are done: `npm run unseed` deletes the index.

## The integration in one file

```tsx
"use client";
import { headband, HeadbandProvider, SearchBox, Hits, RefinementList } from "@headband/react";

const client = headband("https://headband.dev", process.env.NEXT_PUBLIC_HEADBAND_KEY!);

export function ProductSearch() {
  return (
    <HeadbandProvider client={client} index="products">
      <SearchBox />
      <RefinementList attribute="category" header="Category" />
      <Hits />
    </HeadbandProvider>
  );
}
```

## Notes

- `RefinementList` and `SortBy` need the attribute in `filterableAttributes`
  and `sortableAttributes`. The seed script sets both.
- The components ship Tailwind class names. Without Tailwind they render
  unstyled; pass `styled={false}` to drop the classes.
- `Hits<T>` hands each hit to your component as `Hit<T>`; the typed document
  is `hit.__data`.
- The repo's README for `@headband/react` also documents `baseFilter`,
  `filterEq`, `orFilters` and the experiment helpers. Those are in 0.2.0,
  which is not on npm yet; 0.1.1 does not have them.
