import assert from "node:assert/strict";
import {test} from "node:test";
import {safeAppDestination,emailSigninHref,emailSigninDestination,walletReturn,ageReviewId} from "../shared/app-navigation.ts";
import {applicationReviewHash,applicationReviewId,confirmedApplicationDecision} from "../shared/founder-review.ts";
import {confirmedCrownOnboardingHref,crownReferralAlias,confirmedOnboardingHref,onboardingMessage} from "../shared/onboarding-link-status.ts";

test("Founder application route round-trips and rejects an injected or invalid ID",()=>{
 for(const id of ["fixture-member","agent:123","abc_12"]){assert.equal(applicationReviewId(applicationReviewHash(id)),id);}
 for(const invalid of ["", "../../bad", "bad?x", "bad&x", "a".repeat(121)]){assert.equal(applicationReviewHash(invalid),"#founder-applications");}
 assert.equal(applicationReviewId("#founder-application=%ZZ"),null);
 assert.equal(applicationReviewId("#founder-application=%2F%2Fother.example"),null);
 assert.equal(confirmedApplicationDecision({ok:true}),true);
 for(const data of [null,{}, {ok:false},{ok:"true"}])assert.equal(confirmedApplicationDecision(data),false);
});
test("email handoff keeps a valid deep link but never accepts an external redirect",()=>{
 for(const destination of ["/founder#founder-application=agent%3A123","/founder#founder-links","/app?view=profile&section=account","/app/credits?from=founder#agent-workspace","/app/desk#wallet","/operations#finance-queue","/agents/apply","/app?view=requests#connection-12345678-1234-1234-1234-123456789abc"]){
  assert.equal(safeAppDestination(destination),destination);
  const q=new URL(emailSigninHref(destination),"https://example.test").searchParams;
  assert.equal(emailSigninDestination(q.get("return"),"/app"),destination);
 }
 for(const raw of ["//evil.example","https://evil.example/app","/\\evil.example","/app?view=profile&view=home","/app?next=https://evil.example","/app/credits?from=other","/app/desk#unknown","/operations#founder-today","/app/unknown"]){assert.equal(safeAppDestination(raw),null);assert.equal(emailSigninDestination(raw,"/app"),"/app");}
});
test("wallet return destinations are role and context specific",()=>{
 assert.equal(walletReturn("?from=founder").href,"/founder#founder-today");
 assert.equal(walletReturn("?from=requests").href,"/app?view=requests");
 assert.equal(walletReturn("?from=profile").href,"/app?view=profile");
 assert.equal(walletReturn("?from=agent").href,"/agents/apply");
 assert.equal(walletReturn("?from=founder&from=agent").href,"/app");
 assert.equal(walletReturn("?from=https://evil.example").href,"/app");
});
test("only an eligible confirmed short alias becomes a shareable link",()=>{
 assert.equal(confirmedOnboardingHref({state:"ready",alias:"12345678"}),"https://emorva.afrinethub.com.ng/a/12345678");
 assert.equal(confirmedOnboardingHref({state:"ready",alias:"bad/token"}),null);
 for(const state of ["disabled","not-approved","verification-required","age-review-required","unavailable","missing-link","service-unavailable"] as const){assert.equal(confirmedOnboardingHref({state}),null);assert.ok(onboardingMessage({state}).detail);}
});

test("Founder funding routes keep the exact request and never accept external or malformed redirects",()=>{
 const id="12345678-1234-1234-1234-123456789abc";
 const route="/app/credits?from=founder&request="+id+"#agent-workspace";
 assert.equal(safeAppDestination(route),route);
 assert.equal(safeAppDestination("/founder#founder-member-requests"),"/founder#founder-member-requests");
 assert.equal(safeAppDestination("/founder#founder-funding"),"/founder#founder-funding");
 assert.equal(walletReturn("?from=founder&request="+id).href,"/founder#founder-member-requests");
 assert.equal(safeAppDestination(route.replace(id,"bad")),null);
 assert.equal(safeAppDestination(route.replace("from=founder","from=home")),null);
 assert.equal(safeAppDestination(route.replace("#agent-workspace","#your-wallet")),null);
});

test("Crown referral sharing makes only verified eligible aliases shareable and rejects ambiguous inputs",()=>{
 assert.equal(confirmedCrownOnboardingHref({state:"ready",alias:"12345678"}),"https://emorva.afrinethub.com.ng/a/12345678/crown");
 assert.equal(confirmedCrownOnboardingHref({state:"verification-required"}),null);
 assert.equal(confirmedCrownOnboardingHref({state:"ready",alias:"bad/token"}),null);
 assert.equal(crownReferralAlias("?via=12345678"),"12345678");
 for(const search of ["?via=12345678&via=abcd9876","?via=https://evil.test","?via=bad/token","?via=abc"])assert.equal(crownReferralAlias(search),null);
});

test("Founder directory/account and a selected Crown contestant survive sign-in",()=>{
 const destinations=["/founder#founder-account","/founder#founder-members","/crown#join-crown","/crown#replace-portrait","/crown?round=emorva-crown-jan7-2027&entry=fixture&votes=10#votes"];
 for(const destination of destinations){
  assert.equal(safeAppDestination(destination),destination);
  const q=new URL(emailSigninHref(destination),"https://example.test").searchParams;
  assert.equal(emailSigninDestination(q.get("return"),"/app"),destination);
 }
 for(const raw of ["/crown?manage=1","/crown?reference=secret","/crown?round=r&entry=e&entry=other","/crown?round=r&entry=%2F%2Fevil.test","/crown?round=r&entry=e&votes=1001","/crown#unknown","/crown?round=r&entry=e#replace-portrait"]){assert.equal(safeAppDestination(raw),null);}
});


test("private age review notification return survives Founder sign-in, while malformed targets are rejected",()=>{
 const id="12345678-1234-1234-1234-123456789abc",route="/founder#founder-reviews="+id;
 assert.equal(ageReviewId("#founder-reviews="+id),id);
 for(const dest of ["/founder#founder-reviews",route]){
  assert.equal(safeAppDestination(dest),dest);
  const query=new URL(emailSigninHref(dest,"founder"),"https://example.test").searchParams;
  assert.equal(query.get("next"),"founder");
  assert.equal(emailSigninDestination(query.get("return"),"/founder"),dest);
 }
 for(const hash of ["#founder-reviews=broken","#founder-reviews=../../bad","#founder-reviews=https://external.test","#founder-reviews="+id+"&extra=1"]){assert.equal(ageReviewId(hash),null);assert.equal(safeAppDestination("/founder"+hash),null);}
});
