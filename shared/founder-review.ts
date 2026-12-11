/** Route selectors are not authorization. Every read and write is founder-gated on the server. */
export const applicationPageSize=5;
const idPattern=/^[A-Za-z0-9_:-]{1,120}$/;
export function applicationReviewHash(id:string){return idPattern.test(id)?"#founder-application="+encodeURIComponent(id):"#founder-applications";}
export function applicationReviewId(hash:string):string|null{
 if(!hash.startsWith("#founder-application="))return null;
 try{const id=decodeURIComponent(hash.slice("#founder-application=".length));return idPattern.test(id)?id:null;}catch{return null;}
}
export function confirmedApplicationDecision(result:unknown):boolean{
 return !!result&&typeof result==="object"&&"ok" in result&&result.ok===true;
}
