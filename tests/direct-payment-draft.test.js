import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {authenticateDirectTestEvent,quoteDirectTest,buildPaystackTestInitialize,decideDirectTestPayment} from "../functions/_lib/direct-payment-draft.js";
const N=Date.parse("2026-12-15T18:00:00Z");
const merchant="approved-emorva-test";
const first={id:"agentA",subaccountCode:"ACCT_mockOneABC",active:true,verified:true,mode:"test",merchant,revision:"A1"};
const second={...first,id:"agentB",subaccountCode:"ACCT_mockTwoXYZ",revision:"B1"};
const row={id:"connection1",mode:"direct_cash_test_v1",state:"accepted",requesterAccepted:true,recipientAccepted:true,
  blocked:false,expiresAt:new Date(N+5e6).toISOString(),requester:{id:"m1",adultVerified:true,active:true,agent:first},
  recipient:{id:"m2",adultVerified:true,active:true,agent:second}};
const input={row,payerId:"m1",merchant,reference:"EMORVA-TEST-ABCDEFGHIJKLM1234",now:N,
  pricing:{mode:"test",version:"fixture",platformFeeKobo:100000,localKobo:500000,wideKobo:600000}};
const q=quoteDirectTest(input);
const verify={amount:600000,currency:"NGN",id:45,reference:q.reference,
  paid_at:new Date(N+10).toISOString(),status:"success",domain:"test"};
const split={formula:{type:"flat",subaccounts:q.recipients.map(r=>({subaccount_code:r.subaccount,share:r.share}))},
  shares:{integration:90000,paystack:10000,subaccounts:q.recipients.map(r=>({subaccount_code:r.subaccount,amount:r.share}))}};
const event={event:"charge.success",data:{...verify,split}};
const state={quote:q,verify,row,authenticatedEvent:event};
test("wider quote flat-splits ₦2,500 each and leaves ₦1,000 before fees",()=>{
  const payload=buildPaystackTestInitialize(q,"buyer@example.test");
  assert.deepEqual(payload.split,{type:"flat",bearer_type:"account",subaccounts:[
    {subaccount:first.subaccountCode,share:250000},{subaccount:second.subaccountCode,share:250000}
  ]});
  assert.equal(payload.amount,600000);
  assert.ok(!JSON.stringify(payload).includes("agentB"));
  assert.ok(Object.isFrozen(q.recipients[0]));
});
test("same-agent quote routes ₦4,000 once",()=>{
  const p=quoteDirectTest({...input,row:{...row,recipient:{...row.recipient,agent:first}}});
  assert.equal(p.amount,500000);assert.deepEqual(p.recipients.map(v=>v.share),[400000]);
});
test("rejects wrong payer, blocked member, missing consent/18+ and legacy mode",()=>{
  assert.throws(()=>quoteDirectTest({...input,payerId:"m2"}));
  for(const changed of [{blocked:true},{recipientAccepted:false},{mode:"legacy"},{recipient:{...row.recipient,adultVerified:false}}])
    assert.throws(()=>quoteDirectTest({...input,row:{...row,...changed}}));
});
test("rejects unreviewed, cross-merchant, aliased agent accounts and missing/live pricing",()=>{
  for(const agent of [{...second,verified:false},{...second,merchant:"schools"},{...second,platform:"schools",subaccountCode:first.subaccountCode}])
    assert.throws(()=>quoteDirectTest({...input,row:{...row,recipient:{...row.recipient,agent}}}));
  assert.throws(()=>quoteDirectTest({...input,pricing:{...input.pricing,mode:"live"}}));
  assert.throws(()=>quoteDirectTest({...input,pricing:null}));
  assert.throws(()=>quoteDirectTest({...input,now:N+5e6}));
});
test("verified + authenticated receipts confirm once and replay safely",()=>{
  const accepted=decideDirectTestPayment(state);
  assert.equal(accepted.status,"confirm");assert.equal(accepted.receipt.providerId,45);
  assert.equal(decideDirectTestPayment({...state,priorReceipt:accepted.receipt}).status,"replayed");
  assert.equal(decideDirectTestPayment({...state,priorReceipt:{...accepted.receipt,providerId:50}}).status,"review");
});
test("rejects missing or wrong transaction proof, wrong split, expired capture and live mode",()=>{
  for(const v of [{id:46},{reference:"other"},{amount:500000},{currency:"USD"},{paid_at:new Date(N+4e6).toISOString()},{domain:"live"},{status:"pending"}])
    assert.equal(decideDirectTestPayment({...state,verify:{...verify,...v}}).status,"unconfirmed");
  for(const v of [{split:null},{split:{...split,shares:{...split.shares,integration:10}}},{split:{...split,formula:{...split.formula,subaccounts:[split.formula.subaccounts[0],split.formula.subaccounts[0]]}}}])
    assert.equal(decideDirectTestPayment({...state,authenticatedEvent:{...event,data:{...event.data,...v}}}).status,"unconfirmed");
});
test("recipient revision, consent withdrawal, member replacement, or refund after payment enter review",()=>{
  for(const changed of [{blocked:true},{recipientAccepted:false},{recipient:{...row.recipient,id:"m3"}},
   {recipient:{...row.recipient,agent:{...second,revision:"B2"}}}])
    assert.equal(decideDirectTestPayment({...state,row:{...row,...changed}}).status,"review");
  assert.equal(decideDirectTestPayment({...state,hasReview:true}).status,"review");
  assert.equal(decideDirectTestPayment({...state,priorReceipt:{state:"refunded"}}).status,"review");
});

