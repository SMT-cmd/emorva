import assert from "node:assert/strict";
import {test} from "node:test";
import {feedbackKind,feedbackTitle} from "../shared/experience-feedback.ts";
import {confirmedCreditAction} from "../shared/credit-action-confirmation.ts";

test("synthetic HTTP outcomes have separate state treatments and no write retry",()=>{
 const expected={400:"validation",401:"expired",403:"forbidden",404:"missing",405:"method",408:"timeout",409:"locked",410:"expired",422:"validation",423:"locked",429:"rate-limit",500:"server",503:"locked",504:"timeout"};
 for(const [status,kind] of Object.entries(expected)){
  assert.equal(feedbackKind(Number(status)),kind);
  assert.ok(feedbackTitle(feedbackKind(Number(status))).length>0);
 }
 assert.equal(feedbackKind(500,true),"offline");
});

test("a top-up request needs the exact ID, amount and requested state",()=>{
 const action={action:"request",requestId:"synthetic-request",units:20};
 const request={id:action.requestId,units:20,state:"requested",receiptId:null};
 assert.equal(confirmedCreditAction(action,{request}),true);
 for(const reply of [null,{}, {request:{...request,id:"other"}},{request:{...request,units:21}},{request:{...request,state:"fulfilled"}}])assert.equal(confirmedCreditAction(action,reply),false);
});

test("fulfilment never celebrates a partial or mismatched receipt",()=>{
 const action={action:"fulfil",requestId:"synthetic-request"};
 const request={id:action.requestId,units:20,state:"fulfilled",receiptId:"synthetic-receipt"};
 assert.equal(confirmedCreditAction(action,{request}),true);
 assert.equal(confirmedCreditAction(action,{request:{...request,receiptId:null}}),false);
 assert.equal(confirmedCreditAction(action,{request:{...request,state:"requested"}}),false);
 assert.equal(confirmedCreditAction(action,{request:{...request,id:"other"}}),false);
 assert.equal(confirmedCreditAction({action:"cancel",requestId:request.id},{request:{...request,state:"cancelled",receiptId:null}}),true);
 assert.equal(confirmedCreditAction({action:"cancel",requestId:request.id},{request}),false);
});

test("agent selection, application and contacts require the expected server state",()=>{
 assert.equal(confirmedCreditAction({action:"select",agentId:"synthetic-agent"},{selected:{id:"synthetic-agent"}}),true);
 assert.equal(confirmedCreditAction({action:"select",agentId:"synthetic-agent"},{selected:{id:"other"}}),false);
 assert.equal(confirmedCreditAction({action:"apply",name:" Synthetic agent "},{application:{name:"Synthetic agent",state:"pending"}}),true);
 assert.equal(confirmedCreditAction({action:"apply",name:"Synthetic agent"},{application:{name:"Synthetic agent",state:"declined"}}),false);
 assert.equal(confirmedCreditAction({action:"set_agent_contacts",whatsapp:"",telegram:""},{currentAgent:{whatsapp:null,telegram:null}}),true);
 assert.equal(confirmedCreditAction({action:"set_agent_contacts",whatsapp:"",telegram:""},{currentAgent:{}}),false);
 assert.equal(confirmedCreditAction({action:"unexpected"},{}),false);
});
