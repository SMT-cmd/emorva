const LIMIT=15*1024*1024;
const types=new Set(["image/jpeg","image/png","image/webp","video/mp4","video/webm"]);
const result=status=>new Response(null,{status,headers:{"cache-control":"no-store"}});
async function bounded(body){
 if(!body)return null;
 const reader=body.getReader();
 const parts=[];let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>LIMIT){void reader.cancel().catch(()=>{});return null;}
   parts.push(value);
  }
 }finally{reader.releaseLock();}
 return size?new Blob(parts):null;
}

export function createScanner(send=fetch){
 return {async fetch(request,env){
  const url=new URL(request.url);
  if(url.origin!=="https://scanner.internal"||url.pathname!=="/v1/scan"||url.search)return result(404);
  if(request.method!=="POST")return result(405);
  const type=request.headers.get("content-type");
  if(!types.has(type)||Number(request.headers.get("content-length"))>LIMIT)return result(422);
  let endpoint;
  try{
   endpoint=new URL(env.SCANNER_ENDPOINT);
   if(endpoint.protocol!=="https:"||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw Error();
   if(typeof env.SCANNER_BEARER!=="string"||!env.SCANNER_BEARER.trim())throw Error();
  }catch{return result(503);}
  try{
   const blob=await bounded(request.body);
   if(!blob)return result(422);
   const response=await send(endpoint,{
    method:"POST",redirect:"manual",signal:AbortSignal.timeout(6_000),
    headers:{"content-type":type,authorization:"Bearer "+env.SCANNER_BEARER},body:blob,
   });
   if(response.body)void response.body.cancel().catch(()=>{});
   return result(response.status===204?204:response.status===422?422:503);
  }catch{return result(503);}
 }};
}

export default createScanner();
