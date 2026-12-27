import {createPrivateKey,sign,createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
const [action,keyfile,artfile]=process.argv.slice(2);
if(!["general","crown"].includes(action)||!keyfile||!artfile)throw Error("Use: general|crown <private key file> <approved artwork file>");
const url="https://emorva.pages.dev/api/telegram/flyer-post",bytes=await readFile(artfile),digest=createHash("sha256").update(bytes).digest("hex"),ts=String(Math.floor(Date.now()/1000));
const proof=sign(null,Buffer.from(["emorva-flyer-v1","POST",url,action,ts,digest].join("\n")),createPrivateKey(await readFile(keyfile))).toString("hex");
const res=await fetch(url,{method:"POST",headers:{"content-type":"image/png","x-emorva-flyer-action":action,"x-emorva-flyer-time":ts,"x-emorva-flyer-proof":proof},body:bytes,redirect:"error",signal:AbortSignal.timeout(80000)});
const d=await res.json().catch(()=>({error:"Non-JSON response"}));console.log(JSON.stringify({status:res.status,...d}));if(!res.ok)process.exitCode=1;
