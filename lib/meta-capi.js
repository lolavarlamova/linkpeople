// Meta Conversions API (server-side events) — single sender used by both
// api/payment-webhook.js (Purchase, from the confirmed mono webhook) and
// api/track.js (ViewContent / InitiateCheckout / PageView mirrored from the browser).
//
// Dedup: every event carries an `eventId` that is ALSO sent by the browser pixel
// (fbq ..., {eventID}). Meta de-duplicates a browser event and a server event that
// share event_name + event_id, so the redundant pair is counted once while raising
// Conversions-API coverage toward ~100% of consented traffic.
//
// Privacy / consent: this module never decides consent on its own — callers send an
// event only when the user granted ads consent (lp_ads_consent_v1 = 'granted').
// Email is hashed (SHA-256) before it ever leaves the server; raw email is not sent.
//
// Environment isolation (mirrors the browser gating in assets/js/consent.js):
//   - no META_CAPI_TOKEN            -> skip (not configured)
//   - not VERCEL_ENV=production AND
//     no META_TEST_EVENT_CODE       -> skip (a preview/dev deploy never writes to the
//                                      real dataset)
//   - META_TEST_EVENT_CODE set      -> events go to the Events Manager "Test events"
//                                      tab only (invisible to reporting/ads) — used to
//                                      verify before going fully live.
import crypto from "crypto";

const GRAPH = "https://graph.facebook.com/v21.0";
const DATASET_ID = () => process.env.META_DATASET_ID || "2378903276241346";
const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

function parseCookies(header) {
  const out = {};
  String(header || "")
    .split(";")
    .forEach((part) => {
      const i = part.indexOf("=");
      if (i > -1) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    });
  return out;
}

// Pull the buyer's ad-attribution signals from THEIR request (browser → our API).
// Never use this on the mono webhook request — that comes from mono's servers, not
// the buyer. For Purchase we capture these at checkout and stash them in pending:{oid}.
export function attrFromRequest(req, opts) {
  const h = (req && req.headers) || {};
  const cookies = parseCookies(h.cookie);
  let fbc = cookies._fbc || "";
  const fbclid = (opts && opts.fbclid) || "";
  // If the _fbc cookie is not set yet but we have an fbclid, build fbc per Meta's spec.
  if (!fbc && fbclid) fbc = "fb.1." + Date.now() + "." + String(fbclid);
  const ip =
    String(h["x-forwarded-for"] || "").split(",")[0].trim() ||
    (req && req.socket && req.socket.remoteAddress) ||
    "";
  return { ip, ua: h["user-agent"] || "", fbp: cookies._fbp || "", fbc };
}

/**
 * Send one event to the Conversions API. Best-effort: returns a small status object
 * and never throws for an API-level failure (callers log and move on).
 *   ev = { name, eventId, time?, sourceUrl?, email?, value?, currency?, ip?, ua?, fbp?, fbc? }
 */
export async function sendCapiEvent(ev) {
  const token = process.env.META_CAPI_TOKEN;
  if (!token) return { sent: false, reason: "no_token" };

  const testCode = process.env.META_TEST_EVENT_CODE || "";
  const isProd = process.env.VERCEL_ENV === "production";
  if (!isProd && !testCode) return { sent: false, reason: "non_prod_no_testcode" };

  const user = {};
  if (ev.email) user.em = [sha256(String(ev.email).trim().toLowerCase())];
  if (ev.ip) user.client_ip_address = ev.ip;
  if (ev.ua) user.client_user_agent = ev.ua;
  if (ev.fbc) user.fbc = ev.fbc;
  if (ev.fbp) user.fbp = ev.fbp;

  const data = {
    event_name: ev.name,
    event_time: ev.time || Math.floor(Date.now() / 1000),
    event_id: ev.eventId,
    action_source: "website",
    user_data: user,
  };
  if (ev.sourceUrl) data.event_source_url = ev.sourceUrl;
  if (ev.value != null) data.custom_data = { value: Number(ev.value), currency: ev.currency || "UAH" };

  const payload = { data: [data] };
  if (testCode) payload.test_event_code = testCode;

  try {
    const r = await fetch(`${GRAPH}/${DATASET_ID()}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error("meta-capi " + ev.name + " failed:", r.status, JSON.stringify(j).slice(0, 300));
      return { sent: false, reason: "http_" + r.status };
    }
    return { sent: true, testMode: !!testCode };
  } catch (e) {
    console.error("meta-capi " + ev.name + " error:", e.message);
    return { sent: false, reason: "exception" };
  }
}
