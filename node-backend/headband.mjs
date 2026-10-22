// A small Headband REST helper: plain fetch, no SDK.
const BASE = process.env.HEADBAND_URL || "https://headband.dev";

export async function hb(method, path, key, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status} ${data?.code ?? ""} ${data?.error ?? text}`);
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data;
}

// Writes on Meilisearch return a taskUid to poll. Typesense, Elasticsearch and
// Visor apply writes before answering, and their task is already "succeeded".
export async function waitForTask(key, index, taskUid, timeoutMs = 30_000) {
  if (taskUid === undefined || taskUid === null) return null;
  const start = Date.now();
  for (;;) {
    const task = await hb("GET", `/v1/tasks/${taskUid}?index=${encodeURIComponent(index)}`, key);
    if (task.status === "succeeded") return task;
    if (task.status === "failed") throw new Error(`task ${taskUid} failed: ${JSON.stringify(task.error)}`);
    if (Date.now() - start > timeoutMs) throw new Error(`task ${taskUid} still ${task.status}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}
