// Notifications are best-effort. Never make the database transaction depend on delivery.
export async function notifyMember(env,memberId,text){
 if(env.TELEGRAM_MEMBER_NOTIFICATIONS_ENABLED!=="true"||!env.TELEGRAM_BOT_TOKEN||!env.DB)return false;
 try{
  const member=await env.DB.prepare("SELECT m.telegram_user_id FROM members m JOIN staged_website_notification_optins o ON o.member_id=m.id WHERE m.id=? AND m.status='active' AND m.adult_assurance_status='passed'").bind(memberId).first();
  if(!member?.telegram_user_id)return false;
  const r=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({chat_id:member.telegram_user_id,text,disable_web_page_preview:true})
  });
  return r.ok;
 }catch{return false}
}
