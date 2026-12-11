/** Presentation only. Never grants an account, role, or age-verification privilege. */
export type EntryDevice={width:number;mobileAgent:boolean;touchOnly:boolean;installed:boolean};
const roots=new Set(["/","/index","/index.html","/website"]);
export function usesAppPresentation(device:EntryDevice):boolean{
 return device.installed||device.mobileAgent||device.touchOnly||device.width<768;
}
const invite=/^[A-Za-z0-9_-]{3,65}$/;
export function rootAppEntry(url:URL,device:EntryDevice):string|null{
 const path=url.pathname.replace(/\/$/,"")||"/";
 if(!roots.has(path)&&!(path==="/app"&&url.hash==="#join"))return null;
 const tokens=[...url.searchParams.getAll("join"),...url.searchParams.getAll("ref")];
 const hasInvite=tokens.length===1&&invite.test(tokens[0]);
 // Old signup bookmarks remain valid on every device.
 if(url.hash==="#join"){
  const q=new URLSearchParams({mode:"signup"});
  if(hasInvite)q.set("join",tokens[0]);
  return "/sign-in/email?"+q;
 }
 const telegram=/(?:^|[#?&])tgWebApp(?:Data|Version|Platform|StartParam)=/.test(url.search+url.hash);
 if(!usesAppPresentation(device)&&!telegram&&!hasInvite)return null;
 // Use a same-origin path and preserve launch/referral/deep-link parameters.
 // Do not interpret them as identity or authentication.
 return "/app"+url.search+url.hash;
}
export function mobileUserAgent(ua:string):boolean{
 return /Android|iPhone|iPad|iPod|Windows Phone|Opera Mini|Mobi/i.test(ua);
}
