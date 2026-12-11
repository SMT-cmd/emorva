/** Presentation classifications only; these do not confer access or change HTTP responses. */
export type FeedbackKind="loading"|"empty"|"no-results"|"validation"|"upload"|"saving"|"error"|"locked"|"forbidden"|"expired"|"success"|"info"|"offline"|"timeout"|"rate-limit"|"method"|"server"|"missing";
export function feedbackKind(status:number,offline=false):FeedbackKind {
 if(offline)return "offline";
 switch(status){
  case 400:case 422:return "validation";
  case 401:case 410:return "expired";
  case 403:return "forbidden";
  case 404:return "missing";
  case 405:return "method";
  case 408:case 504:return "timeout";
  case 409:case 423:case 503:return "locked";
  case 429:return "rate-limit";
  default:return status>=500?"server":"error";
 }
}
export function feedbackTitle(kind:FeedbackKind){
 switch(kind){
  case "validation":return "Check your details";
  case "expired":return "Your session or code has expired";
  case "forbidden":return "This action isn’t available to your account";
  case "missing":return "This item isn’t available";
  case "method":return "This action isn’t supported here";
  case "timeout":return "Emorva is taking longer than expected";
  case "rate-limit":return "Too many attempts";
  case "locked":return "This action is unavailable";
  case "server":return "Something went wrong on our side";
  case "offline":return "You’re offline";
  default:return "We couldn’t complete that request";
 }
}
