import {founderAccess} from "../_lib/founder-access.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {moderate,query,cardText} from "../_lib/community.js";
import {programme} from "../_lib/community-plan.js";
async function handle({request,env:e}){
 try{
 const f=await founderAccess(request,e);
 if(!f?.memberId)throw new ApiError(401,"Sign in as the founder.");
 if(request.method==="POST"){
 sameOrigin(request);
 const {id,action,value}=await bodyJson(request);
 if(["paused","night","weekly","crown"].includes(action)&&typeof value==="boolean"){
 await query(e,"UPDATE community_controls SET "+action+"=? WHERE id=1",Number(value)).run();
 }else if(action==="approve"&&await query(e,"SELECT 1 FROM community_cards WHERE id=? AND kind='spotlight'",id).first())throw new ApiError(409,"Review the photo in Telegram.");
 else if(!await moderate(e,id,action,f.memberId))throw new ApiError(409,"Already reviewed or expired.");
 }
 const [settings,cards,history,stats,issues]=await e.DB.batch([
 query(e,"SELECT * FROM community_controls"),
 query(e,"SELECT c.*,(SELECT count(*) FROM community_reports WHERE card=c.id) reports FROM community_cards c WHERE state IN ('review','queued','sending','live') ORDER BY reports DESC,state='review' DESC,created LIMIT 60"),
 query(e,"SELECT slot,state,mid,at FROM community_log ORDER BY at DESC LIMIT 10"),
 query(e,"SELECT count(*) replies,count(CASE WHEN state='mutual' THEN 1 END) mutual FROM community_replies WHERE created>=unixepoch()-86400"),
 query(e,"SELECT area,status,hits FROM community_flow_counts WHERE day=date('now','+1 hour') AND status>=400 ORDER BY status>=500 DESC,hits DESC LIMIT 16")]);
 return Response.json({issues:issues.results,settings:settings.results[0],today:programme(Date.now()),stats:stats.results[0],cards:cards.results.map(c=>({id:c.id,text:cardText(c)+(c.kind==="spotlight"?" · Review photo in Telegram":""),state:c.state,reports:c.reports})),history:history.results},{headers:{"cache-control":"private,no-store"}});
 }catch(err){return responseError(err)}
}
export const onRequestGet=handle,onRequestPost=handle;
