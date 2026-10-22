// The same products in one index per engine, configured to behave alike, then the same
// searches on each so you can compare. Deletes the indexes at the end (KEEP_INDEXES=1 keeps them).
//
//   node --env-file=.env index.mjs
//   ENGINES=meilisearch,typesense node --env-file=.env index.mjs
const BASE = process.env.HEADBAND_URL || "https://headband.dev";
const ADMIN = process.env.HEADBAND_ADMIN_KEY; // hb_adm_..., server-side only
const SEARCH = process.env.HEADBAND_SEARCH_KEY; // hb_src_...
const PREFIX = process.env.INDEX_PREFIX || "products";
const ENGINES = (process.env.ENGINES || "meilisearch,typesense,elasticsearch,visor").split(",");
if (!ADMIN || !SEARCH) throw new Error("Set HEADBAND_ADMIN_KEY and HEADBAND_SEARCH_KEY");

async function hb(method, path, key, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}

// Only Meilisearch queues writes. On the other engines the task is already "succeeded".
async function waitForTask(index, taskUid) {
  if (taskUid == null) return;
  for (let i = 0; i < 120; i++) {
    const task = await hb("GET", `/v1/tasks/${taskUid}?index=${index}`, ADMIN);
    if (task.status === "succeeded") return;
    if (task.status === "failed") throw new Error(`${index}: ${JSON.stringify(task.error)}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${index}: task ${taskUid} did not finish`);
}

const products = [
  { id: "1", title: "Trail running shoes", brand: "Contoso", category: "shoes", price: 129 },
  { id: "2", title: "Road running shoes", brand: "Fabrikam", category: "shoes", price: 149 },
  { id: "3", title: "Waterproof hiking boots", brand: "Contoso", category: "shoes", price: 189 },
  { id: "4", title: "Lightweight rain jacket", brand: "Fabrikam", category: "jackets", price: 159 },
  { id: "5", title: "Insulated down jacket", brand: "Contoso", category: "jackets", price: 249 },
  { id: "6", title: "Fleece jacket", brand: "Northwind", category: "jackets", price: 89 },
  { id: "7", title: "Merino wool socks", brand: "Northwind", category: "accessories", price: 19 },
  { id: "8", title: "Trekking poles", brand: "Contoso", category: "gear", price: 89 },
];

// Settings that mean the same thing on each engine. Elasticsearch gets none: it searches,
// filters and sorts every field without the lists, and refuses the lists and synonyms with
// 400 unsupported_setting. Typesense takes the lists only after documents have typed the fields.
const shared = {
  searchableAttributes: ["title", "brand", "category"],
  filterableAttributes: ["brand", "category", "price"],
  sortableAttributes: ["price"],
  synonyms: { coat: ["jacket"] },
};
const SETTINGS = { meilisearch: shared, visor: shared, typesense: shared, elasticsearch: null };

// Exact matches and facets on a text field go through <field>.keyword on Elasticsearch.
const field = (engine, name) => (engine === "elasticsearch" ? `${name}.keyword` : name);

const created = [];
try {
  for (const engine of ENGINES) {
    const index = `${PREFIX}_${engine}`;
    const res = await hb("POST", "/v1/indexes", ADMIN, { uid: index, primaryKey: "id", engine });
    created.push(index);
    await waitForTask(index, res.taskUid);

    const added = await hb("POST", `/v1/documents?index=${index}`, ADMIN, products);
    await waitForTask(index, added.taskUid);

    if (SETTINGS[engine]) {
      const settings = await hb("PATCH", `/v1/indexes/${index}/settings`, ADMIN, SETTINGS[engine]);
      await waitForTask(index, settings.taskUid);
    }
    console.log(`${index}: ${products.length} documents on ${res.engine}`);
  }

  const queries = [
    { label: 'q "running", sort price:asc', body: () => ({ q: "running", sort: ["price:asc"] }) },
    {
      label: 'brand = "Contoso", facets brand',
      body: (engine) => ({
        q: "",
        filter: `${field(engine, "brand")} = "Contoso"`,
        facets: [field(engine, "brand")],
      }),
    },
    { label: "price < 100", body: () => ({ q: "", filter: "price < 100" }) },
    { label: 'q "coat" (synonym of jacket)', body: () => ({ q: "coat" }) },
  ];
  for (const query of queries) {
    console.log(`\n${query.label}`);
    for (const engine of ENGINES) {
      const index = `${PREFIX}_${engine}`;
      const r = await hb("POST", "/v1/search", SEARCH, { index, limit: 10, ...query.body(engine) });
      const ids = r.hits.map((h) => h.id).join(",");
      const facets = r.facetDistribution ? ` facets=${JSON.stringify(r.facetDistribution)}` : "";
      console.log(`  ${engine.padEnd(13)} ${r.estimatedTotalHits} hit(s) [${ids}]${facets}`);
    }
  }
} finally {
  if (process.env.KEEP_INDEXES !== "1") {
    for (const index of created) await hb("DELETE", `/v1/indexes/${index}`, ADMIN);
    console.log(`\ndeleted ${created.join(", ")}`);
  }
}
