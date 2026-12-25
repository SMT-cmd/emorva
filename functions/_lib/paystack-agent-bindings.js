import {ApiError} from "./auth.js";
import {verifyPaystackSubaccount} from "./paystack-direct.js";
export const agentBindingReady=env=>env.EMORVA_PAYSTACK_AGENT_BINDINGS_SCHEMA==="ready";
const no=()=>new ApiError(409,"The payout request could not be confirmed.");
const label=(v,min,max)=>typeof v==="string"&&v.trim().length>=min&&v.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const uuid=v=>typeof v==="string"&&/^[a-f0-9-]{36}$/.test(v);
export function agentBindingService(env,fetcher=fetch){
 const q=(s,...a)=>env.DB.prepare(s).bind(...a);
 const eligible=id=>q("SELECT a.member_id FROM staged_agent_applications a JOIN members m ON m.id=a.member_id WHERE a.member_id=? AND a.state='approved' AND m.status='active' AND m.adult_assurance_status='passed'",id).first();
 const select="SELECT r.id,r.agent_id,r.beneficiary_name,r.bank_name,r.last_four,r.consent_at,b.subaccount,b.verified_at FROM staged_paystack_agent_requests r LEFT JOIN staged_paystack_agent_bindings b ON b.request_id=r.id AND b.revoked_at IS NULL";
 const read=id=>q(select+" WHERE r.agent_id=? AND r.withdrawn_at IS NULL",id).first();
 return {
  async own(id){if(!await eligible(id))throw new ApiError(403,"Only approved verified agents can use payout onboarding.");return read(id);},
  async request(id,data){
   if(!await eligible(id)||data.consent!==true||!label(data.beneficiaryName,3,120)||!label(data.bankName,2,120)||!/^[0-9]{4}$/.test(data.lastFour??""))throw no();
   if(await read(id))throw no();
   await q("INSERT INTO staged_paystack_agent_requests(id,agent_id,beneficiary_name,bank_name,last_four,consent_version) VALUES(?,?,?,?,?,'agent-payout-v1')",crypto.randomUUID(),id,data.beneficiaryName.trim(),data.bankName.trim(),data.lastFour).run();
   return read(id);
  },
  async withdraw(id){await q("UPDATE staged_paystack_agent_requests SET withdrawn_at=CURRENT_TIMESTAMP WHERE agent_id=? AND withdrawn_at IS NULL",id).run();return read(id);},
  async queue(){return (await q(select+" WHERE r.withdrawn_at IS NULL ORDER BY r.consent_at DESC LIMIT 100").all()).results;},
  async bind(founder,data){
   if(!uuid(data.requestId)||data.reviewed!==true||!label(data.approvalReference,4,100)||!/^ACCT_[A-Za-z0-9]{6,50}$/.test(data.subaccount??""))throw no();
   const request=await q(select+" WHERE r.id=? AND r.withdrawn_at IS NULL",data.requestId).first();
   if(!request||request.subaccount||!await eligible(request.agent_id))throw no();
   if(!await verifyPaystackSubaccount(env,data.subaccount,fetcher,request))throw no();
   await q("INSERT INTO staged_paystack_agent_bindings(request_id,agent_id,subaccount,merchant,approved_by,approval_reference) VALUES(?,?,?,'2159180',?,?)",request.id,request.agent_id,data.subaccount,founder,data.approvalReference.trim()).run();
   return read(request.agent_id);
  },
  async revoke(founder,data){
   if(!uuid(data.requestId)||data.reviewed!==true)throw no();
   const found=await q("SELECT member_id FROM staged_founder_roles WHERE member_id=?",founder).first();
   if(!found)throw no();
   const changed=await q("UPDATE staged_paystack_agent_requests SET withdrawn_at=CURRENT_TIMESTAMP WHERE id=? AND withdrawn_at IS NULL",data.requestId).run();
   if(changed.meta?.changes!==1)throw no();return {revoked:true};
  }
 };
}
