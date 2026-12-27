// Checkout — creates a "plata by mono" (monobank acquiring) invoice server-side,
// then hands the browser the mono payment pageUrl to redirect to.
//
// Why server-side: the merchant token (MONO_TOKEN) must never reach the page —
// anyone could read it via "view source". The token stays in Vercel env and is
// used only here.
//
// Buyer email: mono's webhook does NOT carry the buyer's email, and we email a
// magic login link after payment. So we collect the email here, BEFORE payment,
// and stash it keyed by our order id (and invoiceId) for the webhook to pick up.
//
// Order id = a random, unguessable hex string. It is both the mono `reference`
// and the id in the thank-you URL (?order=...), and it is the "secret" the QR on
// the thank-you page relies on — hence random, never sequential.
//
// Safety: this endpoint creates NOTHING unless SALE_OPEN=1 is set in env. Until the
// owner opens the sale (after a sandbox/real test), every call is refused.
import crypto from "crypto";
import { redis } from "../lib/store.js";
import { attrFromRequest } from "../lib/meta-capi.js";

const SITE_URL = () => process.env.SITE_URL || "https://www.linkpeople.agency";
const MONO_API = "https://api.monobank.ua";
const AMOUNT_KOP = Number(process.env.COURSE_PRICE_KOP || 57500); // 575.00 UAH, in kopiykas
const CCY = 980; // UAH
const VALIDITY = 3 * 60 * 60; // invoice valid 3h — enough to pay
const PENDING_TTL = 24 * 60 * 60; // keep the email mapping a day (webhook arrives in minutes)
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function readRaw(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  try {
    return JSON.parse((await readRaw(req)) || "{}");
  } catch (e) {
    return {};
  }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "method" });
    return;
  }

  // Hard sale gate — nothing is charged until the owner explicitly opens the sale.
  if (process.env.SALE_OPEN !== "1") {
    res.status(403).json({ ok: false, error: "sale_closed" });
    return;
  }

  const token = process.env.MONO_TOKEN;
  if (!token) {
    res.status(500).json({ ok: false, error: "not_configured" });
    return;
  }

  const bodyIn = await readBody(req);
  const email = String(bodyIn.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    res.status(400).json({ ok: false, error: "email" });
    return;
  }

  // Capture the buyer's ad-attribution + ads-consent NOW, from THIS (buyer's) request.
  // The mono webhook comes from mono's servers and carries none of this, so we stash it
  // in pending:{oid} for the webhook to use when it sends the server-side Purchase.
  const attr = attrFromRequest(req, { fbclid: bodyIn.fbclid });
  const adsConsent = String(bodyIn.consent || ""); // 'granted' | 'denied' | ''

  const oid = crypto.randomBytes(16).toString("hex"); // random, unguessable order id
  const redirectUrl = `${SITE_URL()}/lab/job-search-os/dyakuiemo?order=${oid}`;
  const webHookUrl = `${SITE_URL()}/api/payment-webhook`;

  let data;
  try {
    const r = await fetch(`${MONO_API}/api/merchant/invoice/create`, {
      method: "POST",
      headers: { "X-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: AMOUNT_KOP,
        ccy: CCY,
        merchantPaymInfo: { reference: oid, destination: "Курс «Знайди роботу з ШІ»" },
        redirectUrl,
        webHookUrl,
        validity: VALIDITY,
        paymentType: "debit",
      }),
    });
    data = await r.json().catch(() => ({}));
    if (!r.ok || !data || !data.invoiceId || !data.pageUrl) {
      console.error("checkout: mono create failed", r.status, JSON.stringify(data).slice(0, 300));
      res.status(502).json({ ok: false, error: "provider" });
      return;
    }
  } catch (e) {
    console.error("checkout: mono create error", e.message);
    res.status(502).json({ ok: false, error: "provider" });
    return;
  }

  // Stash the email so the (email-less) webhook can deliver the login link.
  // Keyed by BOTH reference (oid) and invoiceId for robustness.
  try {
    await redis([
      "SET",
      `pending:${oid}`,
      JSON.stringify({
        email,
        invoiceId: data.invoiceId,
        consent: adsConsent,
        fbp: attr.fbp,
        fbc: attr.fbc,
        ip: attr.ip,
        ua: attr.ua,
      }),
      "EX",
      PENDING_TTL,
    ]);
    await redis(["SET", `inv:${data.invoiceId}`, oid, "EX", PENDING_TTL]);
  } catch (e) {
    console.error("checkout: store pending error", e.message);
    // Without this the webhook cannot email the buyer — fail safe, do not charge blind.
    res.status(500).json({ ok: false, error: "store" });
    return;
  }

  res.status(200).json({ ok: true, url: data.pageUrl });
}
