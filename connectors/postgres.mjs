#!/usr/bin/env node
// Postgres to Headband: a bounded backfill of one table into one index.
// Works with any Postgres: Neon, Supabase, RDS, BataDB, or your own server.
//
//   node --env-file=.env postgres.mjs
//
// Reads up to POSTGRES_SYNC_LIMIT rows ordered by the primary key, upserts them
// through POST /v1/bulk, deletes the ids in HEADBAND_DELETE_IDS, runs a sample
// search, and with HEADBAND_RECONCILE=true compares the table's row count with
// the index's document count.
import pg from "pg";
import {
  assertSafeSqlIdentifier,
  parsePositiveInt,
  readHeadbandEnv,
  runMain,
  runSync,
  toDocuments,
} from "./lib/headband.mjs";

const env = process.env;
// BATADB_DATABASE_URL is accepted so the BataDB recipe can use this script as is.
const databaseUrl = env.POSTGRES_DATABASE_URL || env.BATADB_DATABASE_URL || env.DATABASE_URL;
const isBataDb = !env.POSTGRES_DATABASE_URL && Boolean(env.BATADB_DATABASE_URL);
const table = assertSafeSqlIdentifier(
  env.POSTGRES_TABLE || env.BATADB_TABLE || env.SOURCE_TABLE || "products",
  "POSTGRES_TABLE"
);
const primaryKey = assertSafeSqlIdentifier(
  env.POSTGRES_PRIMARY_KEY || env.BATADB_PRIMARY_KEY || env.SOURCE_PRIMARY_KEY || "id",
  "POSTGRES_PRIMARY_KEY"
);
const limit = parsePositiveInt(
  env.POSTGRES_SYNC_LIMIT || env.BATADB_SYNC_LIMIT,
  1000,
  "POSTGRES_SYNC_LIMIT"
);

if (!databaseUrl) throw new Error("Set POSTGRES_DATABASE_URL, BATADB_DATABASE_URL or DATABASE_URL");

const cfg = readHeadbandEnv(env, {
  index: table,
  primaryKey,
  deleteIdsVar: isBataDb ? "BATADB_DELETE_IDS" : "POSTGRES_DELETE_IDS",
});

// node-postgres warns that sslmode=require will mean verify-full in its next
// major version. Ask for verify-full now so the meaning does not change under you.
function normalizeConnectionString(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return value;
    if (url.searchParams.get("uselibpqcompat") === "true") return value;
    const mode = url.searchParams.get("sslmode")?.toLowerCase();
    if (mode && ["prefer", "require", "verify-ca"].includes(mode)) {
      url.searchParams.set("sslmode", "verify-full");
      return url.toString();
    }
  } catch {
    // Not a URL (for example a key=value string): pass it through.
  }
  return value;
}

runMain(async () => {
  const client = new pg.Client({ connectionString: normalizeConnectionString(databaseUrl) });
  await client.connect();
  try {
    const { rows } = await client.query(
      `select * from ${table} order by ${primaryKey} asc limit $1`,
      [limit]
    );
    const documents = toDocuments(rows, primaryKey, cfg);
    console.log(`Read ${rows.length} row(s) from ${table}`);

    await runSync(cfg, {
      connector: isBataDb ? "batadb-search" : "postgres",
      source: table,
      documents,
      sourceCount: async () => {
        const result = await client.query(`select count(*)::int as count from ${table}`);
        return Number(result.rows[0]?.count ?? 0);
      },
    });
  } finally {
    await client.end();
  }
});
