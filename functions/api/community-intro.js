import {memberSession,requireAssured} from "../_lib/member.js";
import {sameOrigin} from "../_lib/telegram-web-session.js";
import {ApiError,bodyJson,responseError} from "../_lib/auth.js";
import {agentNetworkEnabled,requireAgentNetwork,networkAssignment} from "../_lib/agent-network.js";
import {discoveryReceiptJson,eligibleDiscovery} from "../_lib/discovery-consent.js";
import {directConnectionsEnabled} from "../_lib/founder-direct-connections.js";
import {mutual,query} from "../_lib/community.js";
export async function onRequestPost({env:e,request}){
 try{
 sameOrigin(request);
 const m=await memberSession(request,e);requireAssured(m);
 const {id,cross}=await bodyJson(request);
 const r=typeof id==="string"&&await mutual(e,id,m.id);
 if(!r||!directConnectionsEnabled(e))throw new ApiError(404,"This introduction has closed.");
 requireAgentNetwork(e);
 const network=agentNetworkEnabled(e);
 let pool="explore";
 const reply=data=>Response.json(data,{headers:{"cache-control":"private,no-store"}});
 if(network){
 const a=await networkAssignment(e,m.id),b=await networkAssignment(e,r.owner);
 if(!a||!b)throw new ApiError(409,"Check your agent assignment first.");
 pool=a.agent_id===b.agent_id?"own_agent":"cross_agent";
 if(pool==="cross_agent"&&cross!==true)return reply({confirm:true});
 }
 const matches=await eligibleDiscovery(e.DB,{intent:r.topic,viewer:m.id,now:new Date().toISOString(),city:"",minAge:18,maxAge:99,freeAvailability:e.FREE_AVAILABILITY_ENABLED==="true",blocking:true,pool,telegramRequired:true,network},[r.owner]);
 if(!matches.length||!await mutual(e,id,m.id))throw new ApiError(404,"This profile is no longer available.");
 const receipt=crypto.randomUUID();
 if(network)await query(e,"INSERT INTO search_requests(id,member_id,intent_id,units,results_json) VALUES(?,?,?,0,?)",receipt,m.id,r.topic,discoveryReceiptJson(matches,pool,true)).run();
 return reply({matches,pool,receipt,intent:r.topic});
 }catch(err){return responseError(err)}
}