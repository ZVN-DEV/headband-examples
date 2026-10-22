// Server-only seed with the ADMIN key. Never import this from app code.
// Run: npm run seed        (npm run unseed deletes the index)
const BASE = process.env.HEADBAND_URL || "https://headband.dev";
const ADMIN = process.env.HEADBAND_ADMIN_KEY;
const INDEX = process.env.NEXT_PUBLIC_HEADBAND_INDEX || "products";
if (!ADMIN?.startsWith("hb_adm_")) throw new Error("Set HEADBAND_ADMIN_KEY to an admin key");

async function hb(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${ADMIN}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}

// Meilisearch writes return a task to poll; other engines answer when the write is done.
async function waitForTask(taskUid) {
  if (taskUid == null) return;
  for (let i = 0; i < 120; i++) {
    const task = await hb("GET", `/v1/tasks/${taskUid}?index=${INDEX}`);
    if (task.status === "succeeded") return;
    if (task.status === "failed") throw new Error(JSON.stringify(task.error));
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`task ${taskUid} did not finish`);
}

if (process.argv.includes("--delete")) {
  await hb("DELETE", `/v1/indexes/${INDEX}`);
  console.log(`deleted ${INDEX}`);
  process.exit(0);
}

const created = await hb("POST", "/v1/indexes", { uid: INDEX, primaryKey: "id" });
await waitForTask(created.taskUid);

const settings = await hb("PATCH", `/v1/indexes/${INDEX}/settings`, {
  searchableAttributes: ["title", "brand", "category"],
  filterableAttributes: ["category", "brand", "price"],
  sortableAttributes: ["price"],
});
await waitForTask(settings.taskUid);

const rows = [
  ["Trail running shoes", "Contoso", "shoes", 129],
  ["Road running shoes", "Fabrikam", "shoes", 149],
  ["Waterproof hiking boots", "Contoso", "shoes", 189],
  ["Approach shoes", "Northwind", "shoes", 139],
  ["Minimalist running shoes", "Northwind", "shoes", 119],
  ["Lightweight rain jacket", "Fabrikam", "jackets", 159],
  ["Insulated down jacket", "Contoso", "jackets", 249],
  ["Fleece jacket", "Northwind", "jackets", 89],
  ["Wind shell jacket", "Fabrikam", "jackets", 119],
  ["Softshell climbing jacket", "Contoso", "jackets", 179],
  ["Merino wool socks", "Northwind", "accessories", 19],
  ["Running cap", "Northwind", "accessories", 25],
  ["Trail running vest", "Fabrikam", "accessories", 99],
  ["Headlamp 400 lumen", "Contoso", "accessories", 45],
  ["Insulated water bottle", "Fabrikam", "accessories", 35],
  ["Trekking poles", "Contoso", "gear", 89],
  ["Two-person tent", "Northwind", "gear", 299],
  ["Down sleeping bag", "Contoso", "gear", 329],
  ["Camp stove", "Fabrikam", "gear", 69],
  ["30 L daypack", "Northwind", "gear", 109],
];
const docs = rows.map(([title, brand, category, price], i) => ({ id: i + 1, title, brand, category, price }));
const added = await hb("POST", `/v1/documents?index=${INDEX}&primaryKey=id`, docs);
await waitForTask(added.taskUid);
console.log(`seeded ${docs.length} products into ${INDEX} (${created.engine})`);
