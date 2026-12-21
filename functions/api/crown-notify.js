import { notify } from "../_lib/crown-checkout.js";
import { bodyJson, responseError } from "../_lib/auth.js";

export async function onRequestPost({ request, env }) {
  try {
    const event = await bodyJson(request, 32768);
    const outcome = await notify(
      env,
      new URL(request.url).origin,
      event,
      request.headers.get("x-korapay-signature"),
    );
    return new Response(null, {
      status: outcome === "rejected" ? 403 : outcome === "review" ? 409 : 200,
    });
  } catch (e) {
    return responseError(e);
  }
}
