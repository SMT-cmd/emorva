// First-party navigation only. The fragment is an editable reminder, not a
// payment amount, a proof of ownership, or an authorization to send a top-up.
const connectionIdPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const amountPattern=/^[1-9][0-9]{0,6}$/;
const validId=(id:string|null):id is string=>id!==null&&connectionIdPattern.test(id);
const validAmount=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<=1_000_000;

export function checkoutWalletLink(connectionId:string,shortfall:number){
 if(!validId(connectionId))return "/app/credits";
 const context=new URLSearchParams({connection:connectionId});
 if(validAmount(shortfall))context.set("credits",String(shortfall));
 return "/app/credits#"+context;
}

export function checkoutWalletContext(hash:string){
 if(!hash.startsWith("#")||hash.length>80)return null;
 const context=new URLSearchParams(hash.slice(1));
 if(context.getAll("connection").length!==1||context.getAll("credits").length>1)return null;
 const connectionId=context.get("connection"),amount=context.get("credits");
 if(!validId(connectionId))return null;
 const suggested=amount!==null&&amountPattern.test(amount)&&validAmount(Number(amount))?amount:"";
 return {connectionId,suggested};
}

export function checkoutConnectionReturn(connectionId:string){
 return "/app?view=requests"+(validId(connectionId)?"#connection-"+connectionId:"");
}

export function checkoutConnectionTarget(hash:string){
 if(!hash.startsWith("#connection-"))return null;
 const id=hash.slice("#connection-".length);
 return validId(id)?id:null;
}
