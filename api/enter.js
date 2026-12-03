// Magic-link entry point. Verifies the emailed login token and, if valid, sets a
// long-lived httpOnly access cookie, then redirects into the course.
//
// The purchase email's login link stays valid for the whole access window
// (12 months) and is reusable; a re-requested link from /access is shorter-lived.
// Either way the browser cookie it mints lasts until the order's access window ends
// (12 months) — that same exp is what auto-expires access with no extra mechanism.
import { verifyToken, signToken } from "../lib/token.js";

const COURSE = "/lab/job-search-os/course";
const ACCESS = "/lab/job-search-os/access";

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader("Location", location);
  res.end();
}

export default function handler(req, res) {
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

  // Mint a session cookie token (distinct from the emailed login token).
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
