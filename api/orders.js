// Owner-only orders view (API). Returns the list of paid orders from Upstash so
// the owner can see who bought, how much, when, and the access/refund windows.
//
// Security:
//   - Gated by a SEPARATE password env var, ORDERS_PASSWORD — never APP_SECRET or
//     any payment/token secret. If it is unset, the endpoint refuses everything.
//   - Password is compared in constant time.
//   - No secret ever reaches the page: /lab/orders is a plain form that POSTs the
//     typed password here; only this server reads the store.
//   - Response is marked noindex and no-store.
//
// It reads order records written by the payment webhook (order:{oid} = JSON).
import crypto from "crypto";
import { redis } from "../lib/store.js";
import { LOGIN_TRACKING_SINCE } from "../lib/orders.js";

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch (e) {
    return {};
  }
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");

  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "method" });
    return;
  }

  const expected = process.env.ORDERS_PASSWORD;
  if (!expected) {
    res.status(500).json({ ok: false, error: "not_configured" });
    return;
  }

  const body = await readBody(req);
  const password = String(body.password || "");
  if (!password || !safeEqual(password, expected)) {
    res.status(401).json({ ok: false, error: "auth" });
    return;
  }

  const emailFilter = String(body.email || "").toLowerCase().trim();

  // Collect all order:* keys via SCAN (small volume; cap for safety).
  let cursor = "0";
  const keys = [];
  try {
    do {
      const r = await redis(["SCAN", cursor, "MATCH", "order:*", "COUNT", 500]);
      cursor = String(r && r[0] != null ? r[0] : "0");
      const batch = (r && r[1]) || [];
      for (const k of batch) keys.push(k);
    } while (cursor !== "0" && keys.length < 5000);
  } catch (e) {
    console.error("orders: scan error", e.message);
    res.status(500).json({ ok: false, error: "store" });
    return;
  }

  const orders = [];
  for (let i = 0; i < keys.length; i += 100) {
    const slice = keys.slice(i, i + 100);
    let vals;
    try {
      vals = await redis(["MGET", ...slice]);
    } catch (e) {
      console.error("orders: mget error", e.message);
      continue;
    }
    for (const v of vals || []) {
      if (!v) continue;
      try {
        const o = JSON.parse(v);
        if (emailFilter && String(o.email || "") !== emailFilter) continue;
        orders.push(o);
      } catch (e) {
        /* skip malformed */
      }
    }
  }

  // Attach first-login and reminder markers so the page can show who has opened
  // their access link and who was auto-nudged.
  for (let i = 0; i < orders.length; i += 100) {
    const chunk = orders.slice(i, i + 100);
    let loginVals = [];
    let remindVals = [];
    try {
      loginVals = (await redis(["MGET", ...chunk.map((o) => `login:${o.oid}`)])) || [];
      remindVals = (await redis(["MGET", ...chunk.map((o) => `reminded:${o.oid}`)])) || [];
    } catch (e) {
      console.error("orders: marker mget error", e.message);
    }
    chunk.forEach((o, j) => {
      o.first_login_at = loginVals[j] ? Number(loginVals[j]) : null;
      o.reminded_at = remindVals[j] ? Number(remindVals[j]) : null;
    });
  }

  orders.sort((a, b) => (b.paid_at || 0) - (a.paid_at || 0));

  const total = orders.reduce((s, o) => s + (Number(o.amount) || 0), 0);
  res.status(200).json({
    ok: true,
    count: orders.length,
    total,
    tracking_since: LOGIN_TRACKING_SINCE,
    orders,
  });
}
