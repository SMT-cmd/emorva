import {withPortraitPositions} from "./crown-portrait-position.js";
import { maximumVotes, qualification } from "../../shared/crown-rules.ts";
// Internal functions. Keep preview data separate from real member balances.
export function quote(votes) {
  if (!Number.isSafeInteger(votes) || votes < 1 || votes > maximumVotes)
    throw new RangeError("Choose 1 to 1,000 whole votes.");
  return { votes, amount: votes * 50, currency: "NGN" };
}

export async function reserve(db, round, slug, votes, now = Date.now()) {
  const price = quote(votes);
  const reference = "crown-" + crypto.randomUUID();
  const row = await db
    .prepare(
      `INSERT INTO crown_orders
    (reference,round_id,slug,votes,amount_ngn,created_ms)
    SELECT ?,r.id,e.slug,?,?,? FROM crown_rounds r
    JOIN crown_entries e ON e.round_id=r.id
    WHERE r.id=? AND e.slug=? AND r.enabled=1 AND r.opens_ms<=? AND ?<r.closes_ms
    AND e.consent_ms<=? AND e.approved_ms<=? AND e.withdrawn_ms IS NULL
    RETURNING reference`,
    )
    .bind(reference, votes, price.amount, now, round, slug, now, now, now, now)
    .first();
  if (!row) throw new Error("Voting unavailable");
  return { ...price, reference };
}

const encoder = new TextEncoder();
export async function authentic(data, signature, secret) {
  if (!secret || !data || !/^[a-f0-9]{64}$/i.test(signature || "")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    Uint8Array.from(signature.match(/../g), (hex) => parseInt(hex, 16)),
    encoder.encode(JSON.stringify(data)),
  );
}

// lookup must be a server-side requery. Never trust a redirect or a posted receipt.
// Late or unmatched transfers are returned for reconciliation, never counted.
export async function reconcile(db, event, signature, secret, lookup, now = Date.now()) {
  const data = event?.data;
  if (
    event?.event !== "charge.success" ||
    data?.status !== "success" ||
    !(await authentic(data, signature, secret))
  )
    return "rejected";
  if (!/^crown-[a-f0-9-]{36}$/.test(data.reference)) return "rejected";
  const order = await db
    .prepare("SELECT * FROM crown_orders WHERE reference=?")
    .bind(data.reference)
    .first();
  if (!order || order.reversed_ms != null) return "review";
  if (order.paid_ms != null) return "duplicate";
  const verified = await lookup(order.reference);
  for (const result of [data, verified]) {
    if (
      result?.status !== "success" ||
      result.reference !== order.reference ||
      result.currency !== "NGN" ||
      result.amount !== order.amount_ngn
    )
      return "review";
  }
  const applied = await db
    .prepare(
      `UPDATE crown_orders SET paid_ms=?
    WHERE reference=? AND paid_ms IS NULL AND reversed_ms IS NULL AND created_ms<=?
    AND EXISTS (SELECT 1 FROM crown_rounds r JOIN crown_entries e ON r.id=e.round_id
      WHERE r.id=crown_orders.round_id AND e.slug=crown_orders.slug AND r.enabled=1
      AND r.opens_ms<=? AND ?<r.closes_ms AND e.approved_ms<=? AND e.withdrawn_ms IS NULL)
    RETURNING reference`,
    )
    .bind(now, order.reference, now, now, now, now)
    .first();
  if (applied) return "counted";
  const latest = await db
    .prepare("SELECT paid_ms,reversed_ms FROM crown_orders WHERE reference=?")
    .bind(order.reference)
    .first();
  return latest?.paid_ms != null && latest.reversed_ms == null ? "duplicate" : "review";
}

export async function leaderboard(db, round) {
  const { results } = await db
    .prepare(
      `SELECT slug,display_name,photo_key,votes,
    RANK() OVER (ORDER BY votes DESC) AS position FROM crown_results
    WHERE round_id=? ORDER BY votes DESC,slug`,
    )
    .bind(round)
    .all();
  return withPortraitPositions(db,results.map(qualification));
}
