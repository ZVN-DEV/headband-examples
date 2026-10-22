// Writes through syncedDb (outbox mode). Each mutation queues an outbox row;
// run `npx headband sync worker --budget-ms 20000` afterwards to push them.
import { eq } from "drizzle-orm";
import { pool } from "../db";
import { brands, products } from "../schema";
import { syncedDb } from "../synced-db";

const [fabrikam] = await syncedDb.select().from(brands).where(eq(brands.name, "Fabrikam"));

// Create: a new product.
await syncedDb.insert(products).values({ title: "Insulated down jacket", price: 249, brandId: fabrikam.id });

// Update: a price change.
await syncedDb.update(products).set({ price: 99 }).where(eq(products.title, "Trail running shoes"));

// Update that drops the row out of the index (shouldIndex: active === true).
await syncedDb.update(products).set({ active: false }).where(eq(products.title, "Road running shoes"));

// Delete.
await syncedDb.delete(products).where(eq(products.title, "Waterproof hiking boots"));

const { rows } = await pool.query("select count(*)::int as n from headband_outbox");
console.log(`4 writes done, ${rows[0].n} outbox row(s) waiting for the worker`);
await pool.end();
