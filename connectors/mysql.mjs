#!/usr/bin/env node
// MySQL to Headband: a bounded backfill of one table into one index.
// Works with MySQL 8, PlanetScale and other MySQL-compatible servers.
//
//   node --env-file=.env mysql.mjs
//
// Uses the mysql2 package (no mysql command-line client needed).
import mysql from "mysql2/promise";
import {
  assertSafeSqlIdentifier,
  parsePositiveInt,
  readHeadbandEnv,
  runMain,
  runSync,
  toDocuments,
} from "./lib/headband.mjs";

const env = process.env;
const databaseUrl = env.MYSQL_URL || env.MYSQL_DATABASE_URL || env.DATABASE_URL;
const table = assertSafeSqlIdentifier(env.MYSQL_TABLE || env.SOURCE_TABLE || "products", "MYSQL_TABLE");
const primaryKey = assertSafeSqlIdentifier(
  env.MYSQL_PRIMARY_KEY || env.SOURCE_PRIMARY_KEY || "id",
  "MYSQL_PRIMARY_KEY"
);
const limit = parsePositiveInt(env.MYSQL_SYNC_LIMIT, 1000, "MYSQL_SYNC_LIMIT");
// MYSQL_SSL_MODE=REQUIRED (or VERIFY_IDENTITY) turns TLS on. PlanetScale needs it.
const sslMode = (env.MYSQL_SSL_MODE || "").toUpperCase();

if (!databaseUrl) throw new Error("Set MYSQL_URL, MYSQL_DATABASE_URL or DATABASE_URL");

const cfg = readHeadbandEnv(env, { index: table, primaryKey, deleteIdsVar: "MYSQL_DELETE_IDS" });

function connectionOptions() {
  const url = new URL(databaseUrl);
  if (url.protocol !== "mysql:") throw new Error("MYSQL_URL must use the mysql:// protocol");
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!database) throw new Error("MYSQL_URL must include a database name");
  const options = {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username || "root"),
    password: decodeURIComponent(url.password || ""),
    database,
    // Keep DECIMAL and BIGINT values as JSON numbers where they fit.
    decimalNumbers: true,
    supportBigNumbers: true,
    // DATETIME and TIMESTAMP values are read as this zone. MySQL servers usually run in UTC.
    timezone: env.MYSQL_TIMEZONE || "Z",
    // TINYINT(1) is how MySQL stores booleans. Send true/false, not 1/0, so
    // filters like in_stock = true work in Headband.
    typeCast(field, next) {
      if (field.type === "TINY" && field.length === 1) {
        const value = field.string();
        return value === null ? null : value === "1";
      }
      return next();
    },
  };
  if (sslMode && sslMode !== "DISABLED") {
    options.ssl = { rejectUnauthorized: sslMode === "VERIFY_IDENTITY" || sslMode === "VERIFY_CA" };
  }
  return options;
}

runMain(async () => {
  const connection = await mysql.createConnection(connectionOptions());
  try {
    // Identifiers are checked above, so they are safe to quote into the SQL.
    const [rows] = await connection.query(
      `select * from \`${table}\` order by \`${primaryKey}\` asc limit ?`,
      [limit]
    );
    const documents = toDocuments(rows, primaryKey, cfg);
    console.log(`Read ${rows.length} row(s) from ${table}`);

    await runSync(cfg, {
      connector: "mysql",
      source: table,
      documents,
      sourceCount: async () => {
        const [result] = await connection.query(`select count(*) as count from \`${table}\``);
        return Number(result[0]?.count ?? 0);
      },
    });
  } finally {
    await connection.end();
  }
});
