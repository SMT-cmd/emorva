import {createPrivateKey,sign} from "node:crypto";
import {readFile} from "node:fs/promises";
const [action,file]=process.argv.slice(2);
if(!["status","activate","support"].includes(action)||!file)throw Error("Use: status|activate|support <private-key-file>");
const url="https://emorva.pages.dev/api/telegram/welcome-setup",ts=String(Math.floor(Date.now()/1000));
const proof=sign(null,Buffer.from(["emorva-welcome-setup-v1","POST",url,action,ts].join("\n")),createPrivateKey(await readFile(file))).toString("hex");
const res=await fetch(url,{method:"POST",headers:{"x-emorva-operator-time":ts,"x-emorva-operator-proof":proof,"x-emorva-operator-action":action},redirect:"error",signal:AbortSignal.timeout(65000)});
const result=await res.json().catch(()=>({error:"Non-JSON response"}));
console.log(JSON.stringify({status:res.status,...result}));if(!res.ok)process.exitCode=1;
