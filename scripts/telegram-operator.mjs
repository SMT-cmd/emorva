import {generateKeyPairSync,sign,createPrivateKey} from "node:crypto";
import {writeFile,readFile} from "node:fs/promises";
const [mode,filename,rawBot]=process.argv.slice(2);
const url="https://emorva.pages.dev/api/telegram/setup";
const bot=(rawBot||"").replace(/^@/,"").toLowerCase();
if(mode==="key"&&filename){
 const {privateKey,publicKey}=generateKeyPairSync("ed25519");
 await writeFile(filename,privateKey.export({format:"pem",type:"pkcs8"}),{flag:"wx",mode:0o600});
 console.log(Buffer.from(publicKey.export({format:"jwk"}).x,"base64url").toString("hex"));
}else if(mode==="verify"&&filename&&(bot===":discover"||/^[a-z0-9_]{5,32}$/.test(bot))){
 const ts=String(Math.floor(Date.now()/1000));
 const message=["emorva-telegram-setup-v1","POST",url,bot,ts].join("\n");
 const proof=sign(null,Buffer.from(message),createPrivateKey(await readFile(filename))).toString("hex");
 const r=await fetch(url,{method:"POST",headers:{"x-emorva-operator-bot":bot,"x-emorva-operator-time":ts,"x-emorva-operator-proof":proof},redirect:"error",signal:AbortSignal.timeout(65000)});
 const out=await r.json();
 console.log(JSON.stringify({status:r.status,identified:out.identified===true,verified:out.verified===true,username:out.username||null,webhook:out.webhook===true,menu:out.menu===true,pending:out.pending??null,error:out.error||null,step:out.step||null,providerStatus:out.providerStatus??null,cause:out.cause||null}));
 if(!r.ok)process.exitCode=1;
}else{console.error("Use: key <private-file> or verify <private-file> <bot-username>");process.exitCode=2;}
