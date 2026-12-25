import test from "node:test";
import assert from "node:assert/strict";
import {expandedCrownPrizeTiers,expandedCrownCash,expandedCrownValue,expandedCrownRules,hasExpandedCrownPrizeRules,hasOriginalCrownPrizeRules} from "../shared/crown-prizes";
import {approvedFutureRules,minimumOnboardingMs} from "../functions/_lib/crown-onboarding-schedule.js";
test("approved expanded prize arithmetic: 145k cash plus 275k actual service values",()=>{
 assert.equal(expandedCrownValue,420000);assert.equal(expandedCrownCash,145000);
 assert.deepEqual(expandedCrownPrizeTiers.map(t=>t.cash+t.annualPlan+t.banner),[265000,105000,50000]);
});
test("no incomplete, ambiguous or legacy prize text is accepted as expanded",()=>{
 const content=expandedCrownRules.join("\n");
 assert.equal(hasExpandedCrownPrizeRules(content),true);
 for(const line of expandedCrownRules)assert.equal(hasExpandedCrownPrizeRules(content.replace(line,"")),false);
 assert.equal(hasExpandedCrownPrizeRules(content+"\n"+expandedCrownRules[0]),false);
 assert.equal(hasExpandedCrownPrizeRules(content+"\nOrganizer-funded fixed prize: NGN 100000.00."),false);
 assert.equal(hasOriginalCrownPrizeRules(content),false);
 assert.equal(hasOriginalCrownPrizeRules("Organizer-funded fixed prize: NGN 100000.00."),true);
});
test("future rules require exact conditions and future funded gate; existing round cannot use future package",()=>{
 const opens=Date.parse("2027-01-02T00:00:00Z"), closes=opens+minimumOnboardingMs+86400000;
 const round={id:"crown-2027",opens_ms:opens,closes_ms:closes};
 const env={CROWN_PAYMENT_ROUTE:"paystack-direct",CROWN_SCHEDULE_SCHEMA:"ready",CROWN_SCHEDULE_ENABLED:"approved",CROWN_SCHEDULED_ROUND_ID:round.id,CROWN_SCHEDULED_OWNER_RULES:"approved",CROWN_SCHEDULED_PRIZE_FUNDED:"approved"};
 const rules=["Contestant onboarding opens: "+new Date(opens).toISOString()+".","Entries and voting close: "+new Date(closes).toISOString()+" (exclusive).","Voting start will be announced separately after at least 72 hours of free onboarding. Registration remains open through closing.","Voting price: NGN 50.00 per vote; 2 to 1,000 whole votes per checkout.","Contest qualification: 1500 confirmed on-time votes.",...expandedCrownRules].join("\n");
 assert.equal(approvedFutureRules(env,round,rules),true);
 assert.equal(approvedFutureRules({...env,CROWN_SCHEDULED_PRIZE_FUNDED:"disabled"},round,rules),false);
 assert.equal(approvedFutureRules(env,{...round,id:"christmas-2026"},rules),false);
 assert.equal(approvedFutureRules(env,round,rules.replace(expandedCrownRules[5],"")),false);
});
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import CrownPrizePackage from "../src/CrownPrizePackage";
test("the prize presentation labels cash separately from listed services and shows all three awards",()=>{
 const html=renderToStaticMarkup(createElement(CrownPrizePackage));
 for(const text of ["₦145,000","₦275,000","₦265,000","₦105,000","₦50,000","₦100,000 cash","₦30,000 cash","₦15,000 cash","90-day","30-day","7-day"])assert.ok(html.includes(text),text);
});
