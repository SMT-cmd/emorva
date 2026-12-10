import {responseError} from "../_lib/auth.js";
import {operatorRoles} from "../_lib/operations-access.js";
export async function onRequestGet({request,env}){
 try{return Response.json(await operatorRoles(request,env),{headers:{"cache-control":"private, no-store","vary":"Cookie"}});
 }catch(e){return responseError(e);}
}
