import assert from "node:assert/strict";
import test from "node:test";
import {requestAgeJourney,mayRefreshPendingAgeResult,ageJourneyReturnPath,isCrownAgeJourney,mayPollAgeResult} from "../shared/age-verification-journey";
import {safeAppDestination} from "../shared/app-navigation";
test("existing pending verification is checked before requesting its link again",async()=>{
 const operations:string[]=[];
 const passed=await requestAgeJourney("begin","pending",async op=>{operations.push(op??"load");return {state:"passed"};});
 assert.equal(passed.state,"passed"); assert.deepEqual(operations,["check"]);
 operations.length=0;
 const resumed=await requestAgeJourney("begin","pending",async op=>{operations.push(op??"load");return op==="check"?{state:"pending"}:{state:"pending",url:"https://idv.proofage.net/q/demo"};});
 assert.equal(resumed.state,"pending");assert.deepEqual(operations,["check","begin"]);
});
test("fresh start opens only one session; page load never creates one",async()=>{
 const operations:string[]=[];
 for(const action of ["load","begin","check"] as const)await requestAgeJourney(action,"unverified",async op=>{operations.push(op??"load");return {state:"pending"};});
 assert.deepEqual(operations,["load","begin","check"]);
});
test("mobile return refreshes pending proof without duplicate or background checks",()=>{
 assert.equal(mayRefreshPendingAgeResult(true,"pending",false,true,0),true);
 assert.equal(mayRefreshPendingAgeResult(true,"pending",false,false,5000),true);
 assert.equal(mayRefreshPendingAgeResult(true,"pending",false,false,4999),false);
 assert.equal(mayRefreshPendingAgeResult(false,"pending",false,true,10000),false);
 assert.equal(mayRefreshPendingAgeResult(true,"pending",true,true,10000),false);
 assert.equal(mayRefreshPendingAgeResult(true,"passed",false,true,10000),false);
});

test("return from provider retains the Crown journey after refresh or email re-login",()=>{
 const path=ageJourneyReturnPath(true);
 assert.equal(path,"/app?view=profile&from=crown#age-verification");
 assert.equal(safeAppDestination(path),path);
 assert.equal(isCrownAgeJourney("?view=profile&age-check=return",true),true);
 assert.equal(isCrownAgeJourney("?view=profile&from=crown",false),true);
 assert.equal(isCrownAgeJourney("?view=profile",true),false);
 assert.equal(ageJourneyReturnPath(false),"/app?view=profile#age-verification");
});
test("deferred review checks stop outside the visible pending view or budget",()=>{
 assert.equal(mayPollAgeResult(true,"pending",false,1,15000),true);
 assert.equal(mayPollAgeResult(true,"pending",false,1,14999),false);
 assert.equal(mayPollAgeResult(true,"pending",false,0,15000),false);
 assert.equal(mayPollAgeResult(false,"pending",false,2,15000),false);
 assert.equal(mayPollAgeResult(true,"pending",true,2,15000),false);
 for(const state of ["passed","failed","expired","unverified"])assert.equal(mayPollAgeResult(true,state,false,2,15000),false);
});
