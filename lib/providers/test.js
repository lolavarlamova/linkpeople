// TEST payment provider — for the fake-event end-to-end test only.
// It is NOT a real acquirer. It verifies an HMAC-SHA256 signature over the raw
// body using APP_SECRET, so a test harness can post a believable "paid" event
// without any real provider keys.
//
// Request: POST JSON { oid, email, amount, currency } with header
//   x-test-signature: hex(HMAC_SHA256(rawBody, APP_SECRET))
//
// Enable by setting PAYMENT_PROVIDER=test. Never use in production with the
// buy button live — a real provider module must be active before launch.
import crypto from "node:crypto";

export async function verify(req, rawBody) {
  const secret = process.env.APP_SECRET;
  if (!secret) return { ok: false };
  const sig = req.headers["x-test-signature"] || req.headers["X-Test-Signature"];
  if (!sig) return { ok: false };
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(String(sig));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false };

  let data;
  try {
    data = JSON.parse(rawBody);
  } catch {
    return { ok: false };
  }
  if (!data.oid || !data.email) return { ok: false };

  return {
    ok: true,
    order: {
      oid: data.oid,
      email: data.email,
      amount: data.amount,
      currency: data.currency || "UAH",
    },
    ack: { status: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ok: true }) },
  };
}
