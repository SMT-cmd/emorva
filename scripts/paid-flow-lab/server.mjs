// Deliberately not exposed by Cloudflare Pages. Synthetic data, loopback only.
import http from "node:http";
import {readFileSync} from "node:fs";
import {boot,prepare,person} from "../../tests/helpers/website-fixture.js";
import {emailCookie,emailSession} from "../../functions/_lib/email-signin.js";
import {onRequestGet as assuranceGet} from "../../functions/api/age-assurance.js";
import {onRequestPost as declarationPost} from "../../functions/api/age-declaration.js";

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
function state(run,message){return {phase:run.phase,message,requestId:run.requestId??null,quote:run.quote??null,receipt:run.receipt??null};}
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
   const flag=new URL(req.url,base).searchParams.get("age")??"true";
   if(flag!=="false"&&flag!=="true"){fresh.raw.close();return reply(res,400,{error:"Choose true or false."});}
   let onboarding;
   try{
    onboarding=await onboardingProbe(fresh,flag);
    await prepare(fresh.raw,fresh.flow);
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
     run.quote=await f.quote(A,run.requestId);
     extra.contactBeforePayment=await f.getContact(A,run.requestId);
     message="Both opted in to contact sharing. Ada still needs the quoted credits. The contact remains locked.";
     break;
    case 4:
     run.raw.exec("INSERT INTO referral_credit_allocations(id,lot_id,agent_id,recipient_id,sale_reference,units) VALUES ('lab-fund','lot','agent','ada','LAB-SALE',6500)");
     run.quote=await f.quote(A,run.requestId);
     message="The demo agent added 6,500 test credits to Ada’s website wallet. No money moved.";
     break;
    case 5:{
     const paid=await f.settle(A,{connectionId:run.requestId,quoteId:run.quote.quoteId});
     run.receipt=paid.receipt;
     extra.replay=await f.settle(A,{connectionId:run.requestId,quoteId:run.quote.quoteId});
     message="One 5,000-credit test payment completed. Retrying returned the same receipt.";
     break;
    }
    case 6:
     extra.contact=await f.getContact(A,run.requestId);
     message="Ada can see Tunde’s fictional contact now that payment and both permissions are recorded.";
     break;
    case 7:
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
