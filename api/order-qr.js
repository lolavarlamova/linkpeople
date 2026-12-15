// Thank-you-page QR. Returns a login link + QR for a CONFIRMED PAID order, but only
// for a short window right after payment. Security model (per spec):
//   - the order id is the secret: it must be random and unguessable (set at checkout);
//     this endpoint never lists or enumerates, it only answers an exact id;
//   - a link is issued only for a paid, still-active order;
//   - only within SHOW_WINDOW after payment; afterwards the page says "sent to email".
//
// Webhook race: the buyer can land here before the payment webhook has recorded the
// order. Then the order is simply not found yet -> status "pending" (the page polls a
// few times). This is never an error.
import crypto from "node:crypto";
import { getOrder, isActive } from "../lib/orders.js";
import { redis } from "../lib/store.js";
import { signToken } from "../lib/token.js";
import { qrSvg } from "../lib/qr.js";

const SITE_URL = () => process.env.SITE_URL || "https://www.linkpeople.agency";
// The Telegram invite is a secret (anyone with it can join), so it is handed out
// ONLY alongside a confirmed, paid, active order — never in any static/public file.
const TG_URL = () => process.env.TELEGRAM_CHANNEL_URL || "";
const SHOW_WINDOW = 30 * 60; // issue the QR only for 30 min after payment
// The QR link itself is short-lived: it is a "scan it now on your phone" code, not a
// year-long key. If a bystander photographs the thank-you screen, the code is dead in
// minutes. The minted session cookie still lasts the full 12-month access window
// (api/enter.js uses access_exp, below, for the cookie TTL — unchanged), and later
// re-access is always available via the emailed login link / the /access page.
const SCAN_TTL = 15 * 60; // the QR login link lives 15 minutes
const OID_RE = /^[A-Za-z0-9._-]{6,128}$/;
const RATE_MAX = 60; // per IP per 10 min — generous; the oid is the real guard

function clientIp(req) {
  const xf = (req.headers && req.headers["x-forwarded-for"]) || "";
  return String(xf).split(",")[0].trim() || "unknown";
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  const oid = String((req.query && req.query.order) || "").trim();
  // Malformed / missing id: treat as "pending" so the page shows its neutral wait
  // state rather than leaking whether an id shape is valid.
  if (!OID_RE.test(oid)) {
    res.status(200).json({ status: "pending" });
    return;
  }

  // Light per-IP rate limit (best effort; never reveals anything).
  try {
    const ip = clientIp(req);
    const n = await redis(["INCR", `rl:orderqr:${ip}`]);
    if (n === 1) await redis(["EXPIRE", `rl:orderqr:${ip}`, 600]);
    if (n > RATE_MAX) {
      res.status(200).json({ status: "pending" });
      return;
    }
  } catch (e) {
    console.error("order-qr rate-limit error:", e.message);
  }

  let order;
  try {
    order = await getOrder(oid);
  } catch (e) {
    console.error("order-qr store error:", e.message);
    res.status(200).json({ status: "pending" });
    return;
  }

  // Not recorded yet (webhook may not have arrived) — tell the page to keep waiting.
  if (!order) {
    res.status(200).json({ status: "pending" });
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  const withinWindow = order.paid_at && now - order.paid_at <= SHOW_WINDOW;

  // Paid, active and still within the show window → issue the QR.
  if (isActive(order, now) && withinWindow) {
    try {
      // One-time (ou) + unique id (jti): the first device to scan consumes the code in
      // api/enter.js; a later scan from a photo of the screen is rejected.
      const loginToken = signToken(
        { email: order.email, oid: order.oid, typ: "login", access_exp: order.expires_at, ou: 1, jti: crypto.randomBytes(16).toString("hex") },
        { expiresInSec: Math.max(60, Math.min(SCAN_TTL, order.expires_at - now)) }
      );
      const url = `${SITE_URL()}/api/enter?t=${encodeURIComponent(loginToken)}`;
      const svg = await qrSvg(url);
      res.status(200).json({ status: "ready", url, svg, tg: TG_URL() });
      return;
    } catch (e) {
      console.error("order-qr sign/render error:", e.message);
      res.status(200).json({ status: "mailed", tg: TG_URL() });
      return;
    }
  }

  // Order exists but the QR window has passed (or it is no longer active):
  // the login link lives in the email instead. Still a confirmed paid order,
  // so the Telegram invite may be offered.
  res.status(200).json({ status: "mailed", tg: isActive(order, now) ? TG_URL() : "" });
}
