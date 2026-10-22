// An A/B test between two engines: the same products on Meilisearch (baseline) and
// Typesense (candidate). Simulated visitors get a variant, search it, view, click and buy,
// and every step is reported to Headband so Analytics > Experiments can compare them.
//
//   node --env-file=.env ab.mjs setup           create and fill both indexes
//   node --env-file=.env ab.mjs run             simulate visitors (hosted assignment)
//   ASSIGNMENT=local node --env-file=.env ab.mjs run   split in this process instead
//   node --env-file=.env ab.mjs assign          only show who gets which variant
//   node --env-file=.env ab.mjs teardown        delete both indexes
const BASE = process.env.HEADBAND_URL || "https://headband.dev";
const ADMIN = process.env.HEADBAND_ADMIN_KEY; // hb_adm_..., setup and teardown only
const SEARCH = process.env.HEADBAND_SEARCH_KEY; // hb_src_..., everything a visitor does
const EXPERIMENT = process.env.EXPERIMENT_KEY || "products-engine-test";
const BASELINE = process.env.BASELINE_INDEX || "products_meili";
const CANDIDATE = process.env.CANDIDATE_INDEX || "products_typesense";
const VISITORS = Number(process.env.VISITORS || 20);

async function hb(method, path, key, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data;
}

// ---- 1. Two indexes with the same data --------------------------------------------------

const products = [
  { id: "1", title: "Trail running shoes", category: "shoes", price: 129 },
  { id: "2", title: "Road running shoes", category: "shoes", price: 149 },
  { id: "3", title: "Waterproof hiking boots", category: "shoes", price: 189 },
  { id: "4", title: "Lightweight rain jacket", category: "jackets", price: 159 },
  { id: "5", title: "Insulated down jacket", category: "jackets", price: 249 },
  { id: "6", title: "Fleece jacket", category: "jackets", price: 89 },
];

async function setup() {
  for (const [index, engine] of [
    [BASELINE, "meilisearch"],
    [CANDIDATE, "typesense"],
  ]) {
    const created = await hb("POST", "/v1/indexes", ADMIN, { uid: index, primaryKey: "id", engine });
    const added = await hb("POST", `/v1/documents?index=${index}`, ADMIN, products);
    // Meilisearch queues the write; Typesense has applied it already.
    for (let i = 0; added.taskUid != null && i < 120; i++) {
      const task = await hb("GET", `/v1/tasks/${added.taskUid}?index=${index}`, ADMIN);
      if (task.status === "succeeded") break;
      await new Promise((r) => setTimeout(r, 250));
    }
    console.log(`${index}: ${products.length} products on ${created.engine}`);
  }
}

async function teardown() {
  for (const index of [BASELINE, CANDIDATE]) {
    await hb("DELETE", `/v1/indexes/${index}`, ADMIN).catch((e) => console.log(e.message));
    console.log(`deleted ${index}`);
  }
}

// ---- 2. Which variant does a visitor get? ---------------------------------------------

// Hosted: Headband applies the rule saved in Analytics > Experiments. The same subjectId
// always gets the same variant. assigned is false when the rule is paused, killed, or the
// visitor is outside trafficPercent; then serve the baseline and record nothing.
let warned = false;
async function hostedAssignment(subjectId, sessionId) {
  try {
    const { data } = await hb("POST", "/v1/experiments/assign", SEARCH, {
      experimentKey: EXPERIMENT,
      subjectId,
      sessionId,
    });
    return data.assigned ? { variant: data.variant, index: data.indexUid } : null;
  } catch (err) {
    // 404 experiment_config_not_found: no rule saved under this key yet. Serve the baseline.
    if (err.code !== "experiment_config_not_found") throw err;
    if (!warned) console.warn(`No rule "${EXPERIMENT}" yet: create it in Analytics > Experiments.`);
    warned = true;
    return null;
  }
}

// Local: split in your own code, 50/50 by a stable hash of the visitor id.
function localAssignment(subjectId) {
  let hash = 2166136261;
  for (const ch of `${EXPERIMENT}:${subjectId}`) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return (hash >>> 0) % 2 === 0
    ? { variant: "baseline", index: BASELINE }
    : { variant: "candidate", index: CANDIDATE };
}

async function assign(subjectId, sessionId) {
  return process.env.ASSIGNMENT === "local"
    ? localAssignment(subjectId)
    : hostedAssignment(subjectId, sessionId);
}

// ---- 3. Search and report --------------------------------------------------------------

async function event(eventType, assignment, sessionId, extra = {}) {
  await hb("POST", "/v1/experiments/events", SEARCH, {
    eventType,
    experimentKey: EXPERIMENT,
    variant: assignment.variant,
    indexUid: assignment.index,
    sessionId,
    ...extra,
  });
}

async function visit(n) {
  const subjectId = `user_${n}`; // your logged-in user id, or an anonymous id in a cookie
  const sessionId = `sess_${n}`;
  const assignment = await assign(subjectId, sessionId);
  const q = n % 3 === 0 ? "jacket" : "running";

  if (!assignment) {
    await hb("POST", "/v1/search", SEARCH, { index: BASELINE, q });
    return "not in the test";
  }

  // Tag the search so Headband counts it for this variant (searches, zero results, latency).
  const result = await hb("POST", "/v1/search", SEARCH, {
    index: assignment.index,
    q,
    experimentKey: EXPERIMENT,
    variant: assignment.variant,
    sessionId,
  });
  await event("experiment_view", assignment, sessionId, { query: q });

  const top = result.hits[0];
  if (top) {
    await event("search_result_click", assignment, sessionId, {
      query: q,
      metadata: { documentId: top.id, position: 1 },
    });
    if (n % 2 === 0) {
      // conversionValue is a whole number, such as cents.
      await event("conversion", assignment, sessionId, {
        query: q,
        conversionValue: top.price * 100,
        metadata: { orderId: `order_${n}` },
      });
    }
  }
  return `${assignment.variant} (${assignment.index}), ${result.hits.length} hit(s) for "${q}"`;
}

// ---- main -------------------------------------------------------------------------------

const command = process.argv[2];
if (!SEARCH || (["setup", "teardown"].includes(command) && !ADMIN)) {
  throw new Error("Set HEADBAND_SEARCH_KEY, and HEADBAND_ADMIN_KEY for setup and teardown");
}

if (command === "setup") await setup();
else if (command === "teardown") await teardown();
else if (command === "assign") {
  const counts = {};
  for (let n = 1; n <= VISITORS; n++) {
    const a = await hostedAssignment(`user_${n}`, `sess_${n}`);
    const again = await hostedAssignment(`user_${n}`, `sess_other_${n}`);
    if (a?.variant !== again?.variant) throw new Error(`user_${n} changed variant`);
    const key = a ? a.variant : "not assigned";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  console.log(`${VISITORS} visitors, each asked twice (same variant both times):`, counts);
} else if (command === "run") {
  for (let n = 1; n <= VISITORS; n++) console.log(`user_${n}: ${await visit(n)}`);
  console.log(`\nOpen Analytics > Experiments in the dashboard and pick this project.`);
} else {
  console.log("usage: node --env-file=.env ab.mjs setup|run|assign|teardown");
}
