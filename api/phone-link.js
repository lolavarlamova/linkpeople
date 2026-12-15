// "Open on phone" — returns a fresh personal login link + QR for the person who is
// ALREADY signed in (valid lp_access session cookie). No webhook race here: the
// cookie proves a confirmed order. The cookie is HttpOnly, so it is read here on the
// server, never by page JS; same-origin fetch sends it automatically.
//
// The emitted login link is short-lived (enough time to scan), but the session cookie
// it mints on the phone lasts the full remaining access window — same as the email link.
import crypto from "node:crypto";
import { verifyToken, signToken } from "../lib/token.js";
import { qrSvg } from "../lib/qr.js";

const SITE_URL = () => process.env.SITE_URL || "https://www.linkpeople.agency";
const SCAN_TTL = 15 * 60; // the transferable login link lives 15 minutes

function getCookie(req, name) {
  const header = (req.headers && req.headers.cookie) || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  const token = getCookie(req, "lp_access");
  const session = verifyToken(token);
  if (!session || session.typ !== "session") {
    res.status(401).json({ ok: false, error: "not_signed_in" });
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  // The session cookie's own exp equals the end of the 12-month access window
  // (set that way in api/enter.js), so the minted cookie lasts the full remainder.
  const accessExp = Number(session.exp) || now + 365 * 24 * 3600;
  const windowLeft = Math.max(0, accessExp - now);
  if (windowLeft <= 0) {
    res.status(401).json({ ok: false, error: "ended" });
    return;
  }

  try {
    // One-time (ou) + unique id (jti): scanning the code on one phone consumes it, so
    // the same code shown on screen cannot also be used from another device.
    const loginToken = signToken(
      { email: session.email, oid: session.oid, typ: "login", access_exp: accessExp, ou: 1, jti: crypto.randomBytes(16).toString("hex") },
      { expiresInSec: Math.min(SCAN_TTL, windowLeft) }
    );
    const url = `${SITE_URL()}/api/enter?t=${encodeURIComponent(loginToken)}`;
    const svg = await qrSvg(url);
    res.status(200).json({ ok: true, url, svg, tg: process.env.TELEGRAM_CHANNEL_URL || "" });
  } catch (e) {
    console.error("phone-link error:", e.message);
    res.status(500).json({ ok: false, error: "server" });
  }
}
