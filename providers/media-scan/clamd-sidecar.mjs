import {createServer} from "node:http";
import {createConnection} from "node:net";
import {createHash,timingSafeEqual} from "node:crypto";
import {isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";

const MAX_BYTES=15*1024*1024;
const MIME=new Set(["image/jpeg","image/png","image/webp","video/mp4","video/webm"]);
const hash=value=>createHash("sha256").update(value).digest();
class RejectedInput extends Error {}

// ClamD's zINSTREAM reply is NUL-terminated. An incomplete or unknown reply never passes.
export function verdict(reply){
 if(reply==="stream: OK")return 204;
 if(/^stream: [^\r\n\0]{1,200} FOUND$/.test(reply))return 422;
 return 503;
}

export function scanClamd(chunks,path,signal,connect=createConnection){
 return new Promise((resolve,reject)=>{
  if(signal.aborted)return reject(signal.reason);
  const socket=connect({path});
  let assembled=Buffer.alloc(0),finished=false;
  const finish=(error,value)=>{
   if(finished)return;
   finished=true;
   signal.removeEventListener("abort",abort);
   socket.destroy();
   if(error)reject(error);
   else resolve(value);
  };
  const abort=()=>finish(signal.reason);
  signal.addEventListener("abort",abort,{once:true});
  socket.once("error",error=>finish(error));
  socket.once("end",()=>finish(new Error("Incomplete scanner response")));
  socket.once("close",()=>finish(new Error("Scanner closed prematurely")));
  socket.on("data",data=>{
   if(assembled.length+data.length>256)return finish(new Error("Unexpected scanner response"));
   assembled=Buffer.concat([assembled,data]);
   const end=assembled.indexOf(0);
   if(end===-1)return;
   finish(null,end===assembled.length-1?verdict(assembled.subarray(0,end).toString("utf8")):503);
  });
  socket.once("connect",()=>{
   socket.write("zINSTREAM\0");
   for(const chunk of chunks){
    const length=Buffer.alloc(4);
    length.writeUInt32BE(chunk.length);
    socket.write(length);
    socket.write(chunk);
   }
   socket.write(Buffer.alloc(4));
  });
 });
}

async function readBody(req,signal){
 const chunks=[];
 let size=0;
 for await(const part of req.iterator({destroyOnReturn:false})){
  signal.throwIfAborted();
  size+=part.length;
  if(size>MAX_BYTES)throw new RejectedInput("Size limit");
  if(part.length)chunks.push(part);
 }
 if(!size)throw new RejectedInput("Empty body");
 return chunks;
}

export function createSidecar({secret,socketPath,scan=scanClamd,limit=4,timeoutMs=4_500}){
 if(typeof secret!=="string"||!/^\S{32,256}$/.test(secret))throw new TypeError("Set a dedicated scanner bearer secret (32–256 non-whitespace characters).");
 if(typeof socketPath!=="string"||!isAbsolute(socketPath))throw new TypeError("Set an absolute ClamD Unix socket path.");
 if(!Number.isInteger(limit)||limit<1||limit>16||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>5_000)throw new TypeError("Invalid scanner limits.");
 const expected=hash("Bearer "+secret);
 let active=0;
 return createServer({maxHeaderSize:8192,requestTimeout:timeoutMs,headersTimeout:timeoutMs,connectionsCheckingInterval:1000},async(req,res)=>{
  function reply(status){
   if(res.destroyed||res.writableEnded)return;
   res.writeHead(status,{"cache-control":"no-store",connection:"close","content-length":"0"});
   res.end();
  }
  if(req.url!=="/scan")return reply(404);
  if(req.method!=="POST")return reply(405);
  if(!timingSafeEqual(hash(req.headers.authorization??""),expected))return reply(401);
  if(!MIME.has(req.headers["content-type"])||Number(req.headers["content-length"])>MAX_BYTES)return reply(422);
  if(active>=limit)return reply(503);
  const abort=new AbortController();
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(timeoutMs)]);
  res.once("close",()=>abort.abort());
  const onAbort=()=>reply(503);
  signal.addEventListener("abort",onAbort,{once:true});
  active++;
  try{
   const chunks=await readBody(req,signal);
   const status=await scan(chunks,socketPath,signal);
   reply(status===204||status===422?status:503);
  }catch(error){reply(error instanceof RejectedInput?422:503);}
  finally{active--;signal.removeEventListener("abort",onAbort);}
 });
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.env.SCANNER_PORT??8788);
 if(!Number.isInteger(port)||port<1024||port>65535)throw new RangeError("Invalid scanner port.");
 createSidecar({secret:process.env.SCANNER_BEARER,socketPath:process.env.CLAMD_SOCKET??"/run/clamav/clamd.ctl"}).listen(port,"127.0.0.1",()=>{
  console.log("Media scanner listening on loopback.");
 });
}
