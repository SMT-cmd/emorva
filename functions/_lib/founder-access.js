import {ApiError} from "./auth.js";
import {emailEnabled,emailMember} from "./email-signin.js";
import {getFounder} from "./founder-signin.js";
import {getTelegramFounder} from "./telegram-web-session.js";

export function founderProvider(env){
 if(env.FOUNDER_TELEGRAM_SIGNIN_ENABLED==="true")return "telegram";
 if(env.FOUNDER_SUPABASE_SIGNIN_ENABLED==="true")return "supabase";
 return "google";
}

export async function founderAccess(request,env){
 const provider=founderProvider(env);
 if(provider==="telegram")return getTelegramFounder(request,env);
 if(provider==="google")return getFounder(request,env);

 const subject=env.FOUNDER_SUPABASE_SUBJECT;
 if(!emailEnabled(env)||!(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(subject??"")))
  throw new ApiError(404,"Founder sign-in is not active.");
 if(request.headers.has("authorization"))return null;
 const member=await emailMember(request,env);
 if(!member)return null;
 return env.DB.prepare(`SELECT i.member_id AS memberId FROM email_member_identities i
  JOIN staged_founder_roles f ON f.member_id=i.member_id
  WHERE i.member_id=? AND i.provider_subject=?`).bind(member.id,subject).first();
}
