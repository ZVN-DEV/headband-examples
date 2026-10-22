// Shared Headband side of every connector script: config from env, bulk upsert,
// deletes, index creation, count reconciliation, sample search, run logs.
// Node 18 or later (uses the global fetch). No dependencies.
import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

// ---------- env parsing ----------

export function parsePositiveInt(value, fallback, label) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${label} must be a positive integer`);
  return parsed;
}

export function parseNonNegativeInt(value, fallback, label) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
  return parsed;
}

export function parseBoolean(value, fallback = false) {
  if (value === undefined || value === "") return fallback;
  const v = value.toLowerCase();
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  throw new Error("boolean value must be one of true/false/1/0/yes/no/on/off");
}

export function parseCsv(value) {
  if (!value) return undefined;
  const parts = value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : undefined;
}

export function assertSafeSqlIdentifier(value, label) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) {
    throw new Error(`${label} must be a simple SQL identifier`);
  }
  return value;
}

/**
 * Reads the Headband settings every connector shares. `defaults` lets a
 * connector pick its own default index name and delete-id variable.
 */
export function readHeadbandEnv(env = process.env, defaults = {}) {
  const adminKey = env.HEADBAND_ADMIN_KEY;
  if (!adminKey) throw new Error("Set HEADBAND_ADMIN_KEY (a project admin key, hb_adm_...)");
  const deleteIds = parseCsv(
    (defaults.deleteIdsVar && env[defaults.deleteIdsVar]) || env.HEADBAND_DELETE_IDS
  );
  return {
    url: (env.HEADBAND_URL || "https://headband.dev").replace(/\/+$/, ""),
    adminKey,
    searchKey: env.HEADBAND_SEARCH_KEY || adminKey,
    index: env.HEADBAND_INDEX || defaults.index,
    primaryKey: defaults.primaryKey || "id",
    engine: env.HEADBAND_ENGINE || undefined,
    createIndex: parseBoolean(env.HEADBAND_CREATE_INDEX, true),
    batchSize: parsePositiveInt(env.HEADBAND_BATCH_SIZE, 10000, "HEADBAND_BATCH_SIZE"),
    retryAttempts: parsePositiveInt(env.HEADBAND_RETRY_ATTEMPTS, 3, "HEADBAND_RETRY_ATTEMPTS"),
    retryBaseDelayMs: parsePositiveInt(
      env.HEADBAND_RETRY_BASE_DELAY_MS,
      500,
      "HEADBAND_RETRY_BASE_DELAY_MS"
    ),
    includeFields: parseCsv(env.HEADBAND_FIELDS),
    excludeFields: parseCsv(env.HEADBAND_EXCLUDE_FIELDS),
    deleteIds,
    reconcile: parseBoolean(env.HEADBAND_RECONCILE),
    reconcileStrict: parseBoolean(env.HEADBAND_RECONCILE_STRICT),
    reconcileDelayMs: parseNonNegativeInt(
      env.HEADBAND_RECONCILE_DELAY_MS,
      2000,
      "HEADBAND_RECONCILE_DELAY_MS"
    ),
    syncLogPath: env.HEADBAND_SYNC_LOG_PATH || undefined,
    deadLetterPath: env.HEADBAND_DEAD_LETTER_PATH || undefined,
    reportRuns: parseBoolean(env.HEADBAND_REPORT_RUNS, false),
  };
}

// ---------- documents ----------

export function projectRow(row, { includeFields, excludeFields } = {}) {
  const include = includeFields?.length ? new Set(includeFields) : null;
  const exclude = new Set(excludeFields ?? []);
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    if (include && !include.has(key)) continue;
    if (exclude.has(key)) continue;
    out[key] = value;
  }
  return out;
}

/** Projects rows and checks each still has its primary key. */
export function toDocuments(rows, primaryKey, projection) {
  return rows.map((row, i) => {
    const doc = projectRow(row, projection);
    if (!(primaryKey in doc)) {
      throw new Error(`row ${i} is missing primary key '${primaryKey}' after projection`);
    }
    return doc;
  });
}

// One /v1/bulk request may carry at most 4 MB of JSON. Stay well under it.
const MAX_REQUEST_BYTES = 3_500_000;

/** Splits documents into request-sized groups by count and by JSON size. */
export function chunkForRequests(documents, maxDocs) {
  const chunks = [];
  let current = [];
  let bytes = 2;
  for (const doc of documents) {
    const size = Buffer.byteLength(JSON.stringify(doc)) + 1;
    if (current.length > 0 && (current.length >= maxDocs || bytes + size > MAX_REQUEST_BYTES)) {
      chunks.push(current);
      current = [];
      bytes = 2;
    }
    current.push(doc);
    bytes += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

// ---------- logs ----------

const SENSITIVE_FIELD_RE = /(^authorization$|api[_-]?key|token|secret|password|^key$)/i;

export function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE_FIELD_RE.test(k) ? "[redacted]" : redact(v);
  }
  return out;
}

/** Appends one JSON line to a file. Does nothing when no path is set. */
export async function appendJsonl(filePath, entry) {
  if (!filePath) return;
  await mkdir(dirname(filePath), { recursive: true });
  const line = { at: new Date().toISOString(), ...entry };
  if (line.details !== undefined) line.details = redact(line.details);
  await appendFile(filePath, `${JSON.stringify(line)}\n`, "utf8");
}

// ---------- HTTP ----------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Calls the Headband API. Retries 429 and 5xx answers with exponential
 * backoff, waiting at least as long as a Retry-After header asks.
 * Returns { status, body }. Throws on any other non-2xx answer.
 */
export async function headbandRequest(cfg, { method, path, key, body, allow404 = false }) {
  let lastStatus = 0;
  let lastBody = {};
  for (let attempt = 1; attempt <= cfg.retryAttempts; attempt++) {
    const res = await fetch(`${cfg.url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${key ?? cfg.adminKey}`,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await res.json().catch(() => ({}));
    if (res.ok || (allow404 && res.status === 404)) return { status: res.status, body: payload };

    lastStatus = res.status;
    lastBody = payload;
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt === cfg.retryAttempts) break;

    const backoff = cfg.retryBaseDelayMs * 2 ** (attempt - 1);
    const retryAfter = Number.parseFloat(res.headers.get("retry-after") ?? "");
    const wait = Number.isFinite(retryAfter) ? Math.max(backoff, retryAfter * 1000) : backoff;
    await sleep(wait);
  }
  const error = new Error(
    `Headband ${method} ${path} failed (${lastStatus}): ${JSON.stringify(lastBody)}`
  );
  error.status = lastStatus;
  throw error;
}

/** Number of documents in the index, or null when the index does not exist. */
export async function indexDocumentCount(cfg, index = cfg.index) {
  const { status, body } = await headbandRequest(cfg, {
    method: "GET",
    path: `/v1/indexes/${encodeURIComponent(index)}/stats`,
    allow404: true,
  });
  if (status === 404) return null;
  const count = body?.numberOfDocuments ?? body?.data?.numberOfDocuments;
  if (typeof count !== "number") throw new Error("stats response is missing numberOfDocuments");
  return count;
}

/**
 * Creates the index when it does not exist yet (unless HEADBAND_CREATE_INDEX=false),
 * then waits until its stats answer. /v1/bulk does not create indexes.
 */
export async function ensureIndex(cfg) {
  if ((await indexDocumentCount(cfg)) !== null) return false;
  if (!cfg.createIndex) {
    throw new Error(`Index '${cfg.index}' does not exist and HEADBAND_CREATE_INDEX=false`);
  }
  const body = { uid: cfg.index, primaryKey: cfg.primaryKey };
  if (cfg.engine) body.engine = cfg.engine;
  await headbandRequest(cfg, { method: "POST", path: "/v1/indexes", body });
  for (let i = 0; i < 30; i++) {
    if ((await indexDocumentCount(cfg)) !== null) return true;
    await sleep(1000);
  }
  throw new Error(`Index '${cfg.index}' was created but its stats did not answer within 30 s`);
}

/** Upserts documents through POST /v1/bulk, one request per chunk. */
export async function bulkUpsert(cfg, documents) {
  const results = [];
  for (const chunk of chunkForRequests(documents, cfg.batchSize)) {
    const { body } = await headbandRequest(cfg, {
      method: "POST",
      path: `/v1/bulk?batchSize=${Math.max(100, Math.min(cfg.batchSize, 50000))}`,
      body: { index: cfg.index, primaryKey: cfg.primaryKey, documents: chunk },
    });
    results.push(body);
  }
  return results;
}

/** Deletes documents by id through DELETE /v1/documents?index=. */
export async function deleteDocuments(cfg, ids) {
  const { body } = await headbandRequest(cfg, {
    method: "DELETE",
    path: `/v1/documents?index=${encodeURIComponent(cfg.index)}`,
    body: { ids },
  });
  return body;
}

/** A small empty-query search, to prove the index answers with the search key. */
export async function sampleSearch(cfg) {
  const { body } = await headbandRequest(cfg, {
    method: "POST",
    path: "/v1/search",
    key: cfg.searchKey,
    body: { index: cfg.index, q: "", limit: 5 },
  });
  return body;
}

/** Records the run on the project overview (POST /v1/connectors/runs). Opt in. */
export async function reportRun(cfg, run) {
  if (!cfg.reportRuns) return;
  try {
    await headbandRequest(cfg, {
      method: "POST",
      path: "/v1/connectors/runs",
      body: { mode: "self_hosted", indexUid: cfg.index, ...run },
    });
  } catch (error) {
    console.warn(`Could not record the connector run: ${error.message}`);
  }
}

// ---------- the shared run ----------

/**
 * Runs one sync: create the index if needed, upsert the documents, apply
 * deletes, run a sample search and optionally compare counts.
 *
 * - connector: the connector slug (postgres, mysql, shopify, stripe, batadb-search)
 * - source: a label for logs (table name, "shopify_products", ...)
 * - documents: the documents to upsert
 * - sourceCount: an async function returning the number of documents the
 *   source should have in the index, used when HEADBAND_RECONCILE=true
 */
export async function runSync(cfg, { connector, source, documents, sourceCount }) {
  const runId = randomUUID();
  const log = (entry) => appendJsonl(cfg.syncLogPath, { connector, index: cfg.index, source, ...entry });
  const deadLetter = (entry) =>
    appendJsonl(cfg.deadLetterPath, {
      connector,
      index: cfg.index,
      source,
      status: "dead_letter",
      ...entry,
    });
  const summary = { index: cfg.index, upserted: 0, deleted: 0, reconcile: null };

  await log({ stage: "start", status: "started", count: documents.length });
  await reportRun(cfg, { connectorSlug: connector, status: "started", externalRunId: runId, source });

  try {
    if (documents.length === 0 && !cfg.deleteIds?.length) {
      console.log(`No ${source} records or delete ids; nothing to sync.`);
      await log({ stage: "source-read", status: "skipped", count: 0 });
      await reportRun(cfg, {
        connectorSlug: connector,
        status: "skipped",
        externalRunId: runId,
        source,
        count: 0,
      });
      return summary;
    }

    if (await ensureIndex(cfg)) console.log(`Created index ${cfg.index}`);

    if (documents.length > 0) {
      try {
        const results = await bulkUpsert(cfg, documents);
        summary.upserted = documents.length;
        await log({ stage: "bulk", status: "succeeded", count: documents.length, details: results });
        console.log(`Upserted ${documents.length} document(s) from ${source} into ${cfg.index}`);
      } catch (error) {
        await deadLetter({
          stage: "bulk",
          count: documents.length,
          details: { error: error.message, documents },
        });
        throw error;
      }
    }

    if (cfg.deleteIds?.length) {
      try {
        const result = await deleteDocuments(cfg, cfg.deleteIds);
        summary.deleted = cfg.deleteIds.length;
        await log({ stage: "delete", status: "succeeded", count: cfg.deleteIds.length, details: result });
        console.log(`Requested deletion of ${cfg.deleteIds.length} document(s) from ${cfg.index}`);
      } catch (error) {
        await deadLetter({
          stage: "delete",
          count: cfg.deleteIds.length,
          details: { error: error.message, ids: cfg.deleteIds },
        });
        throw error;
      }
    }

    const sample = await sampleSearch(cfg);
    const hits = sample?.hits ?? sample?.data?.hits ?? [];
    await log({ stage: "sample-search", status: "succeeded", count: hits.length });
    console.log(`Sample search returned ${hits.length} hit(s)`);

    if (cfg.reconcile) {
      // Writes on some engines are applied a moment after the API answers.
      if (cfg.reconcileDelayMs > 0) await sleep(cfg.reconcileDelayMs);
      const expected = await sourceCount();
      const actual = (await indexDocumentCount(cfg)) ?? 0;
      const delta = actual - expected;
      summary.reconcile = { sourceCount: expected, indexDocumentCount: actual, delta, matched: delta === 0 };
      console.log(
        `Reconcile: source=${expected} index=${actual} delta=${delta} matched=${delta === 0}`
      );
      await log({ stage: "reconcile", status: delta === 0 ? "succeeded" : "failed", details: summary.reconcile });
      if (delta !== 0 && cfg.reconcileStrict) {
        throw new Error(`Reconcile failed: source=${expected} index=${actual} delta=${delta}`);
      }
    }

    await reportRun(cfg, {
      connectorSlug: connector,
      status: "succeeded",
      externalRunId: runId,
      source,
      count: summary.upserted,
      details: { deleted: summary.deleted, reconcile: summary.reconcile },
    });
    return summary;
  } catch (error) {
    await log({ stage: "run", status: "failed", details: { error: error.message } });
    await reportRun(cfg, {
      connectorSlug: connector,
      status: "failed",
      externalRunId: runId,
      source,
      error: error.message,
    });
    throw error;
  }
}

/** Standard entry point: run main, print the error and exit 1 on failure. */
export function runMain(main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