test("signed test events need matching key ID, exact bytes and a fresh timestamp", async()=>{
  const key={kid:"whk_example",mode:"test",secret:"whsec_mock_not_a_real_secret"};
  const raw=Buffer.from(JSON.stringify(event)); const now=N/1000;
  const sign=(t,bytes)=>createHmac("sha512",key.secret).update(t+".").update(bytes).digest("hex");
  const h=(t,bytes)=>"t="+t+",v1=whk_invalid:"+sign(t,bytes)+",v1="+key.kid+":"+sign(t,bytes);
  assert.equal((await authenticateDirectTestEvent(raw,h(now,raw),[key],now)).data.id,45);
  assert.equal(await authenticateDirectTestEvent(Buffer.concat([raw,Buffer.from(" ")]),h(now,raw),[key],now),null);
  assert.equal(await authenticateDirectTestEvent(raw,h(now-301,raw),[key],now),null);
  assert.equal(await authenticateDirectTestEvent(raw,h(now,raw),[{...key,mode:"live"}],now),null);
  assert.equal(await authenticateDirectTestEvent(raw,h(now,raw)+",t="+now,[key],now),null);
  const live=Buffer.from(JSON.stringify({...event,data:{...event.data,domain:"live"}}));
  assert.equal(await authenticateDirectTestEvent(live,h(now,live),[key],now),null);
});
test("isolated SQL rejects duplicate receipts and late reversal cannot re-open the connection",()=>{
  const db=new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./fixtures/direct-payment-draft.sql",import.meta.url),"utf8"));
  db.prepare("INSERT INTO emorva_direct_test_quotes VALUES(?,?,?,?)").run(q.reference,q.connectionId,q.merchant,JSON.stringify(q));
  const write=()=>db.prepare("INSERT INTO emorva_direct_test_receipts VALUES(?,?,?,?,?,?,?)").run(q.reference,q.connectionId,q.merchant,45,q.amount,"NGN",N);
  assert.throws(()=>db.prepare("UPDATE emorva_direct_test_quotes SET quote_json='{}'").run());
  write();
  assert.throws(write);
  db.prepare("INSERT INTO emorva_direct_test_review VALUES(?,?,?)").run(q.reference,"dispute",N);
  assert.equal(db.prepare("SELECT state FROM emorva_direct_test_receipt_state").get().state,"review");
  assert.throws(write,/payment requires review/);
  db.close();
});

