import { crownProductionHost } from "./crown-environment.js";
import { maximumVotes } from "../../shared/crown-rules.ts";
import { ApiError } from "./auth.js";
import { reserve, reconcile } from "./crown.js";

export function sandbox(env, origin) {
  let hostname;
  try { hostname = new URL(origin).hostname; } catch { return false; }
  return (
    !crownProductionHost(hostname) &&
    env.CROWN_PREVIEW === "enabled" &&
    !!env.CROWN_PREVIEW_DB &&
    env.CROWN_SANDBOX_ORIGIN === origin &&
    origin.startsWith("https://") &&
    /^sk_test_[A-Za-z0-9_-]{10,}$/.test(env.CROWN_KORA_TEST_SECRET || "")
  );
}
async function kora(secret, path, body) {
  const response = await fetch("https://api.korapay.com/merchant/api/v1/charges/" + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new ApiError(502, "Kora could not confirm that request. Please try again.");
  const payload = await response.json();
  if (payload.status !== true || !payload.data) throw new ApiError(502, "Checkout is unavailable.");
  return payload.data;
}
export async function initialize(env, origin, { round, slug, votes, email }, provider = kora) {
  if (!sandbox(env, origin)) throw new ApiError(404, "Voting is closed.");
  if (typeof email !== "string" || email.length > 254 || !/^\S+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new ApiError(400, "Enter an email for your test receipt.");
  if (!Number.isSafeInteger(votes) || votes < 1 || votes > maximumVotes)
    throw new ApiError(400, "Choose a valid number of votes.");
  const order = await reserve(env.CROWN_PREVIEW_DB, round, slug, votes);
  const response = await provider(env.CROWN_KORA_TEST_SECRET, "initialize", {
    amount: order.amount,
    currency: "NGN",
    reference: order.reference,
    customer: { email },
    redirect_url: origin + "/crown",
    notification_url: origin + "/api/crown-notify",
  });
  const dest = new URL(response.checkout_url);
  if (
    dest.origin !== "https://checkout.korapay.com" ||
    dest.username ||
    dest.password ||
    response.reference !== order.reference
  )
    throw new ApiError(502, "Kora returned an unexpected checkout. No votes were added.");
  return dest.href;
}
export async function notify(env, origin, event, signature, provider = kora) {
  if (!sandbox(env, origin)) throw new ApiError(404, "Voting is closed.");
  const key = env.CROWN_KORA_TEST_SECRET;
  return reconcile(env.CROWN_PREVIEW_DB, event, signature, key, async (ref) => {
    const charge = await provider(key, encodeURIComponent(ref));
    const amount =
      typeof charge.amount === "string" && /^\d+(\.00?)?$/.test(charge.amount)
        ? Number(charge.amount)
        : charge.amount;
    return { ...charge, amount };
  });
}
