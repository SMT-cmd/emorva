// Deliberately not exposed by Cloudflare Pages. Synthetic data, loopback only.
import http from "node:http";
import {readFileSync} from "node:fs";
import {boot,prepare,person} from "../../tests/helpers/website-fixture.js";
import {emailCookie,emailSession} from "../../functions/_lib/email-signin.js";
import {onRequestGet as assuranceGet} from "../../functions/api/age-assurance.js";
import {onRequestPost as declarationPost} from "../../functions/api/age-declaration.js";

import {createWebsitePaidFlow} from "../../functions/_lib/website-paid-flow.js";
import {agentWorkspaceSql} from "../../functions/_lib/agent-workspace.js";
import {websiteBalanceSql} from "../../functions/_lib/web-credit-recovery.js";

async function onboardingProbe(run,flag){
 const env={...run.env,AGE_ASSURANCE_ENABLED:flag,EMAIL_SIGNIN_ENABLED:"true",
  EMORVA_AUTH_URL:"https://fixture.supabase.co",EMORVA_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture"};
 for(const f of ["staged/email-web-session.sql","staged/member-age-declaration.sql"]){
  run.raw.exec(readFileSync(new URL("../../database/"+f,import.meta.url),"utf8"));
 }
 const id=crypto.randomUUID();
 const cookie=emailCookie(await emailSession(env,{id,email_confirmed_at:"2026-01-01"},{enroll:true})).split(";")[0];
 const origin="https://emorva.example",headers={cookie,origin,"content-type":"application/json"};
 const mode=await assuranceGet({env,request:new Request(origin+"/api/age-assurance",{headers})});
 const declaration=await declarationPost({env,request:new Request(origin+"/api/age-declaration",{
  method:"POST",headers,body:JSON.stringify({age:27,confirmed:true}),
 })});
 const member=run.raw.prepare("SELECT adult_assurance_status FROM members WHERE id=?").get("email:"+id);
 return {setting:flag,providerConfigured:false,mode:await mode.json(),declarationStatus:declaration.status,
  declaration:await declaration.json(),accountAgeStatus:member?.adult_assurance_status};
}

const port=Number(process.env.PORT||18273);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error("Invalid lab port");
const base="http://127.0.0.1:"+port;
const html=readFileSync(new URL("index.html",import.meta.url));
const rounds=new Map();
function reply(res,status,data){
 res.writeHead(status,{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"});
 res.end(JSON.stringify(data));
}
function state(run,message){return {phase:run.phase,message,requestId:run.requestId??null,quotes:run.quotes??null,receipts:run.receipts??null};}
const server=http.createServer(async(req,res)=>{
 try{
  if(req.headers.host!=="127.0.0.1:"+port)return reply(res,403,{error:"Use this lab locally."});
  if(req.method==="GET"&&req.url==="/"){
   res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"});
   return res.end(html);
  }
  if(req.method!=="POST"||req.headers.origin!==base)return reply(res,404,{error:"Not found."});
  if(new URL(req.url,base).pathname==="/api/new"){
   const t=Date.now();
   for(const [id,v] of rounds)if(v.deadline<t){v.raw.close();rounds.delete(id);}
   if(rounds.size>=30)return reply(res,429,{error:"Too many open labs. Close an old lab before retrying."});
   const id=crypto.randomUUID(), fresh={...boot(),phase:0,deadline:t+30*60*1000};
   Object.assign(fresh.env,{WEBSITE_TWO_PAYER_CHECKOUT_ENABLED:"true",MEMBER_BLOCKING_GUARDS_REQUIRED:"true",FREE_AVAILABILITY_ENABLED:"true"});
   fresh.flow=createWebsitePaidFlow(fresh.env);
   const flag=new URL(req.url,base).searchParams.get("age")??"true";
   if(flag!=="false"&&flag!=="true"){fresh.raw.close();return reply(res,400,{error:"Choose true or false."});}
   let onboarding;
   try{
    onboarding=await onboardingProbe(fresh,flag);
    fresh.raw.exec(readFileSync(new URL("../../database/staged/free-availability.sql",import.meta.url),"utf8"));
    await prepare(fresh.raw,fresh.flow);
    const {referral_code}=fresh.raw.prepare("SELECT referral_code FROM referral_credit_agents WHERE agent_id='agent'").get();
    fresh.raw.prepare(agentWorkspaceSql.chooseAgent).run("tunde",referral_code);
   }catch(error){fresh.raw.close();throw error;}
   rounds.set(id,fresh);
   return reply(res,200,{runId:id,onboarding,...state(fresh,"Age setting tested on a fictional signup. The next steps use two separately pre-verified test profiles to demonstrate a complete connection.")});
  }
  if(req.url!=="/api/step")return reply(res,404,{error:"Not found."});
  let raw="";
  for await(const chunk of req){raw+=chunk;if(raw.length>1000)return reply(res,413,{error:"Request is too large."});}
  let body;try{body=JSON.parse(raw);}catch{return reply(res,400,{error:"Invalid lab action."});}
  const run=rounds.get(body.runId);
  if(!run||run.deadline<Date.now())return reply(res,404,{error:"Start a new test run."});
  if(run.busy||body.phase!==run.phase)return reply(res,409,{error:"This test step has already changed."});
  run.busy=true;
  try{
   const A=person("ada"),B=person("tunde"),f=run.flow;let message, extra={};
   const getQuotes=async()=>({finder:await f.quote(A,run.requestId),availableMember:await f.quote(B,run.requestId)});
   const balances=()=>[A,B].map(p=>Number(run.raw.prepare(websiteBalanceSql).get(p.memberId).balance));
   switch(run.phase){
    case 0:{
     const results=await f.discover(A,{state:"Ogun State",intent:"fwb"});
     extra.results=results;
     message=results.length?"Ada found Tunde’s approved preview in Ogun State. Browsing did not create a request.":"No profiles are available.";
     if(!results.length)throw Error(message);
     break;
    }
    case 1:{
     const result=await f.request(A,{recipientId:"tunde",intent:"fwb"});run.requestId=result.id;
     message="Ada sent interest. Tunde has a privacy-safe Telegram notification in the test queue. No credits used.";
     break;
    }
    case 2:
     await f.decide(B,run.requestId,"accept");
     message="Tunde accepted. Both agree; the connection is awaiting payment.";
     break;
    case 3:
     await f.contactConsent(A,run.requestId,"+12025550104");await f.contactConsent(B,run.requestId,"+12025550103");
     run.quotes=await getQuotes();
     extra.contactBeforePayment=await f.getContact(A,run.requestId);
     message="Ada’s fee is 5,000 test credits and Tunde’s is 4,000. Contacts stay locked.";
     break;
    case 4:{
     const alloc=run.raw.prepare("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES (?,'lot','agent',?,?,?)");
     alloc.run("lab-fund-finder","ada","LAB-SALE-FINDER",6500);
     alloc.run("lab-fund-available","tunde","LAB-SALE-AVAILABLE",5000);
     run.quotes=await getQuotes();
     message="The demo agent added test credits to both website wallets. No money moved.";
     break;
    }
    case 5:{
     const first=await f.settle(A,{connectionId:run.requestId,quoteId:run.quotes.finder.quoteId});
     extra.checkoutState=first.state;
     extra.balances=balances();
     message="Ada confirmed. Both wallets stay unchanged while she waits for Tunde.";
     break;
    }
    case 6:{
     const paid=await f.settle(B,{connectionId:run.requestId,quoteId:run.quotes.availableMember.quoteId});
     const finder=await f.settle(A,{connectionId:run.requestId,quoteId:run.quotes.finder.quoteId});
     run.receipts={finder:finder.receipt,availableMember:paid.receipt};
     extra.checkoutState=paid.state;
     extra.replayedFinder=finder.replayed;
     extra.replay=await f.settle(B,{connectionId:run.requestId,quoteId:run.quotes.availableMember.quoteId});
     extra.balances=balances();
     message="Both test charges settled together. Each member got a separate receipt. No money moved.";
     break;
    }
    case 7:
     extra.contact=await f.getContact(A,run.requestId);
     message="Ada can see Tunde’s fictional contact now that payment and both permissions are recorded.";
     break;
    case 8:
     await f.contactConsent(B,run.requestId,null);
     extra.afterWithdrawal=await f.getContact(A,run.requestId);
     message="Tunde withdrew permission. The website no longer returns the contact.";
     break;
    default:return reply(res,409,{error:"Test complete. You can reset and run again."});
   }
   run.phase++;
   return reply(res,200,{...state(run,message),...extra});
  }finally{run.busy=false;}
 }catch(e){return reply(res,e.status||500,{error:e.status?e.message:"The test step did not complete."});}
});
server.listen(port,"127.0.0.1",()=>console.log("Emorva local paid-flow test: "+base));