for(const flow of ["prior test basis","provider fee pass-on","mock transport composition"])test("dormant HTTP flow: "+flow,async(t)=>{
 const withFee=flow!=="prior test basis", composed=flow==="mock transport composition";
 const {makeDirectTestHandler}=await import("../functions/_lib/direct-payment-test-handler.js");
 const db=new DatabaseSync(":memory:");
 t.after(()=>db.close());
 const inv=readFileSync(new URL("./pages-migrations.test.js",import.meta.url),"utf8");
 const stage=inv.split("const stagedReview = [")[1].split("];")[0];
 for(const f of ["schema.sql","0002_member_features.sql",...Array.from(stage.matchAll(/"([^"]+\.sql)"/g),m=>m[1])])
  db.exec(readFileSync(new URL("../database/"+f,import.meta.url),"utf8"));
 db.exec(readFileSync(new URL("./fixtures/direct-payment-draft.sql",import.meta.url),"utf8"));
 db.exec(readFileSync(new URL("./fixtures/direct-payment-context.sql",import.meta.url),"utf8"));
 if(composed)db.exec(readFileSync(new URL("./fixtures/paystack-attempt-history.sql",import.meta.url),"utf8"));
 const now=Date.now();
 for(const [id,tg] of [["m1","1101"],["m2","1102"],["agentA","1103"],["agentB","1104"],["founder","1105"]])
  db.prepare("INSERT INTO members(id,telegram_user_id,status,adult_assurance_status) VALUES(?,?,'active','passed')").run(id,tg);
 db.prepare("INSERT INTO staged_founder_roles(member_id) VALUES('founder')").run();
 for(const [agent,member,token] of [[first,"m1","abcdefghijklmnopq123"],[second,"m2","abcdefghijklmno2yz89"]]){
  db.prepare("INSERT INTO staged_agent_applications(member_id,display_name) VALUES(?,?)").run(agent.id,agent.id);
  db.prepare("UPDATE staged_agent_applications SET state='approved',referral_code=?,decided_at=datetime('now'),decided_by='founder' WHERE member_id=?").run(token,agent.id);
  db.prepare("INSERT INTO referral_credit_members(member_id,agent_id) VALUES(?,?)").run(member,agent.id);
  db.prepare("INSERT INTO emorva_direct_test_agent_destinations VALUES(?,?,?,?,1)").run(agent.id,merchant,agent.subaccountCode,agent.revision);
 }
 const setup=(id,intent,joint=false)=>{
  db.prepare("INSERT INTO introduction_requests(id,requester_id,recipient_id,intent_id,state,requester_approved_at,recipient_approved_at,expires_at) VALUES(?,?,?,?,'pending_payment',datetime('now'),datetime('now'),?)").run(id,"m1","m2",intent,new Date(now+3600000).toISOString());
  db.prepare("INSERT INTO staged_website_connections(id) VALUES(?)").run(id);
  if(joint){
   db.prepare("UPDATE introduction_requests SET state='requested' WHERE id=?").run(id);
   db.prepare("INSERT INTO staged_website_joint_checkout(connection_id) VALUES(?)").run(id);
   db.prepare("UPDATE introduction_requests SET state='pending_payment' WHERE id=?").run(id);
  }
  else if(id!=="legacy")db.prepare("INSERT INTO emorva_direct_test_modes VALUES(?,'direct_cash_test_v1')").run(id);
 };
 setup("direct","friends");setup("refund_first","friends");setup("credit_first","friends");setup("local","friends");setup("excluded","fwb");setup("legacy","friends");setup("joint","friends",true);
 const adapt={prepare(sql){return {bind(...args){const p=db.prepare(sql);
  return {first:async()=>p.get(...args),run:async()=>({meta:{changes:p.run(...args).changes}})};
 }}}};
 const origin="https://emorva-synthetic.pages.dev";
 const k={kid:"whk_fixture",mode:"test",secret:"whsec_fake",merchantId:merchant};
 const initialized=new Map();
 let refs=0;
 let checked=0;
 const env={EMORVA_DIRECT_TEST_ENABLED:"true",EMORVA_DIRECT_ENV:"isolated",EMORVA_CROSS_AGENT_SECURE_ONLY:"true",EMORVA_DIRECT_TEST_ORIGIN:origin,
  EMORVA_DIRECT_TEST_MERCHANT:merchant,EMORVA_DIRECT_TEST_PRICING:JSON.stringify(withFee?{...input.pricing,fee:bankFee}:input.pricing),
  EMORVA_DIRECT_TEST_WEBHOOK_KEYS:JSON.stringify([k]),EMORVA_DIRECT_TEST_PAYSTACK_INTEGRATION_ID:"412829",DB:adapt,
  EMORVA_DIRECT_TEST_TRANSPORT_KIND:composed?"synthetic-fixture-only":undefined,DIRECT_TEST_TRANSPORT:{async fetch(request){
   const u=new URL(request.url);
   assert.equal(u.hostname,"emorva-test-transport.invalid");
   assert.equal(request.headers.get("x-emorva-test-merchant"),merchant);
   assert.equal(request.headers.has("authorization"),false);
   if(u.pathname==="/initialize"){
    const body=await request.json();
    assert.deepEqual(body.split.subaccounts.map(a=>a.share),body.amount===600000?[250000,250000]:[400000]);
    initialized.set(body.reference,body);
    return Response.json({reference:body.reference,domain:"test"});
   }
   const reference=decodeURIComponent(u.pathname.split("/").at(-1));
   checked++;
   if(!initialized.has(reference))return new Response(null,{status:404});
   const plan=initialized.get(reference);
   const expectedFee=plan.amount===600000?19290:17767;
   if(withFee)assert.deepEqual(plan.channels,["bank_transfer"]);
   return Response.json({...verify,reference,amount:plan.amount+(withFee?expectedFee:0),id:plan.amount===600000?45:46,
    ...(withFee?{requested_amount:plan.amount,fees:expectedFee,channel:"bank_transfer"}:{}),paid_at:new Date(now).toISOString()});
  }}};
 const handler=makeDirectTestHandler({getMember:async req=>req.headers.get("cookie")==="session=fixture"?{id:"m1"}:req.headers.get("cookie")==="session=recipient"?{id:"m2"}:null,now:()=>now,newId:()=>"ABCDEFGHIJKLMNOP12345"+(++refs)});
 const post=(connectionId,action="quote",reference)=>new Request(origin+"/api/direct-payment-test",{method:"POST",
  headers:{origin,cookie:"session=fixture"},body:JSON.stringify({connectionId,action,reference})});
 assert.equal((await handler(post("direct"),{...env,EMORVA_DIRECT_TEST_ENABLED:"false"})).status,404);
 for(const id of ["excluded","legacy","joint"])assert.equal((await handler(post(id),env)).status,404,id);
 const deniedPeer=new Request(origin+"/api/direct-payment-test",{method:"POST",headers:{origin,cookie:"session=recipient"},
   body:JSON.stringify({connectionId:"direct",action:"quote"})});
 assert.equal((await handler(deniedPeer,env)).status,404);
 const modeOffer=await (await handler(post("direct","capability"),env)).json();
 assert.equal(modeOffer.available,composed);
 assert.equal((await (await handler(post("excluded","capability"),env)).json()).available,false);
 const quote=await (await handler(post("direct"),env)).json();
 assert.deepEqual([quote.scope,quote.amount,quote.status],["wide",withFee?619290:600000,"quoted_test_only"]);
 const creditQuote=await (await handler(post("credit_first"),env)).json();
 // Viewing a direct quote is not a payment attempt and does not disable credit quotes.
 const credit=()=>db.prepare("INSERT INTO staged_web_connection_quotes(id,connection_id,payer_id,required_units,expires_at) VALUES(?,?,?,?,?)");
 credit().run("allowed-credit","credit_first","m1",5000,new Date(now+60000).toISOString());
 assert.equal((await handler(post("credit_first","begin",creditQuote.reference),env)).status,409);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM emorva_direct_test_locks").get().n,0);
 assert.ok(!JSON.stringify(quote).includes("ACCT_"));
 assert.equal((await handler(post("direct","begin","wrong"),env)).status,409);
 const initiated=await (await handler(post("direct","begin",quote.reference),env)).json();
 assert.equal(initiated.status,"initialized_test_only");
 if(composed){
  assert.equal(initiated.redirect,"/api/direct-payment-test?preview="+quote.reference);
  assert.equal(JSON.stringify(initiated).includes("checkout.paystack.com"),false);
  const preview=new URL(initiated.redirect,origin);
  assert.equal((await handler(new Request(preview),env)).status,404);
  const html=await handler(new Request(preview,{headers:{cookie:"session=fixture"}}),env);
  assert.equal(html.status,200);assert.match(await html.text(),/No money was charged/);
  assert.equal((await (await handler(post("direct","begin",quote.reference),env)).json()).status,"initialized_test_only");
 }
 assert.equal(initialized.size,1);
 assert.throws(()=>db.prepare("INSERT INTO staged_web_connection_quotes(id,connection_id,payer_id,required_units,expires_at) VALUES(?,?,?,?,?)").run("attempt","direct","m1",5000,new Date(now+60000).toISOString()),/direct payment/);
 const payload={...event,data:{...event.data,reference:quote.reference,paid_at:new Date(now).toISOString(),
  ...(withFee?{amount:619290,requested_amount:600000,fees:19290,channel:"bank_transfer",split:{...split,
    shares:{...split.shares,integration:100000,paystack:19290}}}:{})}};
 const webhook=(body,signed=true,delta=0,secret=k.secret)=>{
  const raw=JSON.stringify(body);const time=Math.floor(now/1000)+delta;
  const h=createHmac("sha512",secret).update(time+".").update(raw).digest("hex");
  return new Request(origin+"/api/direct-payment-test?action=event",{method:"POST",body:raw,
   headers:{"content-length":String(Buffer.byteLength(raw)),"paystack-signature":signed?"t="+time+",v1="+k.kid+":"+h:"bad"}});
 };
 assert.equal((await handler(webhook(payload,false),env)).status,401);
 assert.equal(checked,0);
 assert.deepEqual(await (await handler(webhook(payload),env)).json(),{status:"confirmed_test_only"});
 assert.equal((await (await handler(webhook(payload),env)).json()).status,"replayed");
 const dispute={event:"charge.dispute.create",data:{domain:"test",reference:quote.reference}};
 assert.equal((await (await handler(webhook(dispute),env)).json()).status,"review");
 assert.equal((await (await handler(webhook(payload),env)).json()).status,"review");
 assert.equal(db.prepare("SELECT COUNT(*) n FROM emorva_direct_test_receipts").get().n,1);
 assert.equal(db.prepare("SELECT state FROM introduction_requests WHERE id='direct'").get().state,"pending_payment");
 assert.equal(db.prepare("SELECT completed_at FROM introduction_requests WHERE id='direct'").get().completed_at,null);
 // A second independent, same-agent match exercises the local ₦5,000 receipt path.
 db.prepare("UPDATE referral_credit_members SET agent_id=? WHERE member_id=?").run("agentA","m2");
 const localQuote=await (await handler(post("local"),env)).json();
 assert.deepEqual([localQuote.scope,localQuote.amount],["local",withFee?517767:500000]);
 assert.equal((await (await handler(post("local","begin",localQuote.reference),env)).json()).status,"initialized_test_only");
 const localEvent={event:"charge.success",data:{...payload.data,reference:localQuote.reference,id:46,amount:withFee?517767:500000,
   ...(withFee?{requested_amount:500000,fees:17767,channel:"bank_transfer"}:{}),split:{formula:{type:"flat",subaccounts:[{subaccount_code:first.subaccountCode,share:400000}]},
     shares:{integration:withFee?100000:90000,paystack:withFee?17767:10000,subaccounts:[{subaccount_code:first.subaccountCode,amount:400000}]}}}};
 assert.deepEqual(await (await handler(webhook(localEvent),env)).json(),{status:"confirmed_test_only"});
 assert.equal(db.prepare("SELECT COUNT(*) n FROM emorva_direct_test_receipts").get().n,2);
 // Provider documentation has a nullable refund_reference and string amount.
 const refundQuote=await (await handler(post("refund_first"),env)).json();
 assert.equal((await (await handler(post("refund_first","begin",refundQuote.reference),env)).json()).status,"initialized_test_only");
 const refund=(phase="pending",more={})=>({event:"refund."+phase,data:{status:phase,transaction_reference:refundQuote.reference,refund_reference:null,amount:"10000",currency:"NGN",integration:412829,domain:"test",...more}});
 const noVerify=checked;
 const deliver=(phase,more)=>handler(webhook(refund(phase,more)),env);
 assert.equal((await handler(webhook(refund(),"yes",0,"whsec_other_merchant"),env)).status,401);
 assert.equal((await handler(webhook(refund()),{...env,EMORVA_DIRECT_TEST_WEBHOOK_KEYS:JSON.stringify([{...k,merchantId:"other-merchant"}])})).status,401);
 assert.equal((await handler(webhook(refund()),{...env,EMORVA_DIRECT_TEST_MERCHANT:undefined})).status,404);
 assert.equal((await handler(webhook(refund()),{...env,EMORVA_DIRECT_TEST_PAYSTACK_INTEGRATION_ID:undefined})).status,401);
 assert.equal((await deliver("pending",{domain:"live"})).status,401);
 assert.equal((await deliver("pending",{integration:123456})).status,401);
 for(const more of [{transaction_reference:undefined,refund_reference:refundQuote.reference},{currency:"USD"},{amount:"0"},{amount:"100.90"},{amount:"700000"},{status:"processed"}])
   assert.equal((await deliver("pending",more)).status,400);
 assert.equal(db.prepare("SELECT 1 FROM emorva_direct_test_review WHERE reference=?").get(refundQuote.reference),undefined);
 assert.equal((await (await deliver("pending")).json()).status,"review");
 assert.equal((await (await handler(webhook(refund(),true,1),env)).json()).status,"review");
 assert.equal((await (await deliver("processed",{refund_reference:"r-fixture-00001"})).json()).status,"review");
 assert.equal((await (await deliver("failed")).json()).status,"review");
 assert.equal((await (await deliver("pending")).json()).status,"review");
 assert.equal((await (await handler(webhook({...localEvent,data:{...localEvent.data,reference:refundQuote.reference}}),env)).json()).status,"review");
 assert.equal(checked,noVerify,"Refund-held events must not invoke Verify");
 assert.equal(db.prepare("SELECT COUNT(*) n FROM emorva_direct_test_review WHERE reference=? AND kind='refund'").get(refundQuote.reference).n,1);
 assert.equal(db.prepare("SELECT state FROM introduction_requests WHERE id='refund_first'").get().state,"pending_payment");
 assert.equal(db.prepare("SELECT COUNT(*) n FROM emorva_direct_test_receipts").get().n,2);
 assert.equal((await (await deliver("processed",{transaction_reference:localQuote.reference})).json()).status,"review");
 assert.equal(db.prepare("SELECT state FROM emorva_direct_test_receipt_state WHERE reference=?").get(localQuote.reference).state,"review");
 assert.equal(db.prepare("SELECT COUNT(*) n FROM staged_web_connection_spends").get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM introduction_contact_consents").get().n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM contact_permissions").get().n,0);
});

const bankFee={policy:"paystack_ngn_local_v1",currency:"NGN",channel:"bank_transfer",dashboardPassFees:true,collectionMode:"provider_auto"};
test("direct fee quote preserves flat splits and auto-pass initializes only the base",()=>{
 const feesInput={...input,pricing:{...input.pricing,fee:bankFee}};
 const wide=quoteDirectTest(feesInput);
 assert.equal(wide.amount,619290);
 assert.deepEqual(wide.recipients.map(x=>x.share),[250000,250000]);
 const p=buildPaystackTestInitialize(wide,"buyer@example.test");
 assert.equal(p.amount,600000);
 assert.deepEqual(p.channels,["bank_transfer"]);
 assert.deepEqual(p.split,{type:"flat",bearer_type:"account",subaccounts:[
  {subaccount:first.subaccountCode,share:250000},{subaccount:second.subaccountCode,share:250000}
 ]});
 const local=quoteDirectTest({...feesInput,row:{...row,recipient:{...row.recipient,agent:first}}});
 assert.equal(local.amount,517767);
 assert.equal(local.recipients[0].share,400000);
 const mark=quoteDirectTest({...feesInput,pricing:{...feesInput.pricing,fee:{...bankFee,collectionMode:"app_markup",dashboardPassFees:false}}});
 assert.equal(buildPaystackTestInitialize(mark,"buyer@example.test").amount,619290);
});
test("signed gross, requested base, actual fee and exact split must agree or enter review",()=>{
 const quote=quoteDirectTest({...input,pricing:{...input.pricing,fee:bankFee}});
 const provider={...verify,amount:619290,requested_amount:600000,channel:"bank_transfer",fees:19290};
 const revised={...split,shares:{...split.shares,integration:100000,paystack:19290}};
 const signed={...provider,split:revised};
 const make=(v=provider,s=signed)=>decideDirectTestPayment({quote,row,verify:v,authenticatedEvent:{event:"charge.success",data:s}});
 assert.equal(make().status,"confirm");
 assert.equal(make({...provider,fees:19289}).status,"review");
 assert.equal(make({...provider,requested_amount:619290}).status,"review");
 assert.equal(make({...provider,amount:638868}).status,"review");
 assert.equal(make({...provider,channel:"card"}).status,"review");
 assert.equal(make(provider,{...signed,split:{...revised,shares:{...revised.shares,integration:99999}}}).status,"review");
});
