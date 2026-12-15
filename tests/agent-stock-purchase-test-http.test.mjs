import assert from "node:assert/strict";
import test from "node:test";
import {createServer} from "node:http";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {createAgentStockPurchaseTestHttp as create,stockTestOrigin as origin,stockTestTenant as tenant} from "../functions/_lib/agent-stock-purchase-test-http.js";
import {NGN_LOCAL_FEE_POLICY} from "../functions/_lib/paystack-ngn-fee.js";

const exact=process.env.EMORVA_EXACT_SOURCE;
if(!exact)throw new Error("Set EMORVA_EXACT_SOURCE to the exact reviewed repository checkout");
const get=file=>readFileSync(exact+"/"+file,"utf8");
const now=1_797_592_000_000, path="/agent/stock";
function harness(){
 const sql=new DatabaseSync(":memory:");
 for(const file of ["database/schema.sql","database/staged/agent-credit-ledger.sql","database/staged/agent-applications.sql"])sql.exec(get(file));
 const view=get("database/staged/website-topups.sql");
 for(const n of ["website_verified_credit_agents","website_agent_lot_stock"]) sql.exec(view.match(new RegExp("CREATE VIEW IF NOT EXISTS "+n+" AS[\\s\\S]*?;"))[0]);
 for(const name of ["agent-stock-purchase-test.sql","agent-stock-purchase-http-test.sql"]) sql.exec(readFileSync(new URL("./fixtures/"+name,import.meta.url),"utf8"));
 sql.exec(`INSERT INTO members(id,status,adult_assurance_status) VALUES
 ('f','active','passed'),('a','active','passed'),('b','active','passed'),('outsider','active','passed');
 INSERT INTO staged_founder_roles(member_id) VALUES('f');
 INSERT INTO staged_agent_applications(member_id,display_name) VALUES('a','Agent <A>'),('b','Agent B');
 UPDATE staged_agent_applications SET state='approved',decided_by='f',decided_at='fixture',referral_code='named-stock-agent-'||member_id||'000' WHERE member_id IN ('a','b');
 INSERT INTO agent_stock_test_customer VALUES('a','CIA','emorva-stock-fixture-v1'),('b','CIB','emorva-stock-fixture-v1');`);
 const db={prepare(query){const s=sql.prepare(query);return{bind(...args){return{
  first:async()=>s.get(...args)??null,all:async()=>({results:s.all(...args)}),run:async()=>({meta:s.run(...args)})}}};}};
 const captures=new Map(), attempts=[];let index=0;
 const cookie=who=>"fixture-session="+(["a","b","f","outsider"].includes(who)?who+"-issued-cookie":"none");
 const config={enabled:true,origin,tenant,db,founder:"f",clock:()=>now,
  referenceFactory:()=>"stk-test-agent-stock-fixture-"+String(++index).padStart(9,"0"),
  feeConfig:{policy:NGN_LOCAL_FEE_POLICY,currency:"NGN",channel:"bank_transfer",collectionMode:"app_markup",dashboardPassFees:false},
  session:async(req,expected)=>{
   assert.equal(expected.tenant,tenant);
   for(const role of ["a","b","f","outsider"])if(req.headers.get("cookie")===cookie(role))return {memberId:role,tenant};
   return null;
  },
  authenticate:async({raw,signature})=>signature==="fixture-valid"?JSON.parse(new TextDecoder().decode(raw)):null,
  lookup:async({reference,merchant,domain})=>merchant===tenant&&domain==="test"?captures.get(reference):null,
  initialize:async a=>{attempts.push(a);return {...a}}};
 const call=(host=origin,h=create(config))=> (who,form,extra={})=>h(new Request(host+path,{
  method:form?"POST":"GET",headers:{cookie:cookie(who),...(form?{origin:host}:{}),...extra},
  ...(form?{body:form instanceof URLSearchParams?form:new URLSearchParams(form)}:{})}));
 const sign=(handler,p,signature="fixture-valid")=>handler(new Request(origin+"/internal/stock-test-event",{method:"POST",
  headers:{"x-emorva-stock-fixture-signature":signature},body:JSON.stringify(p)}));
 const proof=(r,id=123)=>{
  const q=sql.prepare("SELECT * FROM agent_stock_test_quote WHERE ref=?").get(r);
  return {id,reference:r,merchant:tenant,purpose:"agent_stock",domain:"test",currency:"NGN",
   status:"success",channel:"bank_transfer",customerCode:q.customer,amount:q.total_kobo,
   fees:q.fee_kobo,requested_amount:q.init_kobo,paidMs:now};
 };
 const available=(i)=>sql.prepare("SELECT COALESCE(SUM(available),0) n FROM website_agent_lot_stock WHERE agent_id=?").get(i).n;
 return {sql,captures,attempts,config,call,sign,proof,available,cookie};
}
const quoted=async r=>{
 assert.equal(r.status,200);
 const body=await r.text();
 assert.match(body,/Review test quote/);
 return {body,ref:body.match(/<code>(stk-test-[\w.-]+)<\/code>/)?.[1]};
};

