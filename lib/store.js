// Order storage backed by Upstash Redis (REST API).
//
// Env var names: accepts whichever a Vercel Redis integration injects, in order —
//   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN   (Upstash connected directly)
//   KV_REST_API_URL        / KV_REST_API_TOKEN          (Vercel Marketplace / KV)
//   REDIS_REST_URL         / REDIS_REST_TOKEN           (generic fallback)
// So no code change is needed regardless of which store the owner provisions.
//
// For local/offline tests only, set ALLOW_MEMORY_STORE=1 (and leave the REST
// env vars unset) to use an in-process Map. This never persists across serverless
// invocations, so it is for tests, never production.

const REST_URL = () =>
  process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || process.env.REDIS_REST_URL;
const REST_TOKEN = () =>
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || process.env.REDIS_REST_TOKEN;
const useMemory = () => process.env.ALLOW_MEMORY_STORE === "1" && !REST_URL();

// ---- in-memory fallback (tests) -------------------------------------------
const mem = new Map();
const memExp = new Map();
function memExpired(key) {
  const t = memExp.get(key);
  if (t && Date.now() > t) {
    mem.delete(key);
    memExp.delete(key);
    return true;
  }
  return false;
}
function memCommand(cmd) {
  const op = String(cmd[0]).toUpperCase();
  const key = cmd[1];
  if (key) memExpired(key);
  switch (op) {
    case "SET": {
      const val = cmd[2];
      const hasNX = cmd.slice(3).some((a) => String(a).toUpperCase() === "NX");
      if (hasNX && mem.has(key)) return null;
      mem.set(key, String(val));
      const exIdx = cmd.findIndex((a) => String(a).toUpperCase() === "EX");
      if (exIdx !== -1 && cmd[exIdx + 1]) memExp.set(key, Date.now() + Number(cmd[exIdx + 1]) * 1000);
      return "OK";
    }
    case "GET":
      return mem.has(key) ? mem.get(key) : null;
    case "DEL": {
      const had = mem.delete(key);
      memExp.delete(key);
      return had ? 1 : 0;
    }
    case "INCR": {
      const n = (Number(mem.get(key)) || 0) + 1;
      mem.set(key, String(n));
      return n;
    }
    case "EXPIRE":
      if (!mem.has(key)) return 0;
      memExp.set(key, Date.now() + Number(cmd[2]) * 1000);
      return 1;
    default:
      throw new Error("memory store: unsupported command " + op);
  }
}

/**
 * Run a single Redis command, e.g. redis(["SET", key, val, "NX"]).
 * Returns the raw result (or null).
 */
export async function redis(command) {
  if (useMemory()) return memCommand(command);
  const url = REST_URL();
  const token = REST_TOKEN();
  if (!url || !token)
    throw new Error(
      "Redis REST env missing (set UPSTASH_REDIS_REST_URL/TOKEN, or KV_REST_API_URL/TOKEN)"
    );
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error("redis http " + res.status);
  const j = await res.json();
  if (j && j.error) throw new Error("redis: " + j.error);
  return j ? j.result : null;
}
