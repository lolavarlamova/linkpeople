// Browser-mirrored events → Conversions API.
//
// The browser pixel fires PageView / ViewContent / InitiateCheckout with an
// {eventID}; the same call also POSTs here so we re-send the event server-side with
// the SAME event_id. Meta de-duplicates the pair, which lifts Conversions-API
// coverage toward ~100% of consented traffic (fixes the "ViewContent covered by
// CAPI" warning) without double-counting.
//
// Trust boundary: this endpoint is called by the browser, so it is NEVER allowed to
// report a Purchase (money). Purchase is sent only from api/payment-webhook.js after
// mono confirms payment. The allowlist below enforces that.
//
// Consent: the browser calls this only after the user granted ads consent (same gate
// as the pixel). These events carry no identity (no email) — only the ad-attribution
// signals (fbp/fbc/ip/ua) that Meta also receives via the pixel.
import { sendCapiEvent, attrFromRequest } from "../lib/meta-capi.js";

const ALLOW = { PageView: 1, ViewContent: 1, InitiateCheckout: 1 };

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch (e) {
    return {};
  }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.status(405).end();
    return;
  }

  const body = await readJson(req);
  const name = String(body.en || "");
  if (!ALLOW[name]) {
    // Unknown event or an attempt to send Purchase from the browser — ignore quietly.
    res.status(204).end();
    return;
  }

  const eventId = String(body.id || "").slice(0, 100);
  const attr = attrFromRequest(req, { fbclid: body.fbclid });

  // Best-effort: the response does not depend on Meta's result.
  try {
    await sendCapiEvent({
      name,
      eventId,
      time: Math.floor(Date.now() / 1000),
      sourceUrl: typeof body.url === "string" ? body.url.slice(0, 500) : undefined,
      ip: attr.ip,
      ua: attr.ua,
      fbp: attr.fbp,
      fbc: attr.fbc,
    });
  } catch (e) {
    console.error("track error:", e.message);
  }

  res.status(204).end();
}
