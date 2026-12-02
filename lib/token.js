// HS256 signed tokens (JWT-compatible) for magic-link login and access cookies.
// Node runtime only (API functions). The Edge middleware uses lib/edge-verify.js,
// which accepts the exact same token format.
//
// Secret: APP_SECRET env var. Never hard-code it.
import crypto from "node:crypto";

function secret() {
  const s = process.env.APP_SECRET;
  if (!s) throw new Error("APP_SECRET missing");
  return s;
}

const b64url = (input) => Buffer.from(input).toString("base64url");
const b64urlJSON = (obj) => b64url(JSON.stringify(obj));

/**
 * Sign a token.
 * @param {object} claims  e.g. { email, oid, typ, access_exp }
 * @param {object} opts    { expiresInSec }
 */
export function signToken(claims, { expiresInSec } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iat: now, ...claims };
  if (expiresInSec) payload.exp = now + Math.max(0, Math.floor(expiresInSec));
  const header = { alg: "HS256", typ: "JWT" };
  const data = b64urlJSON(header) + "." + b64urlJSON(payload);
  const sig = crypto.createHmac("sha256", secret()).update(data).digest("base64url");
  return data + "." + sig;
}

/**
 * Verify a token. Returns the payload object, or null if invalid/expired.
 */
export function verifyToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const data = parts[0] + "." + parts[1];
  const expected = crypto.createHmac("sha256", secret()).update(data).digest("base64url");
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (payload.exp && Math.floor(Date.now() / 1000) > payload.exp) return null;
  return payload;
}
