// Inline mode: no outbox and no worker. Changes are pushed from this process,
// batched, right after each write. Needs HEADBAND_API_KEY (a project admin key).
import { eq } from "drizzle-orm";
import { withHeadbandSync } from "@headband/drizzle";
import { HeadbandClient, MicroBatcher, pushChanges } from "@headband/sync";
import { db, pool } from "../db";
import config, { adapter } from "../headband.config";
import { products } from "../schema";

const client = new HeadbandClient({ url: config.url, adminKey: process.env.HEADBAND_API_KEY! });
const batcher = new MicroBatcher({
  debounceMs: 200,
  maxDocs: 500,
  onFlush: async (changes) => {
    const { pushed, deleted, failed } = await pushChanges({ adapter, config, client, changes });
    console.log(`flushed: pushed ${pushed}, deleted ${deleted}, failed ${failed.length}`);
    for (const f of failed) console.error(`[headband] ${f.index}/${f.id}: ${f.message}`);
  },
});
const syncedDb = withHeadbandSync(db, { adapter, mode: "inline", batcher });

await syncedDb.update(products).set({ price: 109 }).where(eq(products.title, "Lightweight rain jacket"));
await batcher.flushNow();
await pool.end();
