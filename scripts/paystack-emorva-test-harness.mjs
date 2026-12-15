#!/usr/bin/env node
// Explicitly operator-run official Paystack TEST calls only. No account settings
// are modified and no Emorva wallet, introduction, stock, or production data writes.
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {lstatSync,readFileSync} from "node:fs";
import {dirname} from "node:path";
import {pathToFileURL} from "node:url";
import {createPaystackServiceTransport} from "../functions/_lib/paystack-service-transport.js";
import {createPaystackAttemptHistory} from "../functions/_lib/paystack-attempt-history.js";
import {quotePaystackLocalFee} from "../functions/_lib/paystack-ngn-fee.js";

const digest=s=>createHash("sha256").update(s).digest("hex");
export const optedIn=(args,env)=>args[0]==="--run-emorva-sandbox-test"&&
 env.EMORVA_PAYSTACK_SANDBOX_OPERATOR_ACK==="EMORVA_TEST_ONLY";
const need=(ok,code)=>{if(!ok)throw new Error(code)};
export function sandboxConfiguration(args,env) {
 need(optedIn(args,env),"test_harness_off");
 const [,action,op]=args;
 const wallet=action==="verify-wallet-topup";
 need(args.length===3&&["direct-local","direct-wide","agent-pack","verify","verify-wallet-topup"].includes(action)&&
  (wallet?/^wf-test-[a-zA-Z0-9-]{16,48}$/.test(op??""):/^[a-zA-Z0-9_-]{4,52}$/.test(op??"")),"invalid_test_command");
 const merchant=env.EMORVA_PAYSTACK_TEST_MERCHANT_ID;
 const project=env.EMORVA_PAYSTACK_TEST_PROJECT;
 need(project==="emorva-paystack-sandbox"&&/^[0-9]{1,20}$/.test(merchant||"")&&
  /^[a-zA-Z0-9_-]{6,70}$/.test(env.EMORVA_PAYSTACK_TEST_REVIEW_REF||""),"merchant_fixture_not_approved");
 const key=env.EMORVA_PAYSTACK_TEST_KEY;
 need(/^(rk|sk)_test_[a-zA-Z0-9]{20,160}$/.test(key??"")&&
  /^[a-f0-9]{64}$/.test(env.EMORVA_PAYSTACK_TEST_KEY_SHA256||"")&&
  digest(key)===env.EMORVA_PAYSTACK_TEST_KEY_SHA256,"invalid_test_key_binding");
 const stateFile=env.EMORVA_PAYSTACK_TEST_STATE_FILE;
 need(wallet||(typeof stateFile==="string"&&stateFile.startsWith("/")&&!stateFile.startsWith("//")&&
  stateFile.endsWith("/emorva-paystack-sandbox.sqlite")&&!stateFile.split("/").includes("..")),"test_state_file_required");
 const kind=key.startsWith("rk_")?"restricted":"secret";
 const config={enabled:true,mode:"test",merchantId:merchant,boundCredentialKind:kind,
  boundCredentialFingerprint:env.EMORVA_PAYSTACK_TEST_KEY_SHA256};
 return {action,op,merchant,stateFile,config,credential:{kind,mode:"test",merchantId:merchant,value:key}};
}
function d1(db){
 return {prepare(q){const s=db.prepare(q);return {bind(...args){return {
  async first(){return s.get(...args)??null},async run(){return {meta:s.run(...args)}}
 }}}}};
}
const scope=(merchant,op)=>"EMORVA-TEST-"+digest(merchant+":"+op).slice(0,36);
export async function sandboxAction({args,env,http,openHistory}){
 const setup=sandboxConfiguration(args,env);
 const {action,op,merchant,config,credential,stateFile}=setup;
 if(action==="verify-wallet-topup"){
  const pass=env.EMORVA_PAYSTACK_TEST_DASHBOARD_PASS_FEES;
  need(pass==="on"||pass==="off","confirm_dashboard_fee_mode");
  need(op===env.EMORVA_PAYSTACK_TEST_APPROVED_WALLET_REFERENCE,"wallet_reference_not_approved");
  const noHistory=()=>{throw new Error("wallet_verify_write_forbidden");};
  const t=await createPaystackServiceTransport({config,credential,http,history:{claim:noHistory,recordStarted:noHistory}});
  return t.observeWalletTestCapture({reference:op,merchantId:merchant,mode:"test",purpose:"wallet_capture_fixture",
   customerCode:env.EMORVA_PAYSTACK_TEST_WALLET_CUSTOMER_CODE,email:env.EMORVA_PAYSTACK_TEST_BUYER_EMAIL,
   collectionMode:pass==="on"?"provider_auto":"app_markup",dashboardPassFees:pass==="on"});
 }
 const {history,close}=openHistory(stateFile);
 try{
  const t=await createPaystackServiceTransport({config,credential,history,http});
  const id={operationId:op,reference:scope(merchant,op),merchantId:merchant,mode:"test"};
  if(action==="verify")return t.verify(id);
  const base=action==="direct-local"?500000:action==="direct-wide"?600000:1000000;
  const pass=env.EMORVA_PAYSTACK_TEST_DASHBOARD_PASS_FEES;
  need(pass==="on"||pass==="off","confirm_dashboard_fee_mode");
  const pricing=quotePaystackLocalFee(base,{policy:"paystack_ngn_local_v1",currency:"NGN",channel:"bank_transfer",
   collectionMode:pass==="on"?"provider_auto":"app_markup",dashboardPassFees:pass==="on"});
  const email=env.EMORVA_PAYSTACK_TEST_BUYER_EMAIL;
  // Synthetic purchaser only, never a member's email address.
  need(typeof email==="string"&&/^[a-zA-Z0-9._+-]+@example\.test$/.test(email),"synthetic_buyer_only");
  const a={...id,email,pricing};
  if(action==="agent-pack"){
   const result=await t.initializeTestCompanyStock({...a,purpose:"agent_stock_fixture"});
   return {mode:"test",case:action,baseKobo:pricing.baseKobo,feePreviewKobo:pricing.processingFeeKobo,
    totalPreviewKobo:pricing.totalKobo,canonicalCreditsFixtureOnly:50000,...result};
  }
  const A=env.EMORVA_PAYSTACK_TEST_AGENT_A,B=env.EMORVA_PAYSTACK_TEST_AGENT_B;
  need(/^ACCT_[a-zA-Z0-9]{6,40}$/.test(A??"")&&(action==="direct-local"||
    (/^ACCT_[a-zA-Z0-9]{6,40}$/.test(B??"")&&A!==B)),"reviewed_test_subaccounts_required");
  const recipients=action==="direct-local"?[{subaccount:A,share:400000}]:
   [{subaccount:A,share:250000},{subaccount:B,share:250000}];
  const result=await t.initialize({...a,recipients,platformFeeKobo:100000});
  return {mode:"test",case:action,baseKobo:pricing.baseKobo,feePreviewKobo:pricing.processingFeeKobo,totalPreviewKobo:pricing.totalKobo,...result};
 }finally{close?.()}
}
function cliHistory(filepath){
 const parent=lstatSync(dirname(filepath));
 need(parent.isDirectory()&&(parent.mode&0o077)===0,"private_test_state_directory_required");
 try {
  const prior=lstatSync(filepath);
  need(prior.isFile()&&(prior.mode&0o077)===0,"private_test_state_file_required");
 } catch(e){if(e?.code!=="ENOENT")throw e;}
 process.umask(0o077);
 const db=new DatabaseSync(filepath);
 db.exec("PRAGMA busy_timeout=2500;");
 const current=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get("emorva_paystack_attempt_history");
 if(!current){db.exec(readFileSync(new URL("../tests/fixtures/paystack-attempt-history.sql",import.meta.url),"utf8"));}
 return {history:createPaystackAttemptHistory(d1(db)),close:()=>db.close()};
}
try {
 if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!optedIn(process.argv.slice(2),process.env)){
   process.stdout.write("Off. Use the approved Emorva test-only operator runbook. No network request was made.\n");
  } else {
   const result=await sandboxAction({args:process.argv.slice(2),env:process.env,http:fetch,openHistory:cliHistory});
   process.stdout.write(JSON.stringify(result)+"\n");
  }
 }
} catch(e) {
 const reason=e instanceof Error&&/^[a-z_]{5,80}$/.test(e.message)?e.message:"sandbox_harness_failed";
 process.stderr.write(reason+"\n");process.exitCode=1;
}
