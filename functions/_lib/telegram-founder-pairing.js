import {ApiError} from "./auth.js";

const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),
 byte=>byte.toString(16).padStart(2,"0")).join("");
export const expectedFounderId=env=>{
 const id=env.FOUNDER_TELEGRAM_USER_ID;
 if(typeof id!=="string"||!/^[1-9]\d{0,15}$/.test(id)||!Number.isSafeInteger(Number(id)))return null;
 return id;
};
export const founderPairingRequired=env=>env.FOUNDER_TELEGRAM_PAIRING_REQUIRED==="true";
export function founderPairingEnabled(env){
 return !!env.DB&&!!env.TELEGRAM_BOT_TOKEN&&!!expectedFounderId(env)&&
  env.TELEGRAM_WEB_SIGNIN_ENABLED==="true"&&env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true"&&
  founderPairingRequired(env)&&env.FOUNDER_TELEGRAM_PAIRING_ENABLED==="true";
}

export async function redeemFounderPairing(env,telegramId,code){
 if(!founderPairingEnabled(env))throw new ApiError(404,"Founder pairing is not open.");
 const denied=()=>new ApiError(403,"This pairing code cannot be used.");
 if(telegramId!==expectedFounderId(env)||typeof code!=="string"||!/^emorva_[0-9a-f]{64}$/.test(code))throw denied();
 const hash=await digest(code);
 // One SQLite statement, including member provisioning, audited role grant and
 // session rotation in triggers. An unmatched challenge changes nothing.
 const result=await env.DB.prepare(`UPDATE staged_telegram_founder_pairings AS challenge
  SET redeemed_at=unixepoch(),
   redeemed_member_id=COALESCE((SELECT id FROM members WHERE telegram_user_id=?),?)
  WHERE challenge.token_hash=? AND challenge.telegram_user_id=?
   AND challenge.issued_at<=unixepoch() AND challenge.expires_at>unixepoch()
   AND challenge.redeemed_at IS NULL AND challenge.revoked_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM members m WHERE m.telegram_user_id=challenge.telegram_user_id
    AND m.status NOT IN ('active','pending'))
   AND NOT EXISTS(SELECT 1 FROM staged_telegram_founder_pairings p
    WHERE p.telegram_user_id=challenge.telegram_user_id AND p.redeemed_at IS NOT NULL
     AND (p.revoked_at IS NULL OR p.revoked_at>=challenge.issued_at))`)
  .bind(telegramId,crypto.randomUUID(),hash,telegramId).run();
 if(Number(result.meta?.changes||0)<1)throw denied();
}
