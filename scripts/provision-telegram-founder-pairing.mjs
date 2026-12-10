// Run only as the authorized deployment operator, in a private local shell.
import {createHash,randomBytes} from "node:crypto";
import {mkdtemp,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const [id,reference,...extra]=process.argv.slice(2);
if(!id||!/^[1-9]\d{0,15}$/.test(id)||!Number.isSafeInteger(Number(id))||
 !reference||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{3,63}$/.test(reference)||extra.length){
 console.error("Usage: node scripts/provision-telegram-founder-pairing.mjs <verified-numeric-telegram-id> <operator-approval-reference>");
 process.exitCode=1;
}else{
 const folder=await mkdtemp(join(tmpdir(),"emorva-founder-"));
 const code="emorva_"+randomBytes(32).toString("hex");
 const hash=createHash("sha256").update(code).digest("hex");
 const issued=Math.floor(Date.now()/1000);
 const sql="INSERT INTO staged_telegram_founder_pairings(token_hash,telegram_user_id,operator_reference,issued_at,expires_at) "+
  `VALUES('${hash}','${id}','${reference}',${issued},${issued+900});\n`;
 await writeFile(join(folder,"pairing-code.txt"),code+"\n",{mode:0o600,flag:"wx"});
 await writeFile(join(folder,"provision.sql"),sql,{mode:0o600,flag:"wx"});
 console.log("Private pairing files: "+folder);
 console.log("The code is valid for 15 minutes. Only provision.sql goes to the authorized D1 operator.");
}
