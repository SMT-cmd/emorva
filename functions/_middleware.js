import {recordFlow} from "./_lib/flow-counts.js";
import {crownGalleryMetadata} from "./_lib/crown-gallery-metadata.js";
import {namedRecruitmentResponse} from "./_lib/agent-recruitment-links.js";
import {publicAgentDocument} from "./_lib/agent-public-document.js";
// Match declared automated clients, not browser names, traffic fingerprints, or IP guesses.
// No extra asset fetches. Preserve checkout, webhooks, onboarding and user sessions.
const aiCrawler=/(?:^|[^a-z0-9_-])(?:GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-SearchBot|Claude-User|Google-Extended|CCBot|Bytespider|PerplexityBot|Perplexity-User|Amazonbot|Applebot-Extended|Meta-ExternalAgent|Meta-ExternalFetcher|cohere-ai|YouBot|Diffbot|ImagesiftBot|Webz\.io-Extended)(?=$|[^a-z0-9_-])/i;
const notice="Emorva prohibits unauthorized automated collection, scraping, AI reuse, and mirroring. See /terms#automated-use.\n";
// Keep these explicit client routes in sync with App.tsx and Site.tsx; the
// routing tests verify the list against both entry points.
const pageRoutes=new Set([
 "/","/crown","/website","/discover","/how-it-works","/safety","/creators","/about","/privacy","/terms","/early-access",
 "/intro-payment-return","/app","/app/credits","/app/desk","/operations","/sign-in/email","/sign-in/telegram","/founder","/agents/apply",
 // Cloudflare's root and offline asset aliases retain their existing behavior.
 "/index","/index.html","/app-offline","/app-offline/index","/app-offline/index.html",
]);
// Explicit method policies are restricted to routes whose allowed methods are
// known. Other API endpoints keep their own handlers, content types and gates.
const apiMethods=new Map();
apiMethods.set("/api/telegram/album","GET, HEAD, POST");
for(const name of ["age-assurance","age-declaration","contact-consent","credits","demographics","email-signin","finance-operations","founder-operations","founder-cash-pricing","founder-signin","founder-workspace","free-availability","introductions","me","media-moderation","member-blocking","member-report","member-support","notification-preferences","private-profile","profile-media","report-review","support-review","telegram-account-link","telegram-founder-pairing","telegram-web-signin"])apiMethods.set("/api/"+name,"GET, HEAD, POST");
for(const name of ["catalog","connection-quote","connection-receipt","health","operations-access","wallet"])apiMethods.set("/api/"+name,"GET, HEAD");
for(const name of ["agent-onboarding-link","early-access","intro-decision","intro-build-wave","intro-build-wave-events","introduction-decision","search","telegram/webhook","website-checkout"])apiMethods.set("/api/"+name,"POST");
apiMethods.set("/api/member-invitations","POST");
apiMethods.set("/api/paystack-events","POST");
apiMethods.set("/api/agent-public-page","GET, HEAD, POST");
apiMethods.set("/api/agent-public-join","GET, HEAD, POST");
apiMethods.set("/api/agent-payout","GET, HEAD, POST");
apiMethods.set("/api/manual-intro-payables","GET, HEAD, POST");
apiMethods.set("/api/browser-alerts","GET, HEAD, POST");
apiMethods.set("/api/reviews","POST");
apiMethods.set("/api/agent-roster","GET, HEAD, POST");
apiMethods.set("/api/crown-notify","POST");
apiMethods.set("/api/crown-build-wave-events","POST");
apiMethods.set("/api/crown","GET, HEAD, POST");
apiMethods.set("/api/crown-payment-status","POST");
apiMethods.set("/api/crown-agent-surplus","GET, HEAD, POST");
apiMethods.set("/api/agent-signup-provenance","GET, HEAD, POST");
apiMethods.set("/api/availability","GET, HEAD, POST, DELETE");
const documentPaths=new Set([...pageRoutes].filter(path=>!path.startsWith("/index")&&!path.startsWith("/app-offline")));
function pageMethodNotAllowed(path){
 const headers={"content-type":"text/html; charset=utf-8","cache-control":"private, no-store","Allow":"GET, HEAD","x-content-type-options":"nosniff","referrer-policy":"no-referrer","permissions-policy":"camera=(), microphone=(), geolocation=(), payment=()","x-robots-tag":"noindex, nofollow","content-security-policy":"default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors "+(path==="/app"||path.startsWith("/app/")?"https://web.telegram.org":"'none'")};
 return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Method not allowed | Emorva</title><link rel="stylesheet" href="/startup.css"></head><body><main class="startup-screen startup-http-error"><section class="startup-panel startup-recovery"><p class="startup-brand"><img src="/assets/emorva-mark.png" width="42" height="42" alt="">emorva<span>.</span></p><p>405 · Method not allowed</p><h1>This action isn't supported here</h1><p>Open the page again using its link. Your request was not submitted.</p><div class="startup-actions"><a href="/app">Back to app</a><a href="/safety">Safety &amp; help</a></div></section></main></body></html>`,{status:405,headers});
}
export async function onRequest(context){
 const {request}=context;
 const {pathname}=new URL(request.url);
 const read=request.method==="GET"||request.method==="HEAD";
 // Keep published instructions readable to crawlers and do not intercept provider actions.
 if(read&&pathname!=="/robots.txt"&&aiCrawler.test(request.headers.get("user-agent")||"")){
  return new Response(request.method==="HEAD"?null:notice,{status:403,headers:{"content-type":"text/plain; charset=utf-8","cache-control":"private, no-store","vary":"User-Agent","x-content-type-options":"nosniff"}});
 }
 const canonical=pathname.replace(/\/$/,"")||"/";
 const allowed=apiMethods.get(canonical);
 if(allowed&&!allowed.split(", ").includes(request.method)){
  const json=canonical!=="/api/telegram/webhook";
  const headers={"content-type":json?"application/json; charset=utf-8":"text/plain; charset=utf-8","Allow":allowed,"cache-control":"private, no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer"};
  return new Response(request.method==="HEAD"?null:json?JSON.stringify({error:"Method not allowed."}):"Method not allowed",{status:405,headers});
 }
 if(!read&&documentPaths.has(canonical))return pageMethodNotAllowed(canonical);
 if(read){
  const crownAgent=/^\/([a-z][a-z0-9-]{2,39})\/crown$/.exec(canonical);
  if(crownAgent){
   const invited=await namedRecruitmentResponse(context,crownAgent[1],true);
   if(invited)return invited;
  }
  if(!pageRoutes.has(canonical)&&/^\/[a-z][a-z0-9-]{2,39}$/.test(pathname)){
   const viaCrown=new URL(request.url).searchParams.get("return")==="/crown";
   if(viaCrown){const invited=await namedRecruitmentResponse(context,pathname.slice(1));if(invited)return invited;}
   const agentPage=await publicAgentDocument(context,pathname.slice(1));
   if(agentPage)return agentPage;
   const invited=await namedRecruitmentResponse(context,pathname.slice(1));
   if(invited)return invited;
  }
 }
 let next;
 try{next=await context.next()}catch(error){recordFlow(context,canonical,500);throw error}
 recordFlow(context,canonical,next.status);
 if(canonical==="/crown"&&read)return crownGalleryMetadata(next,request);
 // Pages' default SPA fallback may return the app shell with 200. The shell
 // already renders the branded missing-page UI, so correct only its status
 // and prevent caching without changing the body, CSP, or other metadata.
 if(!read||next.status!==200||/^\/vote\/[a-z0-9-]{1,48}\/[a-z0-9-]{1,48}$/.test(canonical)||pageRoutes.has(pathname.replace(/\/$/,"")||"/")||
  /^\/(?:api|a)(?:\/|$)/.test(pathname)||!/^text\/html(?:\s*;|$)/i.test(next.headers.get("content-type")||""))return next;
 const headers=new Headers(next.headers);
 headers.set("cache-control","private, no-store");
 return new Response(request.method==="HEAD"?null:next.body,{status:404,headers});
}
