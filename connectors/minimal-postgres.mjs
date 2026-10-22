// The smallest useful Postgres to Headband sync: read a table, upsert it, delete ids.
// The full version, with retries, logs, field projection and reconcile, is postgres.mjs.
//
//   npm install pg
//   node --env-file=.env minimal-postgres.mjs
import pg from "pg";

const HEADBAND_URL = process.env.HEADBAND_URL ?? "https://headband.dev";
const KEY = process.env.HEADBAND_ADMIN_KEY; // hb_adm_..., server-side only
const TABLE = process.env.POSTGRES_TABLE ?? "products"; // a plain table or view name
const INDEX = process.env.HEADBAND_INDEX ?? TABLE;
const DELETE_IDS = (process.env.HEADBAND_DELETE_IDS ?? "").split(",").filter(Boolean);

async function headband(method, path, body) {
  const res = await fetch(`${HEADBAND_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const { rows } = await db.query(`select * from ${TABLE} order by id limit 1000`);
await db.end();

// /v1/bulk does not create the index, so create it once. 409 means it exists.
const created = await headband("POST", "/v1/indexes", { uid: INDEX, primaryKey: "id" });
if (created.status >= 400 && created.status !== 409) throw new Error(JSON.stringify(created));

// One request body may be at most 4 MiB: send 500 rows at a time.
for (let i = 0; i < rows.length; i += 500) {
  const documents = rows.slice(i, i + 500);
  const res = await headband("POST", "/v1/bulk", { index: INDEX, primaryKey: "id", documents });
  if (res.status >= 300) throw new Error(`bulk failed: ${res.status} ${JSON.stringify(res.data)}`);
}
console.log(`Upserted ${rows.length} rows into ${INDEX}`);

// Rows deleted at the source stay in the index until you delete their ids.
if (DELETE_IDS.length > 0) {
  const res = await headband("DELETE", `/v1/documents?index=${INDEX}`, { ids: DELETE_IDS });
  console.log(`Deleted ${DELETE_IDS.join(",")}: HTTP ${res.status}`);
}
