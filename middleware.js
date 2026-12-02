// Edge middleware: gate the course pages and downloadable files behind a valid
// access cookie. No valid cookie -> redirect to the "send me the link" page.
//
// Runs on Vercel's Edge runtime. Verification is done with Web Crypto in
// lib/edge-verify.js (same HS256 token format as the Node api/ functions).
import { next } from "@vercel/edge";
import { verifyEdge } from "./lib/edge-verify.js";

export const config = {
  matcher: [
    "/lab/job-search-os/course",
    "/lab/job-search-os/course/:path*",
    "/lab/job-search-os/files/:path*",
  ],
};

function getCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

export default async function middleware(request) {
  const secret = process.env.APP_SECRET;
  const token = getCookie(request, "lp_access");
  const payload = secret ? await verifyEdge(token, secret) : null;

  if (payload && payload.typ === "session") {
    return next();
  }

  const url = new URL(request.url);
  url.pathname = "/lab/job-search-os/access";
  url.search = "?e=needed";
  return Response.redirect(url, 307);
}
