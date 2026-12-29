import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {onRequest} from '../functions/_middleware.js';
import {crownGalleryCanonical,crownGalleryImage,crownGalleryPreviewUrl} from '../functions/_lib/crown-gallery-metadata.js';
test('Crown gallery publishes branded OG metadata without contestant identity and preserves shell',async()=>{
 const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const next=()=>new Response(source,{headers:{'content-type':'text/html','content-security-policy':"default-src 'self'",etag:'old'}});
 const response=await onRequest({env:{},request:new Request(crownGalleryCanonical+'#leaderboard'),next});
 const html=await response.text();
 assert.equal(response.status,200);assert.equal(response.headers.get('content-security-policy'),"default-src 'self'");assert.equal(response.headers.get('etag'),null);
 assert.match(html,/og:url" content="https:\/\/emorva.afrinethub.com.ng\/crown"/);
 assert.match(html,/og:title" content="Emorva Crown/);assert.match(html,/twitter:card" content="summary_large_image"/);
 assert.ok(html.includes(crownGalleryImage));assert.equal((html.match(/property="og:image"/g)||[]).length,1);
 assert.doesNotMatch(html,/emorva-social-v1.jpg|\/api\/crown\?photo=/);
 assert.equal(html.slice(html.indexOf('<body>')),source.slice(source.indexOf('<body>')));
 assert.equal(await (await onRequest({env:{},request:new Request('https://emorva.afrinethub.com.ng/'),next})).text(),source);
 const bytes=readFileSync(new URL('../public/assets/emorva-crown-social-v1.jpg',import.meta.url));assert.ok(bytes.length>10000&&bytes[0]===255&&bytes[1]===216);
});

test('versioned gallery URL has matching distinct canonical, OG and image cache key',async()=>{
 const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const next=()=>new Response(source,{headers:{'content-type':'text/html'}});
 const result=await onRequest({env:{},request:new Request(crownGalleryPreviewUrl+'#leaderboard'),next});
 const html=await result.text();assert.equal(result.status,200);
 assert.ok(html.includes('property="og:url" content="'+crownGalleryPreviewUrl+'"'));
 assert.ok(html.includes('rel="canonical" href="'+crownGalleryPreviewUrl+'"'));
 assert.ok(html.includes('property="og:image" content="'+crownGalleryImage+'?v=gallery-v2"'));
 assert.equal(html.slice(html.indexOf('<body>')),source.slice(source.indexOf('<body>')));
});
