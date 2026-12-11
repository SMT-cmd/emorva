import {ApiError} from "./auth.js";

const whatsappPattern=/^\+[1-9][0-9]{7,14}$/;
const telegramPattern=/^[a-z][a-z0-9_]{3,30}[a-z0-9]$/;
const topupMessage="Hi, I’d like to ask about Emorva credits.";

function phone(value){
 if(typeof value!=="string"||value.length>40)return null;
 const clean=value.trim().replace(/[ ()-]/g,"");
 return whatsappPattern.test(clean)?clean:null;
}
function handle(value){
 if(typeof value!=="string"||value.length>40)return null;
 const clean=value.trim().replace(/^@/,"").toLowerCase();
 return telegramPattern.test(clean)?clean:null;
}
const absent=value=>value===undefined||value===null||value==="";

export function contactInput(values){
 const whatsapp=absent(values.whatsapp)?null:phone(values.whatsapp);
 const telegram=absent(values.telegram)?null:handle(values.telegram);
 if(!absent(values.whatsapp)&&!whatsapp)throw new ApiError(400,"Enter a WhatsApp number with its country code, for example +234 801 234 5678.");
 if(!absent(values.telegram)&&!telegram)throw new ApiError(400,"Enter your Telegram username, not a link or phone number.");
 return {whatsapp,telegram};
}
export function contactLinks(values){
 const whatsapp=typeof values?.whatsapp==="string"&&whatsappPattern.test(values.whatsapp)
  ?"https://wa.me/"+values.whatsapp.slice(1)+"?text="+encodeURIComponent(topupMessage):null;
 const telegram=typeof values?.telegram==="string"&&telegramPattern.test(values.telegram)
  ?"https://t.me/"+values.telegram:null;
 return {whatsapp,telegram};
}
