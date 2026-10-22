// Its own file: db.ts is imported by headband.config.ts.
// Use syncedDb.insert/update/delete/transaction exactly like db. Each mutation
// also writes a row to the headband_outbox table, in the same statement's
// connection; `headband sync worker` pushes those rows to Headband.
import { withHeadbandSync } from "@headband/drizzle";
import { db } from "./db";
import { adapter } from "./headband.config";

export const syncedDb = withHeadbandSync(db, { adapter, mode: "outbox" });
