// Owner-only: mint a buyer's personal login link for a paid order, to copy by hand
// or re-send to a different address. For cases where the purchase email bounced
// (e.g. i.ua / ukr.net spam filters) and the buyer needs their link another way.
//
// Security (mirrors api/orders.js):
//   - Gated by ORDERS_PASSWORD — never APP_SECRET or any payment secret. The page
//     POSTs the typed password here; the raw login link never exists on the page
//     until the owner is authenticated.
//   - Constant-time password compare. noindex / no-store.
//   - Only returns a link for a paid, still-active order.
//   - The link is the same reusable 12-month login link as the purchase email
//     (api/payment-webhook.js / api/resend-access.js). Reusable, never consumed.
import crypto from "crypto";
import { getOrder, isActive } from "../lib/orders.js";
import { signToken } from "../lib/token.js";
import { sendLoginLinkEmail } from "../lib/email.js";

const SITE_URL = () => process.env.SITE_URL || "https://www.linkpeople.agency";
const MIN_LINK_TTL = 60;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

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

  const oid = String(body.oid || "").trim();
  if (!oid) {
    res.status(400).json({ ok: false, error: "oid" });
    return;
  }

  let order;
  try {
    order = await getOrder(oid);
  } catch (e) {
    console.error("admin-link store error:", e.message);
    res.status(500).json({ ok: false, error: "store" });
    return;
  }
  if (!order) {
    res.status(404).json({ ok: false, error: "not_found" });
    return;
  }
  if (!isActive(order)) {
    res.status(409).json({ ok: false, error: "inactive" });
    return;
  }

  let url;
  try {
    const now = Math.floor(Date.now() / 1000);
    const token = signToken(
      { email: order.email, oid: order.oid, typ: "login", access_exp: order.expires_at },
      { expiresInSec: Math.max(MIN_LINK_TTL, order.expires_at - now) }
    );
    url = `${SITE_URL()}/api/enter?t=${encodeURIComponent(token)}`;
  } catch (e) {
    console.error("admin-link sign error:", e.message);
    res.status(500).json({ ok: false, error: "sign" });
    return;
  }

  // Optional: also e-mail the link to a different (deliverable) address.
  const to = String(body.to || "").toLowerCase().trim();
  let sent = false;
  if (to) {
    if (!EMAIL_RE.test(to)) {
      res.status(400).json({ ok: false, error: "bad_email" });
      return;
    }
    try {
      await sendLoginLinkEmail(to, url);
      sent = true;
    } catch (e) {
      console.error("admin-link send error:", e.message);
      res.status(200).json({ ok: true, url, email: order.email, sent: false, send_error: true });
      return;
    }
  }

  res.status(200).json({ ok: true, url, email: order.email, sent });
}
