// A browser-bound buyer key keeps guest receipts private across Paystack redirects.
export async function guestBuyer(request,create=false){
 const name="__Host-emorva-voter";
 const pairs=(request.headers.get("cookie")||"").split(";").map(s=>s.trim()).filter(s=>s.startsWith(name+"="));
 let token=pairs.length===1?pairs[0].slice(name.length+1):null;
 if(!/^[a-f0-9]{64}$/.test(token||"")){
  if(!create)return null;
  token=(crypto.randomUUID()+crypto.randomUUID()).replaceAll("-","");
 }
 const id="guest:"+Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),n=>n.toString(16).padStart(2,"0")).join("");
 return {id,cookie:name+"="+token+"; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax"};
}
