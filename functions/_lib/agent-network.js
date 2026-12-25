import {agentReleaseEnv} from "./agent-release-config.js";
import {ApiError} from "./auth.js";
export const agentNetworkEnabled=env=>agentReleaseEnv(env,"EMORVA_AGENT_NETWORK_ENABLED")==="true";
export const agentNetworkReady=env=>agentReleaseEnv(env,"EMORVA_AGENT_NETWORK_SCHEMA")==="ready";
export const outsideSurchargeMinor=200000;
export function requireAgentNetwork(env){
 if(agentNetworkEnabled(env)&&(!agentNetworkReady(env)||env.EMORVA_DIRECT_CONNECTIONS_ENABLED!=="true"))throw new ApiError(503,"Agent-network discovery is being prepared.");
}
export async function networkAssignment(env,id){
 return env.DB.prepare("SELECT agent_id FROM staged_agent_network_assignments WHERE member_id=?").bind(id).first();
}
export async function scopedConnection(env,id,member){
 if(!agentNetworkEnabled(env))return true;
 requireAgentNetwork(env);
 return !!await env.DB.prepare("SELECT connection_id FROM staged_agent_network_scope_valid WHERE connection_id=? AND requester_id=?").bind(id,member).first();
}
export function networkReceipt(value){
 try{const m=JSON.parse(value).at(-1);return m?.networkVersion===1&&["own_agent","cross_agent"].includes(m.searchPool)?m.searchPool:null;}catch{return null;}
}
export function requestScopeSql(){
 return "EXISTS(SELECT 1 FROM search_requests r JOIN staged_agent_network_assignments a ON a.member_id=r.member_id JOIN staged_agent_network_assignments b ON b.member_id=m.id WHERE r.id=? AND r.member_id=? AND r.intent_id=? AND julianday(r.created_at)>=julianday('now','-30 minutes') AND json_valid(r.results_json) AND json_extract(r.results_json,'$[#-1].networkVersion')=1 AND json_extract(r.results_json,'$[#-1].searchPool')=? AND EXISTS(SELECT 1 FROM json_each(r.results_json) WHERE type='text' AND value=m.id) AND ((?='own_agent' AND a.agent_id=b.agent_id) OR (?='cross_agent' AND a.agent_id<>b.agent_id)))";
}
