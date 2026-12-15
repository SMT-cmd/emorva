// Non-deployable synthetic HTTP application: no Pages entrypoint, automatic
// environment mapping, live auth/transport connector, or browser script.
import {createAgentStockPurchaseTestRail} from "./agent-stock-purchase-test-rail.js";
export const stockTestOrigin="https://emorva-stock-fixture.invalid";
export const stockTestTenant="emorva-stock-fixture-v1";
const pathname="/agent/stock", eventPath="/internal/stock-test-event";
const dashboardPath="/app/credits#agent-workspace";
const mode="isolated-synthetic-stock-v1";
const id=v=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,100}$/.test(v);
const ref=v=>typeof v==="string"&&/^stk-test-[A-Za-z0-9.=\-]{16,70}$/.test(v);
const enc=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const count=v=>new Intl.NumberFormat("en-NG").format(v);
const money=v=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(v/100);
const headers={"cache-control":"no-store","vary":"Cookie","referrer-policy":"no-referrer",
 "x-content-type-options":"nosniff","x-robots-tag":"noindex, nofollow",
 "content-security-policy":"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const json=(body,status)=>Response.json(body,{status,headers});
const hidden=(name,value)=>`<input type="hidden" name="${enc(name)}" value="${enc(value)}">`;
const form=(children)=>`<form method="post" action="${pathname}">${children}</form>`;
const page=(body,status=200)=>new Response(`<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Agent stock test</title><main><h1>Agent credit stock</h1><p>Private test. No real charges.</p>${body}<p><a href="${dashboardPath}">Back to the agent dashboard</a></p></main></html>`,
 {status,headers:{...headers,"content-type":"text/html; charset=utf-8"}});
const bad=(text,status=400)=>page(`<p role="alert">${enc(text)}</p><p><a href="${pathname}">Back to agent stock</a></p>`,status);
const notFound=()=>new Response("Not found.",{status:404,headers});
const quoteView=(q)=>{
 const details=`<dl><dt>Credits</dt><dd>${count(q.units)}</dd><dt>Pack price</dt><dd>${money(q.pricing.baseKobo)}</dd><dt>Processing fee</dt><dd>${money(q.pricing.processingFeeKobo)}</dd><dt>Total</dt><dd>${money(q.pricing.totalKobo)}</dd><dt>Reference</dt><dd><code>${enc(q.reference)}</code></dd></dl>`;
 return details;
};
async function readBounded(req,max) {
 const reader=req.body?.getReader();if(!reader)return null;
 const data=new Uint8Array(max);let size=0;
 try {
  for(;;) {
   const {done,value}=await reader.read();if(done)break;
   if(size+value.length>max){await reader.cancel();return null}
   data.set(value,size);size+=value.length;
  }
  return size?data.slice(0,size):null;
 } finally {reader.releaseLock()}
}

// server-only injections: session resolves an authenticated member of this
// fixture tenant; authenticate handles a signed MOCK event; lookup checks a
// distinct synthetic record; initialize exclusively targets synthetic company.
export function createAgentStockPurchaseTestHttp({
 enabled=false,origin,tenant,db,founder,session,authenticate,lookup,initialize,clock,
 referenceFactory,feeConfig
}={}) {
 const configOk=enabled===true&&origin===stockTestOrigin&&tenant===stockTestTenant&&id(founder)&&
  typeof db?.prepare==="function"&&[session,authenticate,lookup,initialize,clock,referenceFactory].every(f=>typeof f==="function");
 const stmt=(sql,...args)=>db.prepare(sql).bind(...args);
 const customer=memberId=>stmt(`SELECT c.customer FROM agent_stock_test_customer c
  JOIN website_verified_credit_agents a ON a.agent_id=c.member_id
  JOIN members m ON m.id=c.member_id AND m.status='active' AND m.adult_assurance_status='passed'
  WHERE c.member_id=? AND c.tenant=?`,memberId,tenant).first();
 let railPromise;
 async function hw() {
  if(!railPromise)railPromise=createAgentStockPurchaseTestRail({
    enabled:true,mode,db,founder,merchant:tenant,authenticate,lookup,clock,referenceFactory,feeConfig});
  return railPromise;
 }
 async function formInput(request) {
  if(request.headers.get("content-type")?.split(";")[0]!=="application/x-www-form-urlencoded")return null;
  const raw=await readBounded(request,768);if(!raw)return null;
  const p=new URLSearchParams(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  if(new Set(p.keys()).size!==[...p.keys()].length)return null;
  const action=p.get("action");
  const allowed={quote:["packs"],start:["reference"],manual_quote:["agent","packs"],manual_confirm:["reference"]}[action];
  if(!Array.isArray(allowed)||allowed.length!==[...p.keys()].length-1||!allowed.every(k=>p.has(k)))return null;
  return Object.fromEntries(p);
 }
 return async request=>{
  const u=new URL(request.url);
  if(!configOk||u.origin!==origin||u.search||request.headers.has("authorization")||
   (u.pathname!==pathname&&u.pathname!==eventPath)||
   (u.pathname===eventPath?request.method!=="POST":!["GET","HEAD","POST"].includes(request.method)))return notFound();
  try {
   if(u.pathname===eventPath) {
    const raw=await readBounded(request,16_384);if(!raw)return json({state:"rejected"},400);
    // Event adapter must check signature on original bytes. Never accept user
    // authorization or state from browser-supplied JSON.
    const proof=await authenticate({raw,signature:request.headers.get("x-emorva-stock-fixture-signature")});
    if(!ref(proof?.reference))return json({state:"rejected"},401);
    const attempt=await stmt(`SELECT a.initialized,q.agent_id,q.customer FROM agent_stock_test_attempt a
     JOIN agent_stock_test_quote q ON q.ref=a.ref WHERE a.ref=? AND q.merchant=? AND q.purpose='purchase'`,
     proof.reference,tenant).first();
    if(attempt?.initialized!==1||(await customer(attempt.agent_id))?.customer!==attempt.customer)return json({state:"rejected"},409);
    // The scope, fee, customer and capture must still be verified by the rail.
    const rail=await createAgentStockPurchaseTestRail({enabled:true,mode,db,founder,merchant:tenant,
     authenticate:async()=>proof,lookup,clock,referenceFactory,feeConfig});
    const result=await rail.accept(null);
    return json(result,result.state==="rejected"?409:200);
   }
   if(request.method==="POST"&&request.headers.get("origin")!==origin)return bad("Open the private agent workspace first.",403);
   const actor=await session(request,{tenant});
   if(actor?.tenant!==tenant||!id(actor?.memberId))return bad("Sign in to the private test workspace.",401);
   const member=await stmt("SELECT status,adult_assurance_status AS assurance FROM members WHERE id=?",actor.memberId).first();
   if(member?.status!=="active"||member.assurance!=="passed")return bad("An eligible test account is required.",403);
   const founderMode=actor.memberId===founder && !!(await stmt("SELECT member_id FROM staged_founder_roles WHERE member_id=?",founder).first());
   const c=await customer(actor.memberId);
   if(!founderMode&&!c)return bad("An approved test agent account is required.",403);
   const pack=`<label>Number of ₦10,000 packs <input name="packs" type="number" min="1" max="20" value="1" required></label>`;
   const rail=await hw();
   if(request.method==="HEAD"){
    // Only an eligible ordinary agent gets the capability. Confirm relevant
    // fixture storage exists before offering a link, without touching stock.
    if(founderMode||!c)return new Response(null,{status:404,headers});
    await stmt("SELECT ref FROM agent_stock_test_attempt LIMIT 0").all();
    await stmt("SELECT available FROM website_agent_lot_stock LIMIT 0").all();
    return new Response(null,{status:204,headers:{...headers,"x-emorva-stock-fixture":"agent-stock-synthetic-v1"}});
   }
   if(request.method==="GET"){
    if(founderMode) {
     const candidates=await stmt(`SELECT a.agent_id,a.display_name FROM website_verified_credit_agents a
        JOIN agent_stock_test_customer c ON c.member_id=a.agent_id AND c.tenant=?
        JOIN members m ON m.id=a.agent_id AND m.status='active' AND m.adult_assurance_status='passed'
        WHERE a.agent_id<>? ORDER BY a.display_name LIMIT 30`,tenant,founder).all();
     const options=candidates.results.map(x=>`<option value="${enc(x.agent_id)}">${enc(x.display_name)}</option>`).join("");
     return page(`<h2>Founder manual proof</h2><p>Prepare a stock quote, then verify its exact test payment reference.</p>${
      options?form(hidden("action","manual_quote")+ `<label>Agent <select name="agent" required>${options}</select></label>`+pack+'<button>Prepare test quote</button>'):"<p>No eligible test agents.</p>"}${
      form(hidden("action","manual_confirm")+'<label>Verified test reference <input name="reference" required maxlength="79"></label><button>Verify test payment</button>')}`);
    }
    const available=await stmt("SELECT COALESCE(SUM(available),0) AS n FROM website_agent_lot_stock WHERE agent_id=?",actor.memberId).first();
    return page(`<h2>Available stock: ${count(available.n)} credits</h2><p>₦10,000 buys 50,000 credits. Processing fees are added separately.</p>${
     form(hidden("action","quote")+pack+'<button>Buy credits</button>')}`);
   }
   const body=await formInput(request);if(!body)return bad("Check the test purchase details.");
   const isManual=body.action.startsWith("manual_");
   if(isManual!==founderMode)return bad("This action is not available for your test role.",403);
   if(body.action==="quote"||body.action==="manual_quote"){
    if(!/^(?:[1-9]|1[0-9]|20)$/.test(body.packs))return bad("Choose 1 to 20 test packs.");
    let target=null;
    if(isManual){
     const t=id(body.agent)&&await customer(body.agent);
     if(!t||body.agent===founder)return bad("Choose an approved test agent.");
     target={memberId:body.agent,customerCode:t.customer};
    }
    const q=await rail.quote({memberId:actor.memberId,customerCode:c?.customer},Number(body.packs)*1_000_000,target);
    return page(`<h2>Review test quote</h2>${quoteView(q)}${
     form(hidden("action",isManual?"manual_confirm":"start")+hidden("reference",q.reference)+
      (isManual?"<button>Verify test payment</button>":"<button>Start synthetic checkout</button>"))}`);
   }
   if(!ref(body.reference))return bad("Enter a valid test reference.");
   if(body.action==="manual_confirm"){
    const quote=await stmt("SELECT agent_id,customer FROM agent_stock_test_quote WHERE ref=? AND merchant=? AND purpose='founder_manual'",body.reference,tenant).first();
    if(!quote||(await customer(quote.agent_id))?.customer!==quote.customer)
     return bad("No exact verified test payment was found. No stock was added.",409);
    const result=await rail.confirmManual({memberId:actor.memberId},body.reference);
    if(result.state==="rejected")return bad("No exact verified test payment was found. No stock was added.",409);
    return page(`<p role="status">${count(result.units)} credits ${result.state==="recorded"?"added to test inventory":"were already recorded"}.</p><a href="${pathname}">Back to agent stock</a>`);
   }
   const q=await stmt(`SELECT * FROM agent_stock_test_quote WHERE ref=? AND agent_id=? AND actor_id=?
      AND merchant=? AND purpose='purchase' AND customer=?`,body.reference,actor.memberId,actor.memberId,tenant,c.customer).first();
   if(!q||clock()>q.expires_ms)return bad("This test quote is unavailable or has expired.",409);
   const claim=await stmt("INSERT INTO agent_stock_test_attempt(ref) VALUES(?) ON CONFLICT DO NOTHING",q.ref).run();
   if(claim.meta.changes===1){
    // Exactly one injected synthetic initialization after durable claim; no
    // recipient, split, external URL or automatic retry on ambiguous response.
    const a=await initialize(Object.freeze({reference:q.ref,merchant:tenant,domain:"test",purpose:"agent_stock",
     customerCode:q.customer,currency:q.currency,channel:q.channel,amountKobo:q.init_kobo}));
    if(a?.reference!==q.ref||a?.merchant!==tenant||a?.domain!=="test"||a?.purpose!=="agent_stock")
     return bad("Synthetic initialization unconfirmed; no automatic retry or stock change.",503);
    await stmt("UPDATE agent_stock_test_attempt SET initialized=1 WHERE ref=? AND initialized=0",q.ref).run();
   }
   const state=await stmt("SELECT initialized FROM agent_stock_test_attempt WHERE ref=?",q.ref).first();
   if(state?.initialized!==1)return bad("Synthetic initialization unconfirmed; no automatic retry or stock change.",503);
   const receipt=await stmt("SELECT ref FROM agent_stock_test_receipt WHERE ref=?",q.ref).first();
   return page(`<p role="status">${receipt?"This test payment is already verified.":"Waiting for verified test payment. Credits are not added yet."}</p><a href="${pathname}">Refresh agent stock</a>`);
  } catch {return bad("The private test workspace is unavailable.",503)}
 };
}
