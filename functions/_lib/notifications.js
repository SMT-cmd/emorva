// Notifications are best-effort. Never make the database transaction depend on delivery.
export async function notifyMember(env,memberId,text){
 if(!env.TELEGRAM_BOT_TOKEN||!env.DB)return false;
 const member=await env.DB.prepare("SELECT telegram_user_id FROM members WHERE id=? AND status<>'deleted'").bind(memberId).first();
 if(!member?.telegram_user_id)return false;
 try{
  const r=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({chat_id:member.telegram_user_id,text,disable_web_page_preview:true})
  });
  return r.ok;
 }catch{return false}
}
