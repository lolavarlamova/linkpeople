// plata by mono (monobank acquiring) provider — PRIMARY provider.
//
// Webhook security (per mono docs):
//   - mono signs the EXACT raw request body with ECDSA/SHA-256 and sends the
//     base64(DER) signature in the `x-sign` header;
//   - we verify it against mono's public key from GET /api/merchant/pubkey
//     (base64 of an x.509 PEM, requires X-Token, cacheable);
//   - only status === "success" is a finally-paid state that grants access.
//
// The webhook body carries NO buyer email, so the email is looked up from the
// pending record that api/checkout.js stored at invoice creation (keyed by our
// `reference`/order id, with an invoiceId fallback).
//
// Until MONO_TOKEN is set, verify() refuses everything (no access on an
// unconfigured webhook).
import crypto from "crypto";
import { redis } from "../store.js";

const MONO_API = "https://api.monobank.ua";
let pubkeyPem = null; // in-memory cache for a warm serverless instance

async function getPubkey(forceRefresh) {
  if (!forceRefresh && pubkeyPem) return pubkeyPem;
  if (!forceRefresh) {
    try {
      const cached = await redis(["GET", "mono:pubkey"]);
      if (cached) {
        pubkeyPem = cached;
        return cached;
      }
    } catch (e) {
      /* fall through to fetch */
    }
  }
  const token = process.env.MONO_TOKEN;
  const r = await fetch(`${MONO_API}/api/merchant/pubkey`, { headers: { "X-Token": token } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j || !j.key) throw new Error("mono pubkey fetch failed: " + r.status);
  const pem = Buffer.from(j.key, "base64").toString("utf8"); // base64 -> PEM text
  pubkeyPem = pem;
  try {
    await redis(["SET", "mono:pubkey", pem, "EX", 30 * 24 * 3600]);
  } catch (e) {
    /* cache is best-effort */
  }
  return pem;
}

function checkSig(pem, rawBody, xSignB64) {
  const sig = Buffer.from(String(xSignB64), "base64"); // DER-encoded ECDSA signature
  const v = crypto.createVerify("SHA256");
  v.update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody)));
  v.end();
  return v.verify(pem, sig);
}

export async function verify(req, rawBody) {
  if (!process.env.MONO_TOKEN) {
    throw new Error("mono provider not configured: set MONO_TOKEN");
  }
  const xSign = (req.headers && (req.headers["x-sign"] || req.headers["X-Sign"])) || "";
  if (!xSign) throw new Error("mono: missing x-sign header");

  // Verify over the EXACT raw body. Refetch the key once on failure (it may rotate).
  let ok = false;
  try {
    ok = checkSig(await getPubkey(false), rawBody, xSign);
  } catch (e) {
    ok = false;
  }
  if (!ok) {
    try {
      ok = checkSig(await getPubkey(true), rawBody, xSign);
    } catch (e) {
      ok = false;
    }
  }
  if (!ok) throw new Error("mono: bad signature");

  // Signature valid — parse the event.
  let body;
  try {
    body = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody));
  } catch (e) {
    throw new Error("mono: bad json");
  }

  // Only a finally-successful payment grants access. Any other valid-signature
  // status (created/processing/hold/failure/reversed/expired) is acknowledged
  // with 200 so mono stops retrying, but grants nothing.
  if (!body || body.status !== "success") {
    return { ok: false, ack: { status: 200, body: "OK" } };
  }

  // Resolve our order id: the mono `reference` we set at checkout (fallback: invoiceId map).
  let oid = String(body.reference || "").trim();
  if (!oid && body.invoiceId) {
    try {
      oid = (await redis(["GET", `inv:${body.invoiceId}`])) || "";
    } catch (e) {
      /* leave empty */
    }
  }
  if (!oid) throw new Error("mono: cannot resolve order id");

  // The buyer email was stashed by api/checkout.js (webhook carries none).
  let email = "";
  try {
    const raw = await redis(["GET", `pending:${oid}`]);
    if (raw) email = (JSON.parse(raw).email || "").trim();
  } catch (e) {
    /* leave empty */
  }
  if (!email) throw new Error("mono: no buyer email for order " + oid);

  const minor = Number(body.finalAmount || body.amount || 0);
  const order = {
    oid,
    email,
    amount: minor ? minor / 100 : null, // kopiykas -> UAH
    currency: Number(body.ccy) === 980 ? "UAH" : String(body.ccy || "UAH"),
    paidAt: Math.floor(Date.now() / 1000),
  };
  return { ok: true, order, ack: { status: 200, body: "OK" } };
}
