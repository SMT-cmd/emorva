const encode=new TextEncoder();
const stringify=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
export async function hashTelegramLinkToken(token){
 if(typeof token!=="string"||!/^link_[A-Za-z0-9_-]{43}$/.test(token))return null;
 return stringify(new Uint8Array(await crypto.subtle.digest("SHA-256",encode.encode(token))));
}
export const telegramLinkSql={
 issue:"INSERT INTO staged_telegram_account_links(id,web_member_id,token_hash,expires_at) SELECT ?,m.id,?,unixepoch('now')+600 FROM members m WHERE m.id=? AND m.status IN ('active','pending') AND m.telegram_user_id IS NULL",
 claim:"UPDATE staged_telegram_account_links SET claimed_telegram_id=?,claimed_at=unixepoch('now') WHERE token_hash=? AND claimed_at IS NULL AND approved_at IS NULL AND expires_at>unixepoch('now')",
 confirm:"UPDATE staged_telegram_account_links SET approved_at=unixepoch('now') WHERE id=? AND web_member_id=? AND claimed_telegram_id=? AND claimed_at IS NOT NULL AND approved_at IS NULL AND expires_at>unixepoch('now')"
};
export function makeTelegramLinkToken(){
 const bytes=crypto.getRandomValues(new Uint8Array(32));
 return "link_"+btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
