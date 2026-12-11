import assert from "node:assert/strict";
import {test} from "node:test";
import {rootAppEntry,mobileUserAgent,usesAppPresentation} from "../shared/entry-routing.ts";
const desk={width:1440,mobileAgent:false,touchOnly:false,installed:false};
const phone={...desk,width:390};
const url=(path:string)=>new URL(path,"https://emorva.example");
test("mobile root and installed launch go straight into the app without a marketing route",()=>{
 for(const width of [320,375,390,767])assert.equal(rootAppEntry(url("/"),{...desk,width}),"/app");
 assert.equal(rootAppEntry(url("/"),{...desk,mobileAgent:true}),"/app");
 assert.equal(rootAppEntry(url("/"),{...desk,width:1024,touchOnly:true}),"/app");
 assert.equal(rootAppEntry(url("/"),{...desk,installed:true}),"/app");
 assert.equal(rootAppEntry(url("/"),desk),null);
 assert.equal(rootAppEntry(url("/index.html"),phone),"/app");
 assert.equal(rootAppEntry(url("/website"),phone),"/app");
 assert.equal(rootAppEntry(url("/website"),desk),null);
 assert.ok(mobileUserAgent("Mozilla/5.0 (Linux; Android 13; Mobile)"));
 assert.ok(mobileUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)"));
 assert.equal(mobileUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"),false);
});
test("legacy signup, referrals and Telegram launch data survive root entry",()=>{
 assert.equal(rootAppEntry(url("/#join"),desk),"/sign-in/email?mode=signup");
 assert.equal(rootAppEntry(url("/?join=fixture-code#join"),phone),"/sign-in/email?mode=signup&join=fixture-code");
 assert.equal(rootAppEntry(url("/?ref=fixture-code"),desk),"/app?ref=fixture-code");
 assert.equal(rootAppEntry(url("/?join=fixture-code&intent=dating#private-details"),phone),"/app?join=fixture-code&intent=dating#private-details");
 assert.equal(rootAppEntry(url("/#tgWebAppData=fixture"),desk),"/app#tgWebAppData=fixture");
 assert.equal(rootAppEntry(url("/app#join"),phone),"/sign-in/email?mode=signup");
});
test("explicit public, private, callback and unknown paths are not redirected",()=>{
 for(const path of ["/about","/privacy","/terms","/app","/app/credits?from=founder","/founder#founder-today","/operations","/agents/apply","/a/12345678","/sign-in/email?mode=signup","/sign-in/telegram#fixture","/api/me","/app/missing"])assert.equal(rootAppEntry(url(path),phone),null,path);
 assert.equal(rootAppEntry(url("/?return=https%3A%2F%2Fevil.invalid"),phone),"/app?return=https%3A%2F%2Fevil.invalid");
});

test("all mobile and installed routes can use the app presentation independently of root redirection",()=>{
 assert.equal(usesAppPresentation(desk),false);
 assert.equal(usesAppPresentation(phone),true);
 assert.equal(usesAppPresentation({...desk,installed:true}),true);
 assert.equal(usesAppPresentation({...desk,mobileAgent:true}),true);
 assert.equal(usesAppPresentation({...desk,touchOnly:true}),true);
});
