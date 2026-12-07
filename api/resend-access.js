// Re-send the login link by purchase email. Anti-enumeration: always returns the
// same generic response, whether or not the email has an order. Rate-limited.
import { getOrderByEmail, isActive } from "../lib/orders.js";
import { redis } from "../lib/store.js";
import { signToken } from "../lib/token.js";
import { sendLoginLinkEmail } from "../lib/email.js";

export const config = { api: { bodyParser: true } };

const SITE_URL = () => process.env.SITE_URL || "https://www.linkpeople.agency";
const LOGIN_LINK_TTL = 30 * 24 * 3600;
const RATE_MAX = 5; // per email per hour
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "method" });
    return;
  }
  const generic = () =>
    res.status(200).json({
      ok: true,
      message: "Якщо покупку оформлено на цю електронну адресу, ви отримаєте лист із посиланням для входу.",
    });

  const email = String((req.body && req.body.email) || "").toLowerCase().trim();
  if (!email || !EMAIL_RE.test(email)) return generic();

  // Rate limit per email (best-effort; never reveals anything).
  try {
    const n = await redis(["INCR", `rl:resend:${email}`]);
    if (n === 1) await redis(["EXPIRE", `rl:resend:${email}`, 3600]);
    if (n > RATE_MAX) return generic();
  } catch (e) {
    console.error("resend-access rate-limit error:", e.message);
  }

  try {
    const order = await getOrderByEmail(email);
    if (isActive(order)) {
      const now = Math.floor(Date.now() / 1000);
      const token = signToken(
        { email: order.email, oid: order.oid, typ: "login", access_exp: order.expires_at },
        { expiresInSec: Math.min(LOGIN_LINK_TTL, order.expires_at - now) }
      );
      const enterUrl = `${SITE_URL()}/api/enter?t=${encodeURIComponent(token)}`;
      await sendLoginLinkEmail(order.email, enterUrl);
    }
  } catch (e) {
    console.error("resend-access error:", e.message);
  }

  return generic();
}
