const tracked=new Map(Object.entries({
 "/api/email-signin":"Email sign-in","/api/me":"Profile setup","/api/age-assurance":"Age review",
 "/api/member-portrait":"Profile picture","/api/profile-media":"Private media","/api/telegram/album":"Telegram album",
 "/api/discovery-photo":"Discover photo","/api/agent-payout":"Payout setup","/api/agent-public-join":"Agent signup","/api/agent-signup-provenance":"Agent referral",
 "/api/telegram/account-link":"Telegram linking","/api/community-intro":"Introductions","/api/community-studio":"Community Studio"
}));
export function recordFlow(context,path,status){
 const area=tracked.get(path);
 if(!area||context.request.method!=="POST"||!context.env?.DB||!context.waitUntil)return;
 // Count outcomes only. Never access the body, cookies, query string or account ID.
 const db=context.env.DB;
 try{context.waitUntil(db.prepare("INSERT INTO community_flow_counts(day,area,status) VALUES(date('now','+1 hour'),?,?) ON CONFLICT(day,area,status) DO UPDATE SET hits=hits+1").bind(area,status).run().catch(()=>{}))}catch{}
}
