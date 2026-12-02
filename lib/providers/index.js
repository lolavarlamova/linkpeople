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
// Default is "test" so the flow is exercisable before a real cabinet exists.
import * as test from "./test.js";
import * as wayforpay from "./wayforpay.js";
import * as mono from "./mono.js";

const REGISTRY = { test, wayforpay, mono };

export function activeProviderName() {
  return process.env.PAYMENT_PROVIDER || "test";
}

export function getProvider(name) {
  const p = REGISTRY[name];
  if (!p || typeof p.verify !== "function") throw new Error("unknown payment provider: " + name);
  return p;
}
