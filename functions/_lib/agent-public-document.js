import {publicAgentSlug,publicAgentPageEnabled,canonicalReferralOrigin} from "./agent-public-pages.js";
import {validPublicAgentSlug} from "../../shared/agent-public-slug.js";
const headers={"content-type":"text/html; charset=utf-8","cache-control":"private, no-store",
 "x-content-type-options":"nosniff","referrer-policy":"no-referrer","x-robots-tag":"noindex, nofollow",
 "content-security-policy":"default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
 "permissions-policy":"camera=(), microphone=(), geolocation=(), payment=()"};
const shell=(content,title)=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+' | Emorva</title><link rel="stylesheet" href="/startup.css"><link rel="stylesheet" href="/agent-public.css"></head><body><main class="agent-public"><header><a aria-label="Emorva home" href="/"><img src="/assets/emorva-mark.png" width="40" height="40" alt=""><span class="agent-public-wordmark">emorva<span aria-hidden="true">.</span></span></a><a href="/safety">Safety &amp; help</a></header>'+content+'<footer><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/how-it-works">How it works</a></footer></main></body></html>';
export async function publicAgentDocument({env,request},slug){
 if(!publicAgentPageEnabled(env)||new URL(request.url).origin!==canonicalReferralOrigin(env)||!validPublicAgentSlug(slug))return null;
 let row;
 try{row=await publicAgentSlug(env,slug)}catch{return new Response(request.method==="HEAD"?null:shell('<section><h1>Invitation temporarily unavailable</h1><p>Please try again shortly.</p></section>',"Invitation unavailable"),{status:503,headers})}
 if(!row)return null;
 if(!["GET","HEAD"].includes(request.method))return new Response(null,{status:405,headers:{...headers,Allow:"GET, HEAD"}});
 // Only the slug the agent explicitly published is interpolated; no private identity, roster or contact details.
 const safe=row.slug;
 if(!validPublicAgentSlug(safe)||safe!==slug)return null;
 const signup="/sign-in/email?agent="+encodeURIComponent(safe)+"&amp;mode=signup",login="/sign-in/email?agent="+encodeURIComponent(safe)+"&amp;mode=login";
 const content='<section class="agent-public-card"><p class="agent-public-kicker">Approved agent invitation</p><div class="agent-public-main"><p class="agent-public-slug">@'+safe+'</p><h1>Make a meaningful connection.</h1><p>Join Emorva through this approved agent. Create your own account and complete your profile and required verification. Discover people respectfully, and decide for yourself who you want to connect with.</p><div class="agent-public-actions"><a href="'+signup+'">Create your account</a><a href="'+login+'">Already a member? Sign in</a></div><p class="agent-public-note">Your account will be linked to this agent only with your consent. If you already have an agent, your assignment will not change. You must be 18 or older.</p></div></section>';
 return new Response(request.method==="HEAD"?null:shell(content,"Join through an Emorva agent"),{status:200,headers});
}
