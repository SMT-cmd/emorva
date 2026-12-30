export class CommunityTimer{
 constructor(state,env){this.state=state;this.env=env}
 async fetch(){
  return this.state.blockConcurrencyWhile(async()=>{
   const s=this.state.storage;
   if(await s.getAlarm()===null||(await s.get("last"))?.ok===false)await s.setAlarm(Date.now()+3000);
   return Response.json({next:await s.getAlarm(),last:await s.get("last")},{headers:{"cache-control":"no-store"}});
  })
 }
 async alarm(){
  const s=this.state.storage;
  await s.setAlarm((Math.floor(Date.now()/300000)+1)*300000+1500);
  try{await tick(this.env);await s.put("last",{at:Date.now(),ok:true})}catch(err){await s.put("last",{at:Date.now(),ok:false,status:err.status||0,reason:String(err.message).slice(0,80)})}
 }
}
export default {async fetch(request,env){
 if(request.method!=="GET"||new URL(request.url).pathname!=="/health")return new Response(null,{status:404});
 return env.TIMER.get(env.TIMER.idFromName("main")).fetch(request);
}};
async function tick(env){
 const token=crypto.randomUUID()+crypto.randomUUID();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
 await env.DB.batch([env.DB.prepare("DELETE FROM community_clock WHERE expires<unixepoch()"),env.DB.prepare("INSERT INTO community_clock VALUES(?,unixepoch()+90)").bind(hash)]);
 const r=await fetch("https://emorva.pages.dev/api/community-clock",{method:"POST",headers:{"x-community-clock":token},redirect:"manual"});
 if(!r.ok)throw Object.assign(Error("Clock"),{status:r.status})
}
