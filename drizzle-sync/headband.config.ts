// The headband CLI reads this file: the default export is the sync config,
// the named `adapter` export gives the CLI access to your tables.
import { defineConfig, rel } from "@headband/sync";
import { drizzleAdapter } from "@headband/drizzle";
import { db } from "./db";
import * as schema from "./schema";

const config = defineConfig({
  url: process.env.HEADBAND_URL ?? "https://headband.dev",
  // The project the indexes belong to. The CLI's login key is org-wide, so
  // without this, `schema apply` creates the indexes in your Default project.
  projectId: process.env.HEADBAND_PROJECT_ID!,
  indexes: [
    {
      name: process.env.HEADBAND_INDEX ?? "products",
      source: "products",
      primaryKey: "id",
      shouldIndex: (row) => row.active === true,
      fields: { title: true, price: true, brandName: rel("brands", "name") },
      settings: {
        searchableAttributes: ["title", "brandName"],
        filterableAttributes: ["price", "brandName"],
        sortableAttributes: ["price"],
      },
    },
  ],
  sync: { mode: "outbox" },
});

export default config;

// @headband/drizzle 0.1.0 types db.execute more narrowly than drizzle-orm's own
// signature, so a strict TypeScript build needs this cast. It is safe: the
// adapter only calls db.execute.
type AdapterDb = Parameters<typeof drizzleAdapter>[0]["db"];
export const adapter = drizzleAdapter({ db: db as unknown as AdapterDb, schema, config });
