import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import BrandLockup from "../src/BrandLockup";

const source=(file:string)=>readFileSync(new URL("../"+file,import.meta.url),"utf8");

test("every shared wordmark retains the original ribbon and readable lowercase mark",()=>{
 const html=renderToStaticMarkup(createElement(BrandLockup,{size:32}));
 assert.match(html,/src="\/assets\/emorva-mark\.png"/);
 assert.match(html,/alt=""/);
 assert.match(html,/width="32"/);
 assert.match(html,/emorva<span class="emorva-wordmark-dot" aria-hidden="true">\.<\/span>/);
 for(const file of ["PublicNavigation","MemberSpace","EmailSignin","TelegramWebSignin","AgentApplication","CreditWorkspace","ConnectionDesk","FounderDesk","OperationsDesk","Crown","MobileInformation","AppRecovery"]){
  assert.match(source("src/"+file+".tsx"),/<BrandLockup(?:\s|\/)/,file);
 }
 assert.match(source("index.html"),/startup-hero-symbol" src="\/assets\/emorva-mark\.png"/);
 assert.match(source("index.html"),/class="startup-heart-outline"[^>]*><path pathLength="100"/);
 assert.match(source("src/AppChrome.tsx"),/className="app-boot-heart"[^>]*><path pathLength="100"/);
 assert.match(source("src/AppChrome.tsx"),/<BrandMark[^>]+className="app-boot-mark"/);
});

test("the original animated heart and real-mark entry motion honor reduced-motion without introducing loading delays",()=>{
 const css=source("src/ux-consistency.css"),boot=source("src/AppChrome.tsx");
 assert.match(css,/@media\(prefers-reduced-motion:no-preference\)\{\s*\.app-boot-art \.app-boot-mark\{animation:emorva-mark-reveal \.48s/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{\.app-boot-art \.app-boot-mark\{animation:none/);
 assert.match(source("src/app-chrome.css"),/\.app-brand-opening \.app-boot-heart path\{animation:opening-heart-draw/);
 assert.match(source("public/startup.css"),/\.startup-heart-outline path\{animation:emorva-heart-draw/);
 assert.doesNotMatch(boot.slice(boot.indexOf("export function BootState"),boot.indexOf("export function AppHelp")),/setTimeout|setInterval/);
});

test("desktop rail consumes a single column and keeps accessible tap targets",()=>{
 const css=source("src/ux-consistency.css");
 assert.match(css,/\.em-dock\.em-dock\{\s*position:fixed[^}]*grid-template-columns:minmax\(0,1fr\)/);
 assert.match(css,/\.em-dock\.em-dock>:is\(a,button\)\{\s*display:flex;flex-direction:row[^}]*min-height:48px/);
});

test("pending age review is represented by waiting rather than approved checkmark",()=>{
 const src=source("src/AgeAssurance.tsx");
 const pending=src.slice(src.indexOf('<div className="age-review-state"'),src.indexOf('{onContinue?'));
 assert.match(pending,/role="status"/);
 assert.match(pending,/Awaiting review/);
 assert.match(pending,/M12 7v5l3 2/);
 assert.doesNotMatch(pending,/✓|Age verified/);
});

test("desktop and mobile introduction copy remains honest when checkout is conditional",()=>{
 const expected="Where paid introductions are available, both people must agree, payment must be verified, and both must approve the contact details to share. Use the checkout shown in your account.";
 assert.ok(source("src/SiteInformation.tsx").includes(expected));
 assert.ok(source("src/MobileInformation.tsx").includes(expected));
 assert.match(source("functions/_lib/agent-public-document.js"),/Approved agent invitation/);
});

test("personal sharing fields wrap without changing the exact link used for copy",()=>{
 const crown=source("src/CrownVotingShare.tsx"),agent=source("src/ReferralLink.tsx");
 assert.match(crown,/<textarea className="cr-share-link"[^>]*readOnly value=\{url\}/);
 assert.match(crown,/copy\(url,linkField.current,"Link"\)/);
 assert.match(agent,/<textarea[^>]*readOnly value=\{href\}/);
 assert.match(agent,/navigator\.clipboard\.writeText\(href\)/);
});
