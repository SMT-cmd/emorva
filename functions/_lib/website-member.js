import {ApiError} from "./auth.js";
import {emailMember} from "./email-signin.js";
import {getWebMember} from "./telegram-web-session.js";

export async function getWebsiteMember(request,env){
 if(request.headers.has("authorization"))return null;
 const [telegram,email]=await Promise.all([getWebMember(request,env),emailMember(request,env)]);
 if(telegram&&email&&telegram.id!==email.id)throw new ApiError(409,"Sign out of the other website account first.");
 return telegram||email;
}
