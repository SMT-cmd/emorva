/** The public route supports FLY-scoped sharing explicitly. Never infer an
 * agent's identity from profile details or copy arbitrary search parameters. */
export function approvedCrownShareUrl(
 entry: { signedIn?:boolean; mine?:string; round?:string; slug?:string } | null | undefined,
 origin:string,
 agentInvite:string|null,
){
 if(!entry?.signedIn||entry.mine!=="approved"||!entry.round||!entry.slug||
   ![entry.round,entry.slug].every(v=>/^[a-z0-9-]{1,48}$/.test(v)))return "";
 const url=new URL("/vote/"+entry.round+"/"+entry.slug,origin);
 if(agentInvite==="fyl-connect")url.searchParams.set("agentInvite","fyl-connect");
 return url.href;
}

export function crownSupportMessage(url:string,mode:"paid"|"practice"|"closed"){
 if(mode==="paid")return "Hi! I’m participating in Emorva Crown and would love your support. A minimum of 2 votes (₦100) helps, or any amount you choose. Support is completely optional. Vote for me here: "+url;
 if(mode==="practice")return "Hi! I’m participating in an Emorva Crown practice round. Take a look at my entry here: "+url;
 return "Hi! I’m participating in Emorva Crown and would love your support. View my approved entry here: "+url;
}

export function crownWhatsAppShare(message:string){
 return "https://wa.me/?text="+encodeURIComponent(message);
}
