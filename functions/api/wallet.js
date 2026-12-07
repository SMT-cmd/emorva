import {memberSession} from "../_lib/member.js";
import {responseError} from "../_lib/auth.js";
export async function onRequestGet({request,env}){
 try{
  const m=await memberSession(request,env);
  const [wallets,ledger]=await Promise.all([
   env.DB.prepare("SELECT kind,currency,balance,reserved FROM wallets WHERE member_id=? ORDER BY kind").bind(m.id).all(),
   env.DB.prepare("SELECT l.amount,l.source,l.created_at,w.kind,w.currency FROM ledger_entries l JOIN wallets w ON w.id=l.wallet_id WHERE w.member_id=? ORDER BY l.created_at DESC LIMIT 30").bind(m.id).all()
  ]);
  return Response.json({wallets:wallets.results||[],entries:ledger.results||[],fundingEnabled:false,settlementEnabled:false,contactReleaseEnabled:false},{headers:{"cache-control":"no-store"}});
 }catch(e){return responseError(e)}
}
