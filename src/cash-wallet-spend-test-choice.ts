const id=/^ws-test-[a-zA-Z0-9_-]{16,100}$/;
const host=/^https:\/\/emorva-wallet-test-[a-z0-9-]+\.pages\.dev$/;
export type Quote={quoteId:string;totalKobo:number;expiresMs:number;currency:"NGN"};
export const walletSpendTestUiAllowed=(origin:string,flag:unknown,configured:unknown)=>
 flag==="true"&&configured===origin&&host.test(origin);
export function parseWalletSpendTestQuote(raw:unknown,now=Date.now()):Quote|null {
 if(!raw||typeof raw!=="object")return null;
 const q=raw as Partial<Quote>&{status?:string};
 if(q.status!=="quoted_test_only"||!id.test(q.quoteId??"")||q.currency!=="NGN"||
  (q.totalKobo!==500000&&q.totalKobo!==600000)||!Number.isSafeInteger(q.expiresMs)||!(q.expiresMs!>now))return null;
 return {quoteId:q.quoteId!,totalKobo:q.totalKobo,expiresMs:q.expiresMs!,currency:"NGN"};
}
