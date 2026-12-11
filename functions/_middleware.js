// Match declared automated clients, not browser names, traffic fingerprints, or IP guesses.
// Deliberately avoid I/O and preserve checkout, webhooks, and user sessions.
const aiCrawler=/(?:^|[^a-z0-9_-])(?:GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-SearchBot|Claude-User|Google-Extended|CCBot|Bytespider|PerplexityBot|Perplexity-User|Amazonbot|Applebot-Extended|Meta-ExternalAgent|Meta-ExternalFetcher|cohere-ai|YouBot|Diffbot|ImagesiftBot|Webz\.io-Extended)(?=$|[^a-z0-9_-])/i;
const notice="Emorva prohibits unauthorized automated collection, scraping, AI reuse, and mirroring. See /terms#automated-use.\n";
export function onRequest(context){
 const {request}=context;
 // Keep published instructions readable to crawlers and do not intercept provider actions.
 if((request.method==="GET"||request.method==="HEAD")&&new URL(request.url).pathname!=="/robots.txt"&&aiCrawler.test(request.headers.get("user-agent")||"")){
  return new Response(request.method==="HEAD"?null:notice,{status:403,headers:{"content-type":"text/plain; charset=utf-8","cache-control":"private, no-store","vary":"User-Agent","x-content-type-options":"nosniff"}});
 }
 return context.next();
}
