// Provider registry. The payment webhook calls getProvider(name).verify(req, rawBody).
//
// verify() contract — every provider module exports:
//   async function verify(req, rawBody) -> {
//     ok: boolean,                         // signature valid AND payment is a success
//     order?: { oid, email, amount, currency, paidAt? },  // when ok
//     ack?: { status, headers?, body? }    // provider-specific acknowledgement to return
//   }
// It must NOT trust the request body without verifying the provider's signature.
//
// Active provider is chosen by PAYMENT_PROVIDER env var ("mono" | "wayforpay" | "test").
// Default is the PRIMARY REAL provider ("mono"), never "test": the test provider
// accepts signed fake events and must be opted into explicitly (PAYMENT_PROVIDER=test,
// set only on the preview env). So a production deploy with the var unset runs the
// mono stub, which refuses every event until the cabinet is configured — no access is
// ever granted on an unconfigured production webhook.
import * as test from "./test.js";
import * as wayforpay from "./wayforpay.js";
import * as mono from "./mono.js";

const REGISTRY = { test, wayforpay, mono };

export function activeProviderName() {
  // Unset => "mono" (refuses until configured), NOT "test". Keeps production
  // safe-by-default: test acceptance requires PAYMENT_PROVIDER=test explicitly.
  return process.env.PAYMENT_PROVIDER || "mono";
}

export function getProvider(name) {
  const p = REGISTRY[name];
  if (!p || typeof p.verify !== "function") throw new Error("unknown payment provider: " + name);
  return p;
}
