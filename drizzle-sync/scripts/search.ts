// Lists what the index holds, using the search key: npx tsx --env-file=.env scripts/search.ts
export {};

const base = process.env.HEADBAND_URL ?? "https://headband.dev";
const res = await fetch(`${base}/v1/search`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${process.env.HEADBAND_SEARCH_KEY}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    index: process.env.HEADBAND_INDEX ?? "products",
    q: process.argv[2] ?? "",
    sort: ["price:asc"],
    limit: 50,
  }),
});
if (!res.ok) throw new Error(`search -> ${res.status} ${await res.text()}`);
const { hits, estimatedTotalHits } = await res.json();
console.log(`${estimatedTotalHits} document(s):`);
for (const h of hits) console.log(`  #${h.id} ${h.title} | ${h.brandName} | $${h.price}`);
