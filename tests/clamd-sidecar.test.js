import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer,createConnection} from "node:net";
import {once} from "node:events";
import {createSidecar,scanClamd} from "../providers/media-scan/clamd-sidecar.mjs";

test("private sidecar authenticates, frames ClamD INSTREAM and fails closed",async t=>{
 const contents=Buffer.from("synthetic PNG bytes");
 const chunks=[];
 let requestCount=0, daemonReply="stream: OK\0";
 const daemon=createServer(socket=>{
  socket.on("error",()=>{});
  let bytes=Buffer.alloc(0);
  let received=false;
  socket.on("data",part=>{
   bytes=Buffer.concat([bytes,part]);
   if(received||bytes.length<10)return;
   let offset=10;
   while(offset+4<=bytes.length){
    const size=bytes.readUInt32BE(offset);offset+=4;
    if(size===0){received=true;break;}
    if(size>bytes.length-offset)return;
    offset+=size;
   }
   if(!received)return;
   chunks.push(bytes);
   requestCount++;
   socket.end(daemonReply);
  });
 });
 daemon.listen(0,"127.0.0.1");await once(daemon,"listening");t.after(()=>daemon.close());
 const secret="synthetic-test-only-secret-value-not-real";
 const sidecar=createSidecar({secret,socketPath:"/unused-test-socket",scan:(body,path,signal)=>
  scanClamd(body,path,signal,()=>createConnection({host:"127.0.0.1",port:daemon.address().port}))});
 sidecar.listen(0,"127.0.0.1");await once(sidecar,"listening");t.after(()=>sidecar.close());
 const url="http://127.0.0.1:"+sidecar.address().port+"/scan";
 const req=(headers={})=>fetch(url,{method:"POST",headers:{"content-type":"image/png",authorization:"Bearer "+secret,...headers},body:contents});
 assert.equal((await req({authorization:"Bearer wrong"})).status,401);
 assert.equal((await req({"content-type":"text/html"})).status,422);
 assert.equal(requestCount,0);
 assert.equal((await req()).status,204);
 const received=chunks[0];
 assert.deepEqual(received.subarray(0,10),Buffer.from("zINSTREAM\0"));
 const payload=[];let offset=10;
 for(let size=received.readUInt32BE(offset);size;size=received.readUInt32BE(offset)){
  offset+=4;payload.push(received.subarray(offset,offset+size));offset+=size;
 }
 assert.deepEqual(Buffer.concat(payload),contents);
 assert.equal(offset+4,received.length);
 daemonReply="stream: Synthetic FOUND\0";
 assert.equal((await req()).status,422);
 daemonReply="stream: INSTREAM size limit exceeded ERROR\0";
 assert.equal((await req()).status,503);
 daemonReply="stream: OK";
 assert.equal((await req()).status,503);
 daemonReply="stream: unrecognized response\0";
 assert.equal((await req()).status,503);
});
