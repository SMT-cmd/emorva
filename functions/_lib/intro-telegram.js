import {ApiError} from "./auth.js";
import {introExchangeEnabled} from "./intro-exchange.js";
import {websiteConnectionsTracked} from "./website-connections.js";

export const introTelegramRequired=env=>websiteConnectionsTracked(env)&&introExchangeEnabled(env);
export const hasLinkedTelegram=member=>typeof member?.telegram_user_id==="string"&&member.telegram_user_id.length>0;
export const introTelegramSql=alias=>"COALESCE("+alias+".telegram_user_id,'')<>''";

export function requireIntroTelegram(env,member){
 if(introTelegramRequired(env)&&!hasLinkedTelegram(member))
  throw new ApiError(403,"Link Telegram in your Emorva profile before continuing.");
}
