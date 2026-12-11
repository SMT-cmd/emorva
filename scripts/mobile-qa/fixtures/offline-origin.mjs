import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname,resolve,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {once} from "node:events";

const dist=fileURLToPath(new URL("../../../dist/",import.meta.url));
const types={".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".json":"application/json",".webmanifest":"application/manifest+json",".png":"image/png",".webp":"image/webp",".svg":"image/svg+xml"};

// A browser's simulated offline toggle may not affect the separate service worker
// process. Disconnect the neutral app entry on an actual loopback server instead.
export async function createOfflineOrigin(){
 let disconnected=false;
 const server=createServer(async(req,res)=>{
  if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405).end();return;}
  try{
   const path=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
   if(disconnected&&(path==="/app"||path==="/app/")){req.socket.destroy();return;}
   if(path.startsWith("/api/")){res.writeHead(404).end();return;}
   const local=resolve(dist,"."+path+(path.endsWith("/")?"index.html":""));
   if(!local.startsWith(resolve(dist)+sep)){res.writeHead(404).end();return;}
   const file=path==="/app"?resolve(dist,"index.html"):local;
   const body=await readFile(file);
   res.writeHead(200,{"content-type":types[extname(file)]||"application/octet-stream","cache-control":"no-store"});
   res.end(req.method==="HEAD"?undefined:body);
  }catch{res.writeHead(404).end();}
 });
 server.listen(0,"127.0.0.1");
 await once(server,"listening");
 return {
  origin:"http://127.0.0.1:"+server.address().port,
  setOffline(value){disconnected=value;},
  async close(){server.closeAllConnections();const closed=once(server,"close");server.close();await closed;},
 };
}
