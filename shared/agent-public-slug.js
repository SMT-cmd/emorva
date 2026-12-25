const format=/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
// Protect existing and anticipated application, authority, infrastructure and support routes.
const reserved=new Set("a api assets icons app index appoffline favicon startup robots sitemap crown vote website discover howitworks safety creators about privacy terms earlyaccess intropaymentreturn operations signin founder agents apply account admin administrator support help contact payments payment checkout receipts receipt login logout signup register settings dashboard legal security official emorva emorvaadmin emorvasupport telegram webhook auth staff team owner moderator finance billing password reset downloads public static manifest sw health status email cloudflare paystack kora buildwave root system www".split(" "));
export function validPublicAgentSlug(slug){
 if(typeof slug!=="string"||slug.length<3||slug.length>40||!format.test(slug))return false;
 const compact=slug.replaceAll("-","");
 // Reserve official-looking route variants and mixed Unicode/percent encodings.
 if(reserved.has(compact)||/^(?:emorva|admin|official|support|security|paystack|cloudflare|founder|moderator)/.test(compact))return false;
 return true;
}
