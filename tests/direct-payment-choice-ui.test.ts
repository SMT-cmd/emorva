import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {registerHooks} from "node:module";
const css=registerHooks({load(url,context,next){
 if(url.endsWith("/src/experience-state.css")||url.endsWith("/src/completion-dialog.css"))
  return {format:"module",source:"export {};",shortCircuit:true};
 return next(url,context);
}});
const {default:WebsiteCheckout,readConnectionPaymentScope}=await import("../src/WebsiteCheckout");
const {DirectQuoteDetails,directTestPreviewRedirect,directTestUiAllowed,parseDirectQuote}=await import("../src/DirectPaymentTestChoice");
css.deregister();

const origin="https://emorva-preview-fixture.pages.dev";
const reference="EMORVA-TEST-abcdefghijklmnopqrst";
const referencePath="/api/direct-payment-test?preview="+reference;
const raw={status:"quoted_test_only",reference,currency:"NGN",scope:"wide",baseKobo:600000,processingFeeKobo:19290,
 totalKobo:619290,expiresAt:9999999999990,subaccount:"ACCT_should_not_appear"};
test("no payment choice is rendered before the server confirms the scope",()=>{
 const body=renderToStaticMarkup(React.createElement(WebsiteCheckout,{connectionId:"existing"}));
 assert.match(body,/Checking payment options/);
 assert.doesNotMatch(body,/Review connection fee|Secure payment|Processing fee/);
});
test("checkout only accepts server-issued routing options and fails closed",()=>{
 for(const scope of ["legacy","same_agent","cross_agent"])assert.equal(readConnectionPaymentScope({scope}),scope);
 for(const value of [null,[],"cross_agent",{scope:"wide"},{amount:6000},{scope:"credits"}])assert.equal(readConnectionPaymentScope(value),"unavailable");
});
test("test UI requires exact allowed isolated host and flag",()=>{
 assert.equal(directTestUiAllowed(origin,"true",origin),true);
 assert.equal(directTestUiAllowed(origin,"false",origin),false);
 assert.equal(directTestUiAllowed("https://emorva.pages.dev","true","https://emorva.pages.dev"),false);
 assert.equal(directTestUiAllowed("https://emorva.afrinethub.com.ng","true","https://emorva.afrinethub.com.ng"),false);
 assert.equal(directTestUiAllowed(origin,"true","https://other-test.pages.dev"),false);
});
test("review labels exact base, fee and total, and never renders an agent destination",()=>{
 const q=parseDirectQuote(raw,100);
 assert.ok(q);assert.equal("subaccount" in q,false);
 const html=renderToStaticMarkup(React.createElement(DirectQuoteDetails,{quote:q!}));
 assert.match(html,/Connection fee.*₦6,000\.00/);
 assert.match(html,/Processing fee.*₦192\.90/);
 assert.match(html,/Total.*₦6,192\.90/);
 assert.doesNotMatch(html,/ACCT_/);
 for(const variant of [{totalKobo:618000},{processingFeeKobo:0},{expiresAt:10},{currency:"USD"},{reference:"other"}])
  assert.equal(parseDirectQuote({...raw,...variant},100),null);
});
test("test button can open only this same-origin fixture reference",()=>{
 assert.equal(directTestPreviewRedirect(referencePath,reference,origin),referencePath);
 for(const path of ["https://checkout.paystack.com/fake", "//evil.test",referencePath+"&url=https://evil.test",
  referencePath+"#external",referencePath.replace(reference,"another-reference")])
  assert.equal(directTestPreviewRedirect(path,reference,origin),null);
});
