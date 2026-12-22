// Order records and idempotent save.
//
// Record shape (stored as JSON at order:{oid}):
//   oid, email, amount, currency, paid_at, granted_at, expires_at, refund_until, status
// Secondary index email:{email} -> oid (latest order for that email), for re-send.
import { redis } from "./store.js";

const SEC = 1;
const DAY = 24 * 3600 * SEC;

// First-login tracking (the login:{oid} marker in enter.js) went live at this
// instant. Orders paid BEFORE it predate the marker, so a missing marker means
// "we were not yet recording", not "never entered" — the orders page shows those as
// «не відстежувалось», and the 24h reminder skips them.
export const LOGIN_TRACKING_SINCE = 1797954583; // 2026-12-22T15:49Z
const ACCESS_MONTHS_12 = 365 * DAY; // 12-month access window
const REFUND_14_DAYS = 14 * DAY; // voluntary money-back window

const nowSec = () => Math.floor(Date.now() / 1000);
const normEmail = (e) => String(e || "").toLowerCase().trim();

export function buildOrder({ oid, email, amount, currency, paidAt }) {
  const paid = paidAt || nowSec();
  return {
    oid: String(oid),
    email: normEmail(email),
    amount: amount != null ? Number(amount) : null,
    currency: currency || "UAH",
    paid_at: paid,
    granted_at: paid,
    expires_at: paid + ACCESS_MONTHS_12,
    refund_until: paid + REFUND_14_DAYS,
    status: "paid",
  };
}

/**
 * Save the order only if it does not already exist (idempotency by oid).
 * Returns true if this call created it, false if it was already present.
 */
export async function saveOrderIfNew(order) {
  const r = await redis(["SET", `order:${order.oid}`, JSON.stringify(order), "NX"]);
  const isNew = r === "OK";
  if (isNew) {
    await redis(["SET", `email:${order.email}`, order.oid]);
  }
  return isNew;
}

export async function getOrder(oid) {
  const v = await redis(["GET", `order:${oid}`]);
  return v ? JSON.parse(v) : null;
}

export async function getOrderByEmail(email) {
  const oid = await redis(["GET", `email:${normEmail(email)}`]);
  if (!oid) return null;
  return getOrder(oid);
}

export function isActive(order, at = nowSec()) {
  return !!order && order.status === "paid" && (!order.expires_at || order.expires_at > at);
}
