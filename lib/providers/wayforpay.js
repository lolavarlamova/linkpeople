// WayForPay provider — STUB. Real signature verification goes here once the
// cabinet (merchant account) is configured and the secret key is issued.
//
// Needed before this can be implemented (owner provides from the WayForPay cabinet):
//   - env WAYFORPAY_MERCHANT_ACCOUNT
//   - env WAYFORPAY_SECRET_KEY        (merchant secret, for HMAC-MD5 signature)
//   - the exact serviceUrl callback payload fields and the field order used for
//     merchantSignature (to confirm against their current docs for this account)
//
// Verification outline to confirm with live cabinet (do NOT assume blindly):
//   merchantSignature = HMAC_MD5 over a ';'-joined subset of callback fields,
//   keyed by the merchant secret. On success the callback expects a signed
//   acknowledgement { orderReference, status: "accept", time, signature }.
//
// Until implemented, verify() refuses everything so no access is ever granted
// on an unverified event.

export async function verify(/* req, rawBody */) {
  if (!process.env.WAYFORPAY_SECRET_KEY) {
    throw new Error("wayforpay provider not configured: set WAYFORPAY_SECRET_KEY and implement signature check");
  }
  // TODO(cabinet): implement HMAC-MD5 merchantSignature verification + signed ack.
  throw new Error("wayforpay provider: signature verification not implemented yet");
}
