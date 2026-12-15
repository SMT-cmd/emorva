import assert from "node:assert/strict";
import test from "node:test";
import {agentStockFixtureOrigin,agentStockFixturePath,canOpenAgentStockFixture} from "../src/agent-stock-purchase-fixture";

const marker={"x-emorva-stock-fixture":"agent-stock-synthetic-v1"};
const ready=()=>new Response(null,{status:204,headers:marker});

test("Buy credits never attempts a live, candidate, loopback, spoofed, or non-HTTPS request",async()=>{
 const forbidden:typeof fetch=async()=>assert.fail("must not call fetch");
 for(const origin of ["https://emorva.pages.dev","https://test.emorva.pages.dev","https://emorva.afrinethub.com.ng",
  "http://localhost:5173","https://emorva-stock-fixture.invalid.attack.test","http://emorva-stock-fixture.invalid",
  "https://emorva-stock-fixture.invalid:8443"])
  assert.equal(await canOpenAgentStockFixture(origin,forbidden),false);
});

test("Buy credits requires the exact private capability; no redirect, stale, anonymous, generic or unbound response",async()=>{
 let count=0;
 const fetcher:typeof fetch=async(input,init)=>{
  count++;
  assert.equal(input,agentStockFixturePath);assert.equal(init?.method,"HEAD");assert.equal(init?.credentials,"same-origin");
  assert.equal(init?.redirect,"error");assert.equal(init?.cache,"no-store");
  return ready();
 };
 assert.equal(await canOpenAgentStockFixture(agentStockFixtureOrigin,fetcher),true);
 assert.equal(count,1);
 for(const response of [
  new Response(null,{status:200,headers:marker}),new Response(null,{status:204}),
  new Response(null,{status:204,headers:{"x-emorva-stock-fixture":"unknown"}}),
  new Response(null,{status:401,headers:marker}),new Response(null,{status:403,headers:marker}),
  new Response(null,{status:404,headers:marker}),new Response(null,{status:503,headers:marker})])
  assert.equal(await canOpenAgentStockFixture(agentStockFixtureOrigin,async()=>response),false);
 const ctrl=new AbortController();
 assert.equal(await canOpenAgentStockFixture(agentStockFixtureOrigin,async()=>{ctrl.abort();return ready()},ctrl.signal),false);
 assert.equal(await canOpenAgentStockFixture(agentStockFixtureOrigin,async()=>assert.fail(),ctrl.signal),false);
});
