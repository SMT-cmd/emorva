import {getWebsiteMember} from "./website-member.js";
import {makeCashWalletSpendTest} from "./cash-wallet-spend-test.js";
const testHost=/^https:\/\/emorva-wallet-test-[a-z0-9-]+\.pages\.dev$/;
const token=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const response=(body,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
const query=(db,q,...a)=>db.prepare(q).bind(...a);
async function bodyJson(req){
 const reader=req.body?.getReader();if(!reader)return null;
 let size=0,body="";
 const decoder=new TextDecoder("utf-8",{fatal:true});
 try{
  for(;;){
   const {value,done}=await reader.read();if(done)break;
   size+=value.length;
   if(size>512){await reader.cancel();return null;}
   body+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(body+decoder.decode());
 }catch{return null;}
}
async function available(db,merchant,payer,connectionId) {
 const q=await query(db,`SELECT c.id FROM wallet_spend_test_context c
 WHERE c.id=? AND c.payer=? AND c.merchant=?
 AND NOT EXISTS(SELECT 1 FROM emorva_direct_test_locks l WHERE l.connection_id=c.id)
 AND NOT EXISTS(SELECT 1 FROM staged_web_connection_quotes k WHERE k.connection_id=c.id AND julianday(k.expires_at)>julianday('now'))
 AND NOT EXISTS(SELECT 1 FROM staged_web_connection_spends k WHERE k.connection_id=c.id)
 AND NOT EXISTS(SELECT 1 FROM wallet_spend_test_settlement s JOIN wallet_cash_test_quote f USING(reference)
 JOIN wallet_cash_test_hold h USING(reference) WHERE f.member_id=c.payer AND s.merchant_scope=c.merchant)
 AND (SELECT COALESCE(SUM(f.amount_kobo),0) FROM wallet_spend_test_settlement s
 JOIN wallet_cash_test_quote f USING(reference) WHERE f.member_id=c.payer AND s.merchant_scope=c.merchant)
 - (SELECT COALESCE(SUM(b.debit_kobo),0) FROM wallet_spend_test_book b
 WHERE b.member_id=c.payer AND b.merchant_scope=c.merchant)
 >= CASE WHEN c.payer_agent=c.peer_agent THEN 500000 ELSE 600000 END`,connectionId,payer,merchant).first();
 return !!q;
}
export async function handleCashWalletSpendHttpTest(req,e) {
 const db=e.DB,origin=new URL(req.url).origin,merchant=e.EMORVA_WALLET_SPEND_TEST_MERCHANT,marker=e.EMORVA_WALLET_SPEND_TEST_MARKER;
 if(e.EMORVA_WALLET_SPEND_TEST_ENABLED!=="true"||e.EMORVA_WALLET_SPEND_TEST_ENV!=="isolated"||
   !testHost.test(origin)||origin!==e.EMORVA_WALLET_SPEND_TEST_ORIGIN||
   !/^emorva-test-[A-Za-z0-9_-]{3,80}$/.test(merchant??"")||
   !/^[a-zA-Z0-9_-]{24,128}$/.test(marker??"")||
   typeof db?.prepare!=="function"||db!==e.WALLET_SPEND_SHARED_TEST_DB)
  return response({error:"Unavailable."},404);
 try{
  const bound=await query(db,"SELECT 1 FROM wallet_spend_test_origin_marker WHERE origin=? AND merchant_scope=? AND marker=?",origin,merchant,marker).first();
  if(!bound)return response({error:"Unavailable."},404);
 }catch{return response({error:"Unavailable."},404);}
 if(req.method!=="POST")return response({error:"Method unavailable."},405);
 if(req.headers.has("authorization")||req.headers.get("origin")!==origin)
  return response({error:"Sign in on this website."},403);
 try{
  const m=await getWebsiteMember(req,e);
  if(m?.status!=="active"||m.adult_assurance_status!=="passed")return response({error:"Eligible sign-in required."},401);
  const body=await bodyJson(req);
  if(!body||Array.isArray(body)||!token(body.connectionId)||
   Object.keys(body).some(k=>!["action","connectionId","quoteId","confirmed"].includes(k)))
   return response({error:"Invalid request."},400);
  const {action,connectionId,quoteId}=body;
  if(action==="capability"){
   const saved=await query(db,`SELECT h.state FROM wallet_spend_test_payable_status h
    WHERE h.connection_id=? AND h.member_id=? AND h.merchant_scope=? LIMIT 1`,connectionId,m.id,merchant).first();
   return response({available:!saved&&await available(db,merchant,m.id,connectionId),mode:"test",
    receiptStatus:saved?(saved.state==="funding_review"?"needs_review":"recorded_test_only"):null});
  }
  // The test HTTP route cannot originate/reclassify settlement evidence.
  const rail=makeCashWalletSpendTest({db,mode:"isolated-test",merchantScope:merchant,verifySettlement:async()=>null});
  if(action==="quote"){
   if(!await available(db,merchant,m.id,connectionId))return response({error:"Settled test wallet funds unavailable."},409);
   return response({status:"quoted_test_only",...await rail.quote(m.id,connectionId)});
  }
  if((action!=="spend"&&action!=="status")||!/^ws-test-[a-zA-Z0-9_-]{16,100}$/.test(quoteId??""))
   return response({error:"Invalid test wallet quote."},400);
  const owned=await query(db,"SELECT 1 FROM wallet_spend_test_quote WHERE quote_id=? AND connection_id=? AND member_id=? AND merchant_scope=?",
   quoteId,connectionId,m.id,merchant).first();
  if(!owned)return response({error:"Payment unavailable."},404);
  if(action==="status"){
   const saved=await query(db,`SELECT r.quote_id,p.state FROM wallet_spend_test_receipt r
    JOIN wallet_spend_test_payable_status p USING(connection_id) WHERE r.connection_id=? LIMIT 1`,connectionId).first();
   return response({status:saved?.quote_id===quoteId?(saved.state==="funding_review"?"needs_review":"recorded_test_only"):"not_recorded",quoteId});
  }
  if(body.confirmed!==true)return response({error:"Confirm the test wallet payment first."},400);
  try{return response(await rail.spend(m.id,quoteId));}
  catch{return response({error:"Test wallet payment not recorded. Check its status before trying again."},409);}
 }catch{return response({error:"Test wallet unavailable."},503);}
}
