// Magic-link entry point. Verifies a login token and, if valid, sets a long-lived
// httpOnly access cookie, then redirects into the course.
//
// Two kinds of login link:
//   - EMAIL links (purchase email, /access re-send): reusable for the whole access
//     window — a buyer can re-open the email as often as they need.
//   - QR links (thank-you page, "open on phone"): ONE-TIME. They carry `ou:1` + a
//     unique `jti`; the first device to use the link consumes the jti here, so a second
//     scan — e.g. from a photo of the screen — is rejected. A fresh code is always one
//     tap / one email away.
// Either way the cookie it mints lasts until the order's access window ends (12 months).
import { verifyToken, signToken } from "../lib/token.js";
import { redis } from "../lib/store.js";

const COURSE = "/lab/job-search-os/course";
const ACCESS = "/lab/job-search-os/access";

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader("Location", location);
  res.end();
}

export default async function handler(req, res) {
  const token = (req.query && req.query.t) || "";
  const payload = verifyToken(token);

  // Must be a valid, unexpired login link.
  if (!payload || payload.typ !== "login") {
    redirect(res, ACCESS + "?e=expired");
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  const accessExp = Number(payload.access_exp) || now + 365 * 24 * 3600;
  const ttl = Math.max(0, accessExp - now);
  if (ttl <= 0) {
    redirect(res, ACCESS + "?e=ended");
    return;
  }

  // One-time QR links: atomically burn the jti. SET ... NX returns "OK" only on the
  // first use; any later use gets null -> already consumed. The marker only needs to
  // outlive the token itself (after payload.exp the signature check rejects it anyway).
  if (payload.ou && payload.jti) {
    const markerTtl = payload.exp ? Math.max(60, payload.exp - now) : 3600;
    try {
      const r = await redis(["SET", `used:${payload.jti}`, "1", "EX", markerTtl, "NX"]);
      if (r !== "OK") {
        redirect(res, ACCESS + "?e=used");
        return;
      }
    } catch (e) {
      // Fail OPEN: if the store is briefly unreachable, let a paying customer in rather
      // than lock them out. One-time protection is best-effort, not a paywall.
      console.error("enter consume error:", e.message);
    }
  }

  // Record the FIRST successful entry for this order, so the owner's orders page
  // can show who has actually opened their link and the 24h reminder knows whom to
  // skip. NX = write once (keep the earliest time); best-effort, never blocks login.
  if (payload.oid) {
    try {
      await redis(["SET", `login:${payload.oid}`, String(now), "EX", ttl, "NX"]);
    } catch (e) {
      console.error("enter login-marker error:", e.message);
    }
  }

  // Mint a session cookie token (distinct from the login token).
  const sessionToken = signToken(
    { email: payload.email, oid: payload.oid, typ: "session" },
    { expiresInSec: ttl }
  );

  res.setHeader(
    "Set-Cookie",
    `lp_access=${sessionToken}; Path=/; Max-Age=${ttl}; HttpOnly; Secure; SameSite=Lax`
  );
  redirect(res, COURSE);
}
