export default {async scheduled(_,env){
 const token=crypto.randomUUID()+crypto.randomUUID();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
 await env.DB.batch([env.DB.prepare("DELETE FROM community_clock WHERE expires<unixepoch()"),env.DB.prepare("INSERT INTO community_clock VALUES(?,unixepoch()+90)").bind(hash)]);
 const r=await fetch("https://emorva.afrinethub.com.ng/api/community-clock",{method:"POST",headers:{"x-community-clock":token},redirect:"error"});
 if(!r.ok)throw Error("Clock "+r.status)
}};