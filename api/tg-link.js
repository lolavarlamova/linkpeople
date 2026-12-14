// Hands out the Telegram channel invite link, but ONLY to a signed-in buyer
// (valid lp_access session cookie — the same gate as the course itself).
//
// The invite link is a secret: anyone who sees it can join the channel. So it is
// NEVER placed in any static or public file (not in page markup, not in a committed
// JS asset). It lives only in the TELEGRAM_CHANNEL_URL env var and is returned here,
// behind the cookie gate, to a confirmed buyer.
import { verifyToken } from "../lib/token.js";

function getCookie(req, name) {
  const header = (req.headers && req.headers.cookie) || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  const session = verifyToken(getCookie(req, "lp_access"));
  if (!session || session.typ !== "session") {
    res.status(401).json({ ok: false });
    return;
  }

  res.status(200).json({ ok: true, url: process.env.TELEGRAM_CHANNEL_URL || "" });
}
