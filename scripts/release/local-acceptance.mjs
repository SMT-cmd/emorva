import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp,readdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {fileURLToPath} from "node:url";

const root=fileURLToPath(new URL("../../",import.meta.url));
const npm=process.platform==="win32"?"npm.cmd":"npm";
const labOrigin="http://127.0.0.1:18273";
const previewOrigin="http://127.0.0.1:4187";
const children=new Set();

function start(command,args,env=process.env){
 const child=spawn(command,args,{cwd:root,env,stdio:"inherit",shell:process.platform==="win32"&&command===npm});
 children.add(child);
 const finished=new Promise(resolve=>{
  child.once("error",error=>resolve({error}));
  child.once("close",(code,signal)=>resolve({code,signal}));
 });
 child.once("close",()=>children.delete(child));
 return {child,finished};
}
async function run(command,args,env){
 const {finished}=start(command,args,env);
 const done=await finished;
 if(done.error)throw done.error;
 if(done.code!==0)throw Error(args.join(" ")+" failed: "+(done.code??done.signal));
}
async function ready(origin,marker,processInfo){
 for(let n=0;n<70;n++){
  if(processInfo.child.exitCode!==null||processInfo.child.signalCode!==null)throw Error("Local server stopped before it was ready.");
  try{
   const res=await fetch(origin,{redirect:"error",signal:AbortSignal.timeout(800)});
   if(res.ok&&(await res.text()).includes(marker))return;
  }catch{}
  await sleep(150);
 }
 throw Error("Local test server was not ready: "+origin);
}
async function reserve(origin){
 try {
  await fetch(origin,{signal:AbortSignal.timeout(600),redirect:"manual"});
 } catch {return;}
 throw Error("Local test port is already in use: "+origin);
}
async function labPost(path,data){
 const response=await fetch(labOrigin+path,{method:"POST",redirect:"error",signal:AbortSignal.timeout(8_000),
  headers:{origin:labOrigin,"content-type":"application/json"},body:JSON.stringify(data)});
 const json=await response.json();
 assert.equal(response.status,200,JSON.stringify(json));
 return json;
}
async function verifyLab(){
 await reserve(labOrigin);
 const lab=start(process.execPath,["scripts/paid-flow-lab/server.mjs"],{...process.env,PORT:"18273"});
 try{
  await ready(labOrigin,"Paid connection test lab",lab);
  for(const setting of ["true","false"]){
   const started=await labPost("/api/new?age="+setting,{});
   const expected=setting==="true";
   assert.equal(started.onboarding.mode.enabled,expected);
   assert.equal(started.onboarding.declarationStatus,expected?200:404);
   assert.equal(started.onboarding.accountAgeStatus,"unverified");
   if(expected){
    assert.equal(started.onboarding.mode.mode,"declaration");
    assert.deepEqual(started.onboarding.declaration,{recorded:true});
   }
   for(let phase=0;phase<9;phase++){
    const step=await labPost("/api/step",{runId:started.runId,phase});
    assert.equal(step.phase,phase+1);
    if(phase===3){
     assert.equal(step.contactBeforePayment.contact,null);
     assert.deepEqual([step.quotes.finder.units,step.quotes.availableMember.units],[5000,4000]);
    }
    if(phase===5){
     assert.equal(step.checkoutState,"awaiting_peer");
     assert.deepEqual(step.balances,[6500,5000]);
     assert.equal(step.receipts,null);
    }
    if(phase===6){
     assert.equal(step.checkoutState,"completed");
     assert.deepEqual(step.balances,[1500,1000]);
     assert.deepEqual([step.receipts.finder.units,step.receipts.availableMember.units],[5000,4000]);
     assert.notEqual(step.receipts.finder.id,step.receipts.availableMember.id);
     assert.equal(step.replay.receipt.id,step.receipts.availableMember.id);
     assert.equal(step.replayedFinder,true);
    }
    if(phase===7)assert.ok(step.contact.contact);
    if(phase===8)assert.equal(step.afterWithdrawal.contact,null);
   }
   console.log("Workflow passed with age switch",setting);
  }
 }finally{lab.child.kill();}
}
async function verifyBrowser(){
 await reserve(previewOrigin);
 const preview=start(process.execPath,["node_modules/vite/bin/vite.js","preview","--config","vite.pages.config.ts","--host","127.0.0.1","--port","4187","--strictPort"]);
 try{
  await ready(previewOrigin,"Emorva",preview);
  const files=(await readdir(new URL("../mobile-qa/",import.meta.url))).filter(x=>x.endsWith(".mjs")).sort();
  for(const name of files){
   console.log("Browser acceptance:",name);
   await run(process.execPath,["scripts/mobile-qa/"+name],{...process.env,QA_BASE_URL:previewOrigin,EMORVA_QA_URL:previewOrigin});
  }
 }finally{preview.child.kill();}
}
try{
 if(!process.argv.includes("--skip-build")){
  await run(npm,["test"]);
  await run(npm,["test","--prefix","providers/supabase-email"]);
  await run(npm,["run","build:pages"]);
  const scratch=await mkdtemp(join(tmpdir(),"emorva-functions-"));
  try{
   await run(process.execPath,["node_modules/wrangler/bin/wrangler.js","pages","functions","build","--outfile",join(scratch,"functions.js")],{
    ...process.env,XDG_CONFIG_HOME:scratch,WRANGLER_SEND_METRICS:"false",
   });
  }finally{await rm(scratch,{recursive:true,force:true});}
 }
 await verifyLab();
 if(process.argv.includes("--browser"))await verifyBrowser();
 else console.log("Browser suite not run (add --browser).");
}finally{
 await Promise.all([...children].map(async child=>{
  if(child.exitCode!==null||child.signalCode!==null)return;
  const closed=once(child,"close");
  child.kill();
  await closed.catch(()=>{});
 }));
}
