// plata by mono (monobank acquiring) provider — STUB. Primary provider.
// Real signature verification goes here once the cabinet is configured.
//
// Needed before this can be implemented (owner provides from the mono cabinet):
//   - env MONO_TOKEN                  (X-Token for the acquiring account)
//   - confirm the webhook signing scheme for this account: mono signs the raw
//     body and sends the signature in the X-Sign header; it is verified against
//     mono's ECDSA public key fetched from their pubkey endpoint. Confirm the
//     exact endpoint + the invoice-status payload fields against live docs.
//
// Verification outline to confirm with live cabinet (do NOT assume blindly):
//   - fetch & cache mono's public key
//   - verify ECDSA(X-Sign) over the exact raw request body
//   - treat only status === "success" (final paid state) as a successful payment
//
// Until implemented, verify() refuses everything so no access is ever granted
// on an unverified event.

export async function verify(/* req, rawBody */) {
  if (!process.env.MONO_TOKEN) {
    throw new Error("mono provider not configured: set MONO_TOKEN and implement signature check");
  }
  // TODO(cabinet): implement X-Sign (ECDSA) verification against mono pubkey.
  throw new Error("mono provider: signature verification not implemented yet");
}
