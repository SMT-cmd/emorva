/** Only explicit first-party app destinations; routing hints never grant access. */
const memberViews=new Set(["home","profile","discover","requests"]);
const profileSections=new Set(["details","availability","media","account","age","notifications","privacy","support","telegram","install"]);
const walletSections=new Set(["agent-workspace","your-wallet","credit-receipts","agent-sharing","wallet-topup","wallet-history","agent-contacts","agent-settings","agent-payout","agent-members"]);
const founderSections=new Set(["founder-today","founder-funding","founder-member-requests","founder-applications","founder-agents","founder-stock","founder-links","founder-issuance","founder-staff","founder-own-agent","founder-cash-pricing","founder-members","founder-account","founder-reviews","founder-community","founder-progress","founder-whatsapp"]);
const staffSections=new Set(["staff-home","trust-safety-queue","media-queue","support-queue","finance-queue"]);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function ageReviewId(hash:string):string|null{
 const prefix="#founder-reviews=";const id=hash.startsWith(prefix)?hash.slice(prefix.length):"";return uuid.test(id)?id:null;
}
export function safeAppDestination(raw:string|null|undefined):string|null{
 if(!raw||raw.length>512||!raw.startsWith("/")||raw.startsWith("//")||/[\\\x00-\x20]/.test(raw))return null;
 let u:URL;try{u=new URL(raw,"https://app.invalid");}catch{return null;}
 if(u.origin!=="https://app.invalid"||u.username||u.password)return null;
 const q=u.searchParams,h=u.hash.slice(1),p=u.pathname;
 if(p==="/app"){
  if([...q.keys()].some(k=>!['view','section','intent','from'].includes(k))||q.getAll('view').length>1||q.getAll('section').length>1||q.getAll('intent').length>1||q.getAll('from').length>1||(q.has('from')&&q.get('from')!=='crown')||q.has('intent')&&!/^[A-Za-z0-9_-]{1,40}$/.test(q.get('intent')!))return null;
  const view=q.get('view'),section=q.get('section');if(view&&!memberViews.has(view)||section&&(!profileSections.has(section)||view!=="profile"))return null;
  if(h&&!(["age-verification","private-details","profile-media"].includes(h)||h.startsWith("connection-")&&uuid.test(h.slice(11))))return null;
 }else if(p==="/crown"){
  // Preserve only the public contestant selection, never payment references or management routes.
  if(h==="replace-portrait"&&q.size)return null;
  if(h&&!["join-crown","replace-portrait","leaderboard","crown-rules","votes"].includes(h)||[...q.keys()].some(k=>!["round","entry","votes"].includes(k))||[...q.keys()].some(k=>q.getAll(k).length!==1))return null;
  if(q.size&&(!/^[a-z0-9-]{1,48}$/.test(q.get("round")??"")||!/^[a-z0-9-]{1,48}$/.test(q.get("entry")??"")||q.has("votes")&&!/^(?:[1-9]\d{0,2}|1000)$/.test(q.get("votes")??"")))return null;
 }else if(p==="/app/credits"){
  if([...q.keys()].some(k=>k!=="from"&&k!=="request")||q.getAll("request").length>1||(q.has("request")&&(q.get("from")!=="founder"||!uuid.test(q.get("request")??"")||h!=="agent-workspace"))||q.getAll("from").length>1||(q.has("from")&&!['founder','profile','discover','requests','home','agent'].includes(q.get("from")!)))return null;
  if(h&&!walletSections.has(h)){
   const context=new URLSearchParams(h);if([...context.keys()].some(k=>k!=="connection"&&k!=="credits")||context.getAll("connection").length!==1||!uuid.test(context.get("connection")??"")||context.getAll("credits").length>1||context.has("credits")&&!/^[1-9]\d{0,6}$/.test(context.get("credits")!))return null;
  }
 }else if(p==="/founder"){
  if(u.search||h&&!founderSections.has(h)&&!/^founder-application=[A-Za-z0-9_:%-]{1,360}$/.test(h)&&!ageReviewId(u.hash))return null;
 }else if(p==="/operations"){
  if(u.search||h&&!staffSections.has(h))return null;
 }else if(p==="/app/desk"){
  if(u.search||h&&!["availability","requests","wallet","details","register"].includes(h))return null;
 }else if(p==="/agents/apply"){
  if(u.search||h)return null;
 }else return null;
 return u.pathname+u.search+u.hash;
}
export function emailSigninDestination(raw:string|null,fallback:string){
 const safe=safeAppDestination(raw);return safe??fallback;
}
export function emailSigninHref(destination:string,role?:"founder"|"agent"){
 const q=new URLSearchParams();if(role)q.set("next",role);const safe=safeAppDestination(destination);if(safe)q.set("return",safe);return "/sign-in/email"+(q.size?"?"+q:"");
}
export function walletReturn(search:string){
 const q=new URLSearchParams(search);if(q.getAll("from").length!==1)return {href:"/app",label:"Back to Home"};
 switch(q.get("from")){
  case "founder":return q.has("request")?{href:"/founder#founder-member-requests",label:"Back to member requests"}:{href:"/founder#founder-today",label:"Back to Founder Home"};
  case "agent":return {href:"/agents/apply",label:"Back to agent application"};
  case "profile":return {href:"/app?view=profile",label:"Back to profile"};
  case "discover":return {href:"/app?view=discover",label:"Back to Discover"};
  case "requests":return {href:"/app?view=requests",label:"Back to Requests"};
  default:return {href:"/app",label:"Back to Home"};
 }
}
