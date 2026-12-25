import test from "node:test";
import assert from "node:assert/strict";
import {taskStep,emailJourney,allocationStage} from "../shared/task-journey.ts";
import {safeAppDestination} from "../shared/app-navigation.ts";

test("email login, registration and reset have distinct progress stages",()=>{
 assert.deepEqual([emailJourney("login",0),emailJourney("login",1)],[{current:1,total:2},{current:2,total:2}]);
 assert.deepEqual([emailJourney("signup",0),emailJourney("signup",1),emailJourney("confirm",0)].map(s=>s.current),[1,2,3]);
 assert.deepEqual([emailJourney("recover",0),emailJourney("reset",0),emailJourney("reset",1)].map(s=>s.current),[1,2,3]);
 assert.equal(emailJourney("confirm",0).total,3);
 assert.deepEqual(taskStep(0,3),{current:1,total:3});
 assert.deepEqual(taskStep(4,3),{current:3,total:3});
});
test("allocation review protects the original pending request",()=>{
 assert.equal(allocationStage(false,false,false),"agent");
 assert.equal(allocationStage(true,false,false),"amount");
 assert.equal(allocationStage(true,true,false),"review");
 assert.equal(allocationStage(false,false,true),"review");
});
test("account task deep links are explicit, not arbitrary redirect destinations",()=>{
 for(const section of ["age","notifications","privacy","support","telegram","install"]){
  const path=`/app?view=profile&section=${section}`;assert.equal(safeAppDestination(path),path);
 }
 assert.equal(safeAppDestination("/app?view=discover&section=telegram"),null);
 assert.equal(safeAppDestination("/app?view=profile&section=../../founder"),null);
 assert.equal(safeAppDestination("/app?view=profile&section=privacy&section=telegram"),null);
});

test("Crown onboarding can safely resume the specific verified member step",()=>{
 for(const section of ["age","details","telegram","media"]){
  const path=`/app?view=profile&section=${section}&from=crown`;
  assert.equal(safeAppDestination(path),path);
 }
 assert.equal(safeAppDestination("/app?view=profile&from=https://evil.test"),null);
 assert.equal(safeAppDestination("/app?view=profile&from=crown&from=crown"),null);
});

test("agent payout settings are a permitted local sign-in return",()=>{
 for(const section of ["agent-settings","agent-payout","agent-members"])assert.equal(safeAppDestination("/app/credits?from=agent#"+section),"/app/credits?from=agent#"+section);
 assert.equal(safeAppDestination("//evil.test/app/credits?from=agent#agent-payout"),null);
});

test("Founder cash pricing survives sign-in without permitting arbitrary redirects",()=>{
 assert.equal(safeAppDestination("/founder#founder-cash-pricing"),"/founder#founder-cash-pricing");
 assert.equal(safeAppDestination("/founder#other"),null);
});
