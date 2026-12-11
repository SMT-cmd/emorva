// Match declared automated clients, not browser names, traffic fingerprints, or IP guesses.
// No extra asset fetches. Preserve checkout, webhooks, onboarding and user sessions.
const aiCrawler=/(?:^|[^a-z0-9_-])(?:GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-SearchBot|Claude-User|Google-Extended|CCBot|Bytespider|PerplexityBot|Perplexity-User|Amazonbot|Applebot-Extended|Meta-ExternalAgent|Meta-ExternalFetcher|cohere-ai|YouBot|Diffbot|ImagesiftBot|Webz\.io-Extended)(?=$|[^a-z0-9_-])/i;
const notice="Emorva prohibits unauthorized automated collection, scraping, AI reuse, and mirroring. See /terms#automated-use.\n";
// Keep these explicit client routes in sync with App.tsx and Site.tsx; the
// routing tests verify the list against both entry points.
const pageRoutes=new Set([
 "/","/discover","/how-it-works","/safety","/creators","/about","/privacy","/terms","/early-access",
 "/app","/app/credits","/app/desk","/operations","/sign-in/email","/sign-in/telegram","/founder","/agents/apply",
 // Cloudflare's root and offline asset aliases retain their existing behavior.
 "/index","/index.html","/app-offline","/app-offline/index","/app-offline/index.html",
]);
export async function onRequest(context){
 const {request}=context;
 const {pathname}=new URL(request.url);
 const read=request.method==="GET"||request.method==="HEAD";
 // Keep published instructions readable to crawlers and do not intercept provider actions.
 if(read&&pathname!=="/robots.txt"&&aiCrawler.test(request.headers.get("user-agent")||"")){
  return new Response(request.method==="HEAD"?null:notice,{status:403,headers:{"content-type":"text/plain; charset=utf-8","cache-control":"private, no-store","vary":"User-Agent","x-content-type-options":"nosniff"}});
 }
 const next=await context.next();
 // Pages' default SPA fallback may return the app shell with 200. The shell
 // already renders the branded missing-page UI, so correct only its status
 // and prevent caching without changing the body, CSP, or other metadata.
 if(!read||next.status!==200||pageRoutes.has(pathname.replace(/\/$/,"")||"/")||
  /^\/(?:api|a)(?:\/|$)/.test(pathname)||!/^text\/html(?:\s*;|$)/i.test(next.headers.get("content-type")||""))return next;
 const headers=new Headers(next.headers);
 headers.set("cache-control","private, no-store");
 return new Response(request.method==="HEAD"?null:next.body,{status:404,headers});
}
