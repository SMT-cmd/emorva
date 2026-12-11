import assert from "node:assert/strict";
import {test} from "node:test";
import {createScanner} from "../providers/media-scan/index.mjs";

const url="https://scanner.internal/v1/scan";
const env={SCANNER_ENDPOINT:"https://scan.example.test/check",SCANNER_BEARER:"test-only"};
const create=(body=new Uint8Array([1,2,3]),dest=url,headers={})=>new Request(dest,{method:"POST",headers:{"content-type":"image/jpeg",...headers},body});

test("media bridge passes only raw bytes and the declared type to the configured private scanner",async()=>{
 let calls=0;
 const adapter=createScanner(async(target,req)=>{
  calls++;
  assert.equal(target.href,env.SCANNER_ENDPOINT);
  assert.equal(req.redirect,"manual");
  assert.equal(req.signal.aborted,false);
  assert.deepEqual(req.headers,{"content-type":"image/jpeg",authorization:"Bearer test-only"});
  assert.deepEqual(new Uint8Array(await req.body.arrayBuffer()),new Uint8Array([1,2,3]));
  return new Response(null,{status:204});
 });
 assert.equal((await adapter.fetch(create(undefined,url,{"x-member-id":"never forward","cookie":"never forward"}),env)).status,204);
 assert.equal(calls,1);
});
test("screening failures, misconfiguration, non-media and oversize data never become an approval",async()=>{
 let calls=0;
 const adapter=createScanner(async()=>{calls++;return new Response(null,{status:204});});
 assert.equal((await adapter.fetch(create(undefined,"https://public.example.test/v1/scan"),env)).status,404);
 assert.equal((await adapter.fetch(create(undefined,url,{"content-type":"text/html"}),env)).status,422);
 assert.equal((await adapter.fetch(create(new Uint8Array(15*1024*1024+1)),env)).status,422);
 assert.equal((await adapter.fetch(create(),{...env,SCANNER_ENDPOINT:"http://scan.example.test/check"})).status,503);
 assert.equal((await adapter.fetch(create(),{SCANNER_ENDPOINT:env.SCANNER_ENDPOINT})).status,503);
 assert.equal(calls,0);
 for(const [upstream,status] of [[200,503],[202,503],[302,503],[403,503],[422,422],[429,503],[502,503]]){
  assert.equal((await createScanner(async()=>new Response(null,{status:upstream})).fetch(create(),env)).status,status);
 }
 assert.equal((await createScanner(async()=>{throw new DOMException("Timeout","TimeoutError");}).fetch(create(),env)).status,503);
});


test("optional Access credentials use the dedicated outbound headers and are required as a pair",async()=>{
 let calls=0;
 const ids={SCANNER_ACCESS_CLIENT_ID:"synthetic-client",SCANNER_ACCESS_CLIENT_SECRET:"synthetic-access-secret"};
 const adapter=createScanner(async(_target,req)=>{
  calls++;
  assert.equal(req.headers["CF-Access-Client-Id"],ids.SCANNER_ACCESS_CLIENT_ID);
  assert.equal(req.headers["CF-Access-Client-Secret"],ids.SCANNER_ACCESS_CLIENT_SECRET);
  assert.equal(req.headers.authorization,"Bearer test-only");
  return new Response(null,{status:204});
 });
 assert.equal((await adapter.fetch(create(),{...env,SCANNER_ACCESS_CLIENT_ID:ids.SCANNER_ACCESS_CLIENT_ID})).status,503);
 assert.equal((await adapter.fetch(create(),{...env,...ids})).status,204);
 assert.equal(calls,1);
});
