import { responseError } from "../_lib/auth.js";
import { receiveCrownOutcome } from "../_lib/crown-build-wave.js";
export async function onRequestPost({ env, request }) {
  try { return await receiveCrownOutcome({env,request}); }
  catch (err) { return responseError(err); }
}
