// End to end with an admin key: create an index, configure it, add documents,
// search, multi-search, read stats, then delete the index.
// Run: node --env-file=.env walkthrough.mjs
import { hb, waitForTask } from "./headband.mjs";
import { products } from "./products.mjs";

const ADMIN = process.env.HEADBAND_ADMIN_KEY;
const SEARCH = process.env.HEADBAND_SEARCH_KEY;
const INDEX = process.env.HEADBAND_INDEX || "products";
if (!ADMIN || !SEARCH) throw new Error("Set HEADBAND_ADMIN_KEY and HEADBAND_SEARCH_KEY");

// 1. Create the index (202). The engine is the project's default unless you pass "engine".
const created = await hb("POST", "/v1/indexes", ADMIN, { uid: INDEX, primaryKey: "id" });
console.log("created:", created.indexUid, "on", created.engine, "status", created.status);
await waitForTask(ADMIN, INDEX, created.taskUid);

// 2. Settings: what is searched, what can be filtered and sorted.
const settings = await hb("PATCH", `/v1/indexes/${INDEX}/settings`, ADMIN, {
  searchableAttributes: ["title", "brand", "category"],
  filterableAttributes: ["brand", "category", "price"],
  sortableAttributes: ["price"],
});
await waitForTask(ADMIN, INDEX, settings.taskUid);
console.log("settings applied");

// 3. Documents: add or replace by primary key.
const added = await hb("POST", `/v1/documents?index=${INDEX}&primaryKey=id`, ADMIN, products);
await waitForTask(ADMIN, INDEX, added.taskUid);
console.log("documents added:", products.length);

// 4. Search with the search key: filter and sort.
const result = await hb("POST", "/v1/search", SEARCH, {
  index: INDEX,
  q: "running",
  filter: 'category = "shoes" AND price < 200',
  sort: ["price:asc"],
  facets: ["brand"],
});
console.log(
  `search "running": ${result.estimatedTotalHits} hits ->`,
  result.hits.map((h) => `${h.title} ($${h.price})`).join(", ")
);
console.log("brand facets:", JSON.stringify(result.facetDistribution?.brand));

// 5. Multi-search: several queries in one request (each counts as one search).
const multi = await hb("POST", "/v1/multi-search", SEARCH, {
  queries: [
    { indexUid: INDEX, q: "jacket", limit: 3 },
    { indexUid: INDEX, q: "", filter: 'brand = "Northwind"', limit: 5 },
  ],
});
for (const r of multi.results) {
  console.log(`multi-search ${r.indexUid} "${r.query}": ${r.hits?.length ?? 0} hits`);
}

// 6. Stats (admin key).
const stats = await hb("GET", `/v1/indexes/${INDEX}/stats`, ADMIN);
console.log("stats:", JSON.stringify(stats));

// 7. Clean up.
if (process.env.KEEP_INDEX !== "1") {
  const del = await hb("DELETE", `/v1/indexes/${INDEX}`, ADMIN);
  console.log("deleted index, status", del.status);
}