test("dashboard default closed, exact hostname and tenant, authenticated role and origin-only POST",async()=>{
 const h=harness(), c=h.call();
 assert.equal((await h.call(origin,create({...h.config,enabled:false}))("a")).status,404);
 assert.equal((await h.call(origin,create({...h.config,tenant:"other"}))("a")).status,404);
 assert.equal((await h.call("https://emorva.pages.dev")("a")).status,404);
 assert.equal((await c("nobody")).status,401);
 assert.equal((await c("outsider")).status,403);
 assert.equal((await c("a",{action:"quote",packs:"1"},{origin:"https://else.invalid"})).status,403);
 assert.equal((await c("a",{action:"quote",packs:"1",merchant:"wrong"})).status,400);
 assert.equal((await c("a",new URLSearchParams("action=quote&packs=1&packs=2"))).status,400);
 assert.equal((await c("a",{action:"quote",packs:"0"})).status,400);
 assert.equal((await c("a",{action:"manual_quote",agent:"b",packs:"1"})).status,403);
 const r=await c("a");
 assert.equal(r.headers.get("cache-control"),"no-store");assert.match(r.headers.get("content-security-policy"),/default-src 'none'/);
 assert.match(await r.text(),/Available stock: 0 credits[\s\S]*50,000 credits[\s\S]*Buy credits/);
});
test("real localhost wire response, one mock company-only initialize, independent proof, no cross-agent or replay issuance",async t=>{
 const h=harness(),handler=create(h.config), c=h.call(origin,handler);
 const server=createServer(async(req,res)=>{
  // Bridge ephemeral loopback transport into the exact synthetic identity.
  // The injected origin is a fixture, never derived from arbitrary Host input.
  try{
   const chunks=[];for await(const c of req)chunks.push(c);
   const out=await handler(new Request(origin+req.url,{method:req.method,headers:req.headers,
    ...(req.method==="POST"?{body:Buffer.concat(chunks)}:{})}));
   res.writeHead(out.status,Object.fromEntries(out.headers));res.end(Buffer.from(await out.arrayBuffer()));
  }catch{res.writeHead(500);res.end()}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const local="http://127.0.0.1:"+server.address().port;
 const quote=await quoted(await fetch(local+path,{method:"POST",headers:{cookie:h.cookie("a"),origin},
   body:new URLSearchParams({action:"quote",packs:"1"})}));
 assert.match(quote.body,/50,000/);assert.match(quote.body,/Processing fee/);assert.match(quote.body,/Total/);
 const p=h.proof(quote.ref);
 assert.equal((await h.sign(handler,p)).status,409);
 assert.equal((await c("b",{action:"start",reference:quote.ref})).status,409);
 const pending=await c("a",{action:"start",reference:quote.ref});
 assert.match(await pending.text(),/Credits are not added yet/);
 assert.equal(h.attempts.length,1);assert.equal(h.attempts[0].amountKobo,1025381);
 for(const k of ["split","recipients","subaccount","webhook","url"])assert.equal(k in h.attempts[0],false);
 assert.equal((await c("a",{action:"start",reference:quote.ref})).status,200);assert.equal(h.attempts.length,1);
 assert.equal((await h.sign(handler,p,"fixture-invalid")).status,401);
 assert.equal((await h.sign(handler,p)).status,409);
 assert.equal(h.available("a"),0);
 h.captures.set(quote.ref,p);
 assert.deepEqual(await (await h.sign(handler,p)).json(),{state:"recorded",units:50000});
 assert.deepEqual(await (await h.sign(handler,p)).json(),{state:"already_recorded",units:50000});
 const dashboard=await fetch(local+path,{headers:{cookie:h.cookie("a")}});
 assert.match(await dashboard.text(),/Available stock: 50,000 credits/);
 assert.equal(h.available("b"),0);
});
test("ambiguous init cannot be retried, and Founder proof checks original reference and verified capture",async()=>{
 const h=harness(),handler=create({...h.config,initialize:async x=>{h.attempts.push(x);return null}}),c=h.call(origin,handler);
 const agent=await quoted(await c("a",{action:"quote",packs:"1"}));
 assert.equal((await c("a",{action:"start",reference:agent.ref})).status,503);
 assert.equal((await c("a",{action:"start",reference:agent.ref})).status,503);
 assert.equal(h.attempts.length,1);assert.equal(h.available("a"),0);
 const founder=await c("f");
 assert.match(await founder.text(),/Founder manual proof[\s\S]*Agent &lt;A&gt;/);
 const manual=await quoted(await c("f",{action:"manual_quote",agent:"a",packs:"2"}));
 assert.equal((await c("f",{action:"manual_confirm",reference:manual.ref})).status,409);
 const p=h.proof(manual.ref);h.captures.set(manual.ref,p);
 assert.equal((await h.sign(handler,p)).status,409);
 assert.equal((await c("a",{action:"manual_confirm",reference:manual.ref})).status,403);
 assert.match(await (await c("f",{action:"manual_confirm",reference:manual.ref})).text(),/100,000 credits added/);
 assert.match(await (await c("f",{action:"manual_confirm",reference:manual.ref})).text(),/were already recorded/);
 assert.equal(h.available("a"),100000);
 assert.equal(h.sql.prepare("SELECT actor_id FROM agent_stock_test_receipt").get().actor_id,"f");
});

test("authenticated native dashboard handshake stays hidden for public origins, Founder, unavailable storage and ordinary members",async()=>{
 const h=harness(), app=create(h.config);
 const head=(who,host=origin,handler=app)=>handler(new Request(host+path,{method:"HEAD",headers:{cookie:h.cookie(who)}}));
 const off=create({...h.config,enabled:false});
 for(const [member,host,handler,status] of [
  ["a",origin,app,204],["a","https://emorva.pages.dev",app,404],["a",origin,off,404],
  ["f",origin,app,404],["outsider",origin,app,403],["nobody",origin,app,401]
 ]) {
  const r=await head(member,host,handler);
  assert.equal(r.status,status);assert.equal(r.headers.get("x-emorva-stock-fixture"),status===204?"agent-stock-synthetic-v1":null);
 }
 assert.equal(h.available("a"),0);assert.equal(h.attempts.length,0);
 const page=await h.call()("a");
 assert.match(await page.text(),/<a href="\/app\/credits#agent-workspace">Back to the agent dashboard<\/a>/);
 h.sql.exec("DROP TABLE agent_stock_test_attempt");
 assert.equal((await head("a")).status,503);
});
