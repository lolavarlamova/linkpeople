// Scheduled job: nudge buyers who paid but have not opened their access link.
//
// Why it exists: payment can finish inside the bank app and the thank-you tab gets
// lost, so a buyer may not be sure the purchase went through or where to go. ~24h
// after payment, if there is still no recorded login for the order, we send one
// reassuring email with a fresh login link.
//
// Triggered by Vercel Cron (see vercel.json). Vercel attaches
// `Authorization: Bearer ${CRON_SECRET}` when CRON_SECRET is set in env; we refuse
// every request that does not match, so the endpoint cannot be fired by outsiders.
//
// Idempotent: a `reminded:{oid}` marker is claimed (SET NX) before sending, so a
// buyer is nudged at most once even if the job overlaps or re-runs.
import { redis } from "../lib/store.js";
import { signToken } from "../lib/token.js";
import { sendAccessReminderEmail } from "../lib/email.js";
import { LOGIN_TRACKING_SINCE } from "../lib/orders.js";

const SITE_URL = () => process.env.SITE_URL || "https://www.linkpeople.agency";
const DAY = 24 * 3600;
const REMINDER_TTL = 400 * DAY; // keep the "reminded" marker past the access window
const MAX_PER_RUN = 50; // safety cap

function authorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // refuse until configured
  const auth = req.headers["authorization"] || "";
  return auth === `Bearer ${secret}`;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (!authorized(req)) {
    res.status(401).json({ ok: false, error: "auth" });
    return;
  }

  const now = Math.floor(Date.now() / 1000);

  // 1. Collect all order keys.
  let cursor = "0";
  const keys = [];
  try {
    do {
      const r = await redis(["SCAN", cursor, "MATCH", "order:*", "COUNT", 500]);
      cursor = String(r && r[0] != null ? r[0] : "0");
      for (const k of (r && r[1]) || []) keys.push(k);
    } while (cursor !== "0" && keys.length < 5000);
  } catch (e) {
    console.error("cron-reminders scan error:", e.message);
    res.status(500).json({ ok: false, error: "store" });
    return;
  }

  let scanned = 0;
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < keys.length && sent < MAX_PER_RUN; i += 100) {
    const slice = keys.slice(i, i + 100);
    let vals;
    try {
      vals = await redis(["MGET", ...slice]);
    } catch (e) {
      console.error("cron-reminders mget error:", e.message);
      continue;
    }
    for (const v of vals || []) {
      if (!v || sent >= MAX_PER_RUN) continue;
      let o;
      try {
        o = JSON.parse(v);
      } catch (e) {
        continue;
      }
      scanned++;

      if (o.status !== "paid") continue;
      if (!o.paid_at || o.paid_at < LOGIN_TRACKING_SINCE) continue; // predates login tracking — we can't tell if they already entered
      if (now - o.paid_at < DAY) continue; // younger than 24h
      if (o.expires_at && o.expires_at <= now) continue; // access already ended
      if (!o.email) continue;

      // Already opened their link, or already nudged? Skip.
      let loggedIn, reminded;
      try {
        loggedIn = await redis(["GET", `login:${o.oid}`]);
        reminded = await redis(["GET", `reminded:${o.oid}`]);
      } catch (e) {
        continue;
      }
      if (loggedIn || reminded) {
        skipped++;
        continue;
      }

      // Claim the reminder slot first so overlapping runs cannot double-send.
      let claim;
      try {
        claim = await redis(["SET", `reminded:${o.oid}`, String(now), "EX", REMINDER_TTL, "NX"]);
      } catch (e) {
        continue;
      }
      if (claim !== "OK") {
        skipped++;
        continue;
      }

      // Mint a fresh, reusable login link (no one-time flag) and email it.
      try {
        const accessExp = o.expires_at || now + 365 * DAY;
        const token = signToken(
          { email: o.email, oid: o.oid, typ: "login", access_exp: accessExp },
          { expiresInSec: Math.max(60, accessExp - now) }
        );
        const enterUrl = `${SITE_URL()}/api/enter?t=${encodeURIComponent(token)}`;
        await sendAccessReminderEmail(o.email, enterUrl);
        sent++;
      } catch (e) {
        console.error("cron-reminders send error:", o.oid, e.message);
        failed++;
        // Roll back the claim so a later run can retry this order.
        try {
          await redis(["DEL", `reminded:${o.oid}`]);
        } catch (e2) {
          /* leave the marker; at worst this order is skipped next time */
        }
      }
    }
  }

  res.status(200).json({ ok: true, scanned, sent, skipped, failed });
}
