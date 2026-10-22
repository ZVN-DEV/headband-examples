"use client";

import {
  headband,
  HeadbandProvider,
  Highlight,
  Hits,
  type Hit,
  Pagination,
  RefinementList,
  SearchBox,
  SortBy,
  Stats,
} from "@headband/react";

// NEXT_PUBLIC_ variables are inlined into the browser bundle, so this must be a
// search key (hb_src_...). Admin keys stay in scripts/seed.mjs on the server.
const client = headband(
  process.env.NEXT_PUBLIC_HEADBAND_URL ?? "https://headband.dev",
  process.env.NEXT_PUBLIC_HEADBAND_KEY!
);
const index = process.env.NEXT_PUBLIC_HEADBAND_INDEX ?? "products";

type Product = { id: number; title: string; brand: string; category: string; price: number };

// Hit<T> carries the raw document in hit.__data, typed as T.
function ProductHit({ hit }: { hit: Hit<Product> }) {
  const product = hit.__data;
  return (
    <article data-testid="hit" style={{ padding: "0.5rem 0", borderBottom: "1px solid #eee" }}>
      <Highlight hit={hit} attribute="title" />
      <div style={{ color: "#666", fontSize: 14 }}>
        {product.brand} · {product.category} · ${product.price}
      </div>
    </article>
  );
}

export function ProductSearch() {
  return (
    <HeadbandProvider client={client} index={index}>
      <SearchBox placeholder="Search products" />
      <Stats />
      <div style={{ display: "flex", gap: "2rem", marginTop: "1rem" }}>
        <aside style={{ minWidth: 180 }}>
          <RefinementList attribute="category" header="Category" />
          <RefinementList attribute="brand" header="Brand" />
          <SortBy
            label="Sort"
            items={[
              { label: "Price, low to high", value: "price:asc" },
              { label: "Price, high to low", value: "price:desc" },
            ]}
          />
        </aside>
        <section style={{ flex: 1 }}>
          <Hits<Product> hitComponent={ProductHit} />
          <Pagination />
        </section>
      </div>
    </HeadbandProvider>
  );
}
