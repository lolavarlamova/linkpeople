// TEMPORARY self-test endpoint. Exercises the core access logic on the real
// runtime (tokens, order record, idempotency, cookie verification in both the
// Node and Edge algorithms). Disabled unless SELFTEST_ENABLED=1.
//
// REMOVE (or leave SELFTEST_ENABLED unset) before the buy button goes live.
import { buildOrder, saveOrderIfNew, getOrderByEmail, isActive } from "../lib/orders.js";
import { signToken, verifyToken } from "../lib/token.js";
import { verifyEdge } from "../lib/edge-verify.js";

export default async function handler(req, res) {
  if (process.env.SELFTEST_ENABLED !== "1") {
    res.status(404).json({ ok: false });
    return;
  }
  const steps = [];
  const check = (name, cond) => {
    steps.push({ name, pass: !!cond });
    return !!cond;
  };

  try {
    if (!process.env.APP_SECRET) throw new Error("APP_SECRET missing");
    const secret = process.env.APP_SECRET;
    const oid = "selftest-" + Date.now();
    const email = "Selftest+" + Date.now() + "@Example.com";

    // 1. Order record + idempotency.
    const order = buildOrder({ oid, email, amount: 575, currency: "UAH" });
    check("email normalised", order.email === email.toLowerCase().trim());
    check("expires_at ~12mo", order.expires_at - order.paid_at === 365 * 24 * 3600);
    check("refund_until ~14d", order.refund_until - order.paid_at === 14 * 24 * 3600);
    const new1 = await saveOrderIfNew(order);
    const new2 = await saveOrderIfNew(order);
    check("first save is new", new1 === true);
    check("second save is duplicate", new2 === false);

    // 2. Lookup by email + active.
    const found = await getOrderByEmail(email);
    check("found by email", found && found.oid === oid);
    check("order active", isActive(found));

    // 3. Login token -> session token, both verify.
    const loginToken = signToken(
      { email: order.email, oid, typ: "login", access_exp: order.expires_at },
      { expiresInSec: 30 * 24 * 3600 }
    );
    const lp = verifyToken(loginToken);
    check("login token verifies (node)", lp && lp.typ === "login");

    const sessionToken = signToken({ email: order.email, oid, typ: "session" }, { expiresInSec: 3600 });
    const sp = verifyToken(sessionToken);
    check("session token verifies (node)", sp && sp.typ === "session");
    const spEdge = await verifyEdge(sessionToken, secret);
    check("session token verifies (edge)", spEdge && spEdge.typ === "session");

    // 4. Tampered / junk cookie rejected by both.
    const junk = sessionToken.slice(0, -3) + "AAA";
    check("tampered rejected (node)", verifyToken(junk) === null);
    check("tampered rejected (edge)", (await verifyEdge(junk, secret)) === null);
    check("empty rejected (edge)", (await verifyEdge("", secret)) === null);

    // 5. Expired token rejected.
    const expired = signToken({ typ: "session" }, { expiresInSec: -10 });
    check("expired rejected (node)", verifyToken(expired) === null);
    check("expired rejected (edge)", (await verifyEdge(expired, secret)) === null);

    const pass = steps.every((s) => s.pass);
    res.status(pass ? 200 : 500).json({ ok: pass, steps });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message, steps });
  }
}
