export const crownGalleryCanonical='https://emorva.afrinethub.com.ng/crown';
export const crownGalleryPreviewUrl=crownGalleryCanonical+'?share=gallery-v2';
export const crownGalleryImage='https://emorva.afrinethub.com.ng/assets/emorva-crown-social-v1.jpg';
const title='Emorva Crown — Meet the Contestants';
const description='Explore approved contestants, support your favourite when voting is open, or enter free if you are an eligible woman aged 18 or older.';
const alt='Emorva Crown branded artwork on a wine and champagne-gold background, with no contestant photo.';
const metadata=(canonical,image)=>[
 ['property','og:type','website'],['property','og:site_name','Emorva Crown'],
 ['property','og:url',canonical],['property','og:title',title],['property','og:description',description],
 ['property','og:image',image],['property','og:image:secure_url',image],['property','og:image:type','image/jpeg'],['property','og:image:width','1200'],['property','og:image:height','630'],['property','og:image:alt',alt],
 ['name','twitter:card','summary_large_image'],['name','twitter:title',title],['name','twitter:description',description],['name','twitter:image',image],['name','twitter:image:alt',alt]
].map(([k,n,v])=>'<meta '+k+'="'+n+'" content="'+v+'">').join('\n');
// Rewrites only the known first-party HTML app shell's head. The SPA body,
// scripts, routing, session behavior and page CSP remain untouched.
export async function crownGalleryMetadata(response,request){
 if(request.method!=='GET'||response.status!==200||!/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type')||''))return response;
 const versioned=new URL(request.url).searchParams.get('share')==='gallery-v2';
 const canonical=versioned?crownGalleryPreviewUrl:crownGalleryCanonical,image=versioned?crownGalleryImage+'?v=gallery-v2':crownGalleryImage;
 const html=await response.clone().text();
 const replaced=html.replace(/<head\b[^>]*>[\s\S]*?<\/head>/i,head=>
  head.replace(/<meta\b[^>]*\b(?:property|name)=["'](?:og:|twitter:)[^"']+["'][^>]*>/gi,'')
  .replace(/<meta\b[^>]*\bname=["']description["'][^>]*>/gi,'')
  .replace(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi,'')
  .replace(/<title>[^<]*<\/title>/i,'<title>'+title+'</title>')
  .replace(/<\/head>/i,'<meta name="description" content="'+description+'">\n<link rel="canonical" href="'+canonical+'">\n'+metadata(canonical,image)+'\n</head>'));
 if(replaced===html)return response;
 const headers=new Headers(response.headers);headers.delete('content-length');headers.delete('etag');headers.delete('content-encoding');headers.set('cache-control','no-store');
 return new Response(replaced,{status:response.status,statusText:response.statusText,headers});
}
