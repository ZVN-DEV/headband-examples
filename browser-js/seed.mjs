// Server-side seed with the ADMIN key: creates the index, settings and documents.
// Run: node --env-file=.env seed.mjs        (add --delete to remove the index)
const BASE = process.env.HEADBAND_URL || "https://headband.dev";
const ADMIN = process.env.HEADBAND_ADMIN_KEY;
const INDEX = process.env.HEADBAND_INDEX || "products";
if (!ADMIN) throw new Error("Set HEADBAND_ADMIN_KEY");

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

async function wait(taskUid) {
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
await wait(created.taskUid);
const settings = await hb("PATCH", `/v1/indexes/${INDEX}/settings`, {
  searchableAttributes: ["title", "brand", "category"],
  filterableAttributes: ["category", "brand", "price"],
});
await wait(settings.taskUid);
const docs = [
  ["Trail running shoes", "Contoso", "shoes", 129],
  ["Road running shoes", "Fabrikam", "shoes", 149],
  ["Waterproof hiking boots", "Contoso", "shoes", 189],
  ["Merino wool socks", "Northwind", "accessories", 19],
  ["Lightweight rain jacket", "Fabrikam", "jackets", 159],
  ["Insulated down jacket", "Contoso", "jackets", 249],
  ["Running cap", "Northwind", "accessories", 25],
  ["Trail running vest", "Fabrikam", "accessories", 99],
  ["Approach shoes", "Northwind", "shoes", 139],
  ["Fleece jacket", "Northwind", "jackets", 89],
].map(([title, brand, category, price], i) => ({ id: i + 1, title, brand, category, price }));
const added = await hb("POST", `/v1/documents?index=${INDEX}&primaryKey=id`, docs);
await wait(added.taskUid);
console.log(`seeded ${docs.length} documents into ${INDEX}`);
