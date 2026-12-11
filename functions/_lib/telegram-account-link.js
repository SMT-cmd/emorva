const encode=new TextEncoder();
const stringify=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
export async function hashTelegramLinkToken(token){
 if(typeof token!=="string"||!/^link_[A-Za-z0-9_-]{43}$/.test(token))return null;
 return stringify(new Uint8Array(await crypto.subtle.digest("SHA-256",encode.encode(token))));
}
export const telegramLinkSql={
 issue:"INSERT INTO staged_telegram_account_links(id,web_member_id,token_hash,expires_at) SELECT ?,m.id,?,unixepoch('now')+600 FROM members m WHERE m.id=? AND m.status IN ('active','pending') AND m.telegram_user_id IS NULL",
 claim:"UPDATE staged_telegram_account_links SET claimed_telegram_id=?,claimed_at=unixepoch('now') WHERE token_hash=? AND claimed_telegram_id IS NULL AND claimed_at IS NULL AND approved_at IS NULL AND expires_at>unixepoch('now')",
 confirm:"UPDATE staged_telegram_account_links SET approved_at=unixepoch('now') WHERE id=? AND web_member_id=? AND claimed_telegram_id=? AND claimed_at IS NOT NULL AND approved_at IS NULL AND expires_at>unixepoch('now')"
};
export function makeTelegramLinkToken(){
 const bytes=crypto.getRandomValues(new Uint8Array(32));
 return "link_"+btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}

// A fixed deep-link destination and fixed approved Mini App origins keep link
// material out of external hosts. The Mini App button carries no challenge.
export function botLinkDestination(env){
 const origin=env.EMORVA_WEB_ORIGIN||"https://emorva.afrinethub.com.ng";
 if(env.TELEGRAM_ACCOUNT_LINK_BOT_FALLBACK_ENABLED!=="true"||!env.TELEGRAM_WEBHOOK_SECRET||
  !["https://emorva.afrinethub.com.ng","https://emorva.pages.dev"].includes(origin))return null;
 return {
  start:new URL("https://t.me/EmorvaBot"),
  miniApp:new URL("/app?entry=telegram-link",origin)
 };
}

export const telegramBotLinkSql={
 // Reserve for at most one Telegram account and one fresh request for that
 // account. claimed_at remains NULL until separately signed Mini App consent.
 reserve:`UPDATE staged_telegram_account_links AS current SET claimed_telegram_id=?1
  WHERE current.token_hash=?2 AND current.claimed_at IS NULL AND current.approved_at IS NULL
   AND current.expires_at>unixepoch('now')
   AND (current.claimed_telegram_id IS NULL OR current.claimed_telegram_id=?1)
   AND NOT EXISTS(SELECT 1 FROM members WHERE telegram_user_id=?1)
   AND NOT EXISTS(SELECT 1 FROM staged_telegram_account_links AS other
    WHERE other.claimed_telegram_id=?1 AND other.id<>current.id
     AND other.expires_at>unixepoch('now') AND other.approved_at IS NULL)`,
 claim:`UPDATE staged_telegram_account_links SET claimed_at=unixepoch('now')
  WHERE claimed_telegram_id=?1 AND claimed_at IS NULL AND approved_at IS NULL AND expires_at>unixepoch('now')
   AND NOT EXISTS(SELECT 1 FROM members WHERE telegram_user_id=?1)`
};
