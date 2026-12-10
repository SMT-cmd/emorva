import {CATALOG} from "../../_lib/catalog.js";
import {changeFreeAvailability} from "../../_lib/free-availability.js";
const GROUPS=[
 {id:"social",label:"Friendship & Social",items:["friends","activity","study","gaming"]},
 {id:"romance",label:"Dating & Romance",items:["casual","serious","private","marriage"]},
 {id:"adult",label:"Adult Connections",items:["fwb","noncommercial","sfmate"]},
 {id:"fitness",label:"Activities & Fitness",items:["jog","gym","travel","event"]},
 {id:"creators",label:"Creators & Networking",items:["creator"]}
];
const ngn=new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0});
function keyboard(rows){return {inline_keyboard:rows};}
function btn(text,callback_data){return {text,callback_data};}
async function telegram(env,method,body){
 const res=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
 if(!res.ok)console.error(JSON.stringify({event:"telegram_error",method,status:res.status}));
 return res.ok;
}
async function send(env,chatId,text,replyMarkup){
 return telegram(env,"sendMessage",{chat_id:chatId,text,reply_markup:replyMarkup,disable_web_page_preview:true});
}
function menu(env){
 const url=env.MINI_APP_URL||"https://emorva.pages.dev/app";
 if(!/^https:\/\/[^\s]+$/.test(url))throw Error("Invalid Mini App URL");
 return keyboard([[{text:"Open Emorva Mini App",web_app:{url}}],...GROUPS.map(group=>[btn(group.label,"group:"+group.id)]),[btn("How Emorva works","about")]]);
}
function infoFor(id){
 const item=CATALOG.find(x=>x.id===id);
 return item||null;
}
async function handleCallback(env,callback){
 const chatId=callback.message?.chat?.id;
 if(!chatId||callback.message?.chat?.type!=="private")return;
 await telegram(env,"answerCallbackQuery",{callback_query_id:callback.id});
 const data=callback.data||"";
 if(data==="back"){await send(env,chatId,"What kind of connection would you like to explore?",menu(env));return;}
 if(data==="about"){
  await send(env,chatId,"Emorva — Where chemistry begins.\n\nOur adult-only matching service is being built. Members will search using a free monthly allowance, and both people must agree before an introduction. We are NOT accepting payments or sharing contacts yet.",keyboard([[btn("Explore categories","back")]]));return;
 }
 if(data.startsWith("group:")){
  const group=GROUPS.find(x=>x.id===data.slice(6));
  if(!group)return;
  const options=group.items.map(id=>{
    const x=infoFor(id);return [btn(x.label+(x.ngn===null?"": " · "+ngn.format(x.ngn)),"intent:"+id)];
  });
  options.push([btn("‹ Back to categories","back")]);
  await send(env,chatId,group.label+"\n\nChoose an intention to learn more:",keyboard(options));return;
 }
 if(data.startsWith("intent:")){
  const intent=infoFor(data.slice(7));
  if(!intent)return;
  const appUrl="https://emorva.pages.dev/app?intent="+encodeURIComponent(intent.id);
  await send(env,chatId,intent.label+(intent.description?"\n"+intent.description:"")+(intent.ngn===null?"\nConnection fee not set yet.":"\nConnection fee at launch: "+ngn.format(intent.ngn))+"\n\nOpen Emorva to see this category. The fee is for the introduction after mutual interest. No payment is due now.",keyboard([[{text:"View in Emorva",web_app:{url:appUrl}}],[btn("Other connections","back")]]));return;
 }
}
export async function onRequestPost({request,env}){
 if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET)return Response.json({error:"Bot not configured"},{status:503});
 const actual=request.headers.get("X-Telegram-Bot-Api-Secret-Token")||"";
 if(actual!==env.TELEGRAM_WEBHOOK_SECRET)return new Response("Forbidden",{status:403});
 if(Number(request.headers.get("content-length")||"0")>200000)return new Response("Too large",{status:413});
 let data;
 try{data=await request.json();}
 catch{return new Response("Invalid JSON",{status:400});}
 try{
  if(data.callback_query)await handleCallback(env,data.callback_query);
  else if(data.message?.chat?.type==="private"&&data.message.chat.id){
   const chatId=data.message.chat.id;const userText=(data.message.text||"").trim();
   const availabilityCommand=/^\/(available|pause|availability)(?:@EmorvaBot)?$/i.exec(userText)?.[1]?.toLowerCase();
   if(availabilityCommand&&env.FREE_AVAILABILITY_ENABLED==="true"&&data.message.from?.id===chatId){
    const action=availabilityCommand==="available"?"start":availabilityCommand==="pause"?"pause":"status";
    const state=await changeFreeAvailability(env.DB,String(chatId),action);
    const message=state.eligible===false?"Verify your age and enable profile visibility first.":state.available
      ?(action==="start"?"Availability is on for 24 hours. No credits were charged. Use /pause to switch it off.":"Your availability is on. Use /pause to switch it off.")
      :"Availability is off. Use /available to switch it on without spending credits.";
    await send(env,chatId,message);
   }else if(/^\/(?:start|help)(?:\s|$)/i.test(userText)||!userText){
    await send(env,chatId,"Welcome to Emorva ♡\nWhere chemistry begins.\n\nExplore our connection types below. Private matchmaking is coming soon. Adults 18+ only.",menu(env));
   }else{
    await send(env,chatId,"Thanks for reaching out. Automated matching is not live yet. For now, explore the categories and proposed prices below.",menu(env));
   }
  }
  return new Response("OK",{status:200});
 }catch{
  console.error(JSON.stringify({event:"telegram_webhook_failure"}));
  return new Response("Temporary error",{status:503});
 }
}
export async function onRequestGet(){return new Response("Method not allowed",{status:405});}
