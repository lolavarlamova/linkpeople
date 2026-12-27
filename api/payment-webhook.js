// Payment webhook. Provider-independent: it reads the raw body, hands it to the
// active provider's verify() for signature checking, and only then records the
// order, issues a login link, and emails the buyer. Idempotent by order id.
//
// Env: PAYMENT_PROVIDER, APP_SECRET, UPSTASH_*, RESEND_API_KEY, SITE_URL.
import { getProvider, activeProviderName } from "../lib/providers/index.js";
import { buildOrder, saveOrderIfNew } from "../lib/orders.js";
import { signToken } from "../lib/token.js";
import { sendPurchaseEmail } from "../lib/email.js";
import { sendCapiEvent } from "../lib/meta-capi.js";
import { redis } from "../lib/store.js";

export const config = { api: { bodyParser: false } };

const SITE_URL = () => process.env.SITE_URL || "https://www.linkpeople.agency";
// The purchase email tells the buyer they can keep the letter and reuse its link,
// so the link stays valid for the whole access window (12 months), not 30 days.
// It is reusable (never consumed) and can always be re-requested via /access.
const MIN_LINK_TTL = 60;

async function readRaw(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "method" });
    return;
  }

  const rawBody = await readRaw(req);

  // 1. Verify signature via the active provider.
  let result;
  try {
    const provider = getProvider(activeProviderName());
    result = await provider.verify(req, rawBody);
  } catch (e) {
    console.error("payment-webhook verify error:", e.message);
    res.status(400).json({ ok: false, error: "verify" });
    return;
  }
  if (!result || !result.ok || !result.order) {
    // A valid-signature event that simply grants nothing (e.g. a non-success
    // status) comes back with an ack and no order — acknowledge it (200) so the
    // provider stops retrying. Only a missing/failed signature falls through to 400.
    if (result && result.ack) {
      res.status(result.ack.status || 200);
      if (result.ack.headers) for (const [k, v] of Object.entries(result.ack.headers)) res.setHeader(k, v);
      res.end(result.ack.body != null ? result.ack.body : "OK");
      return;
    }
    res.status(400).json({ ok: false, error: "signature" });
    return;
  }

  // 2. Record the order (idempotent by oid).
  const order = buildOrder(result.order);
  let isNew;
  try {
    isNew = await saveOrderIfNew(order);
  } catch (e) {
    console.error("payment-webhook store error:", e.message);
    res.status(500).json({ ok: false, error: "store" });
    return;
  }

  // 3. First time only: issue a login link and email the buyer.
  if (isNew) {
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const token = signToken(
        { email: order.email, oid: order.oid, typ: "login", access_exp: order.expires_at },
        { expiresInSec: Math.max(MIN_LINK_TTL, order.expires_at - nowSec) }
      );
      const enterUrl = `${SITE_URL()}/api/enter?t=${encodeURIComponent(token)}`;
      await sendPurchaseEmail(order, enterUrl);
    } catch (e) {
      // The order is already saved; buyer can self-serve the link via /access.
      console.error("payment-webhook email error:", e.message);
    }

    // Server-side Purchase → Meta Conversions API. This is the authoritative Purchase
    // signal: it fires on confirmed payment even if the buyer never returns to the
    // thank-you page (the lost-tab / in-app-browser case the pixel misses). Runs once
    // (guarded by isNew). De-duplicated against the browser pixel via event_id = oid.
    // Only sent when the buyer granted ads consent at checkout (stored in pending).
    try {
      const praw = await redis(["GET", `pending:${order.oid}`]);
      const p = praw ? JSON.parse(praw) : {};
      if (p.consent === "granted") {
        await sendCapiEvent({
          name: "Purchase",
          eventId: order.oid,
          time: order.paid_at,
          sourceUrl: `${SITE_URL()}/lab/job-search-os/dyakuiemo?order=${order.oid}`,
          email: order.email,
          value: order.amount,
          currency: order.currency,
          ip: p.ip,
          ua: p.ua,
          fbp: p.fbp,
          fbc: p.fbc,
        });
      }
    } catch (e) {
      console.error("payment-webhook capi error:", e.message);
    }
  }

  // 4. Acknowledge in the provider's expected format.
  const ack = result.ack || { status: 200, body: "OK" };
  res.status(ack.status || 200);
  if (ack.headers) for (const [k, v] of Object.entries(ack.headers)) res.setHeader(k, v);
  res.end(ack.body != null ? ack.body : "OK");
}
