// Server-only D1 adapter. Only an INSERT winner may dispatch a provider POST.
// A crash, lost response or timeout cannot release or replace the attempt.
export function createPaystackAttemptHistory(db) {
 const p=(q,...args)=>db.prepare(q).bind(...args);
 const current=(k)=>p("SELECT state,reference,fingerprint,authorization_url url FROM emorva_paystack_attempt_history WHERE merchant_id=? AND mode=? AND operation_id=?",
    k.merchantId,k.mode,k.operationId).first();
 return Object.freeze({
  async claim(k){
   const result=await p("INSERT OR IGNORE INTO emorva_paystack_attempt_history(merchant_id,mode,operation_id,reference,fingerprint,state) VALUES(?,?,?,?,?,'in_flight')",
     k.merchantId,k.mode,k.operationId,k.reference,k.fingerprint).run();
   if(result?.meta?.changes===1)return {...k,state:"claimed"};
   return (await current(k))??{state:"conflict"};
  },
  async recordStarted(k,url){
   const result=await p("UPDATE emorva_paystack_attempt_history SET state='started',authorization_url=? WHERE merchant_id=? AND mode=? AND operation_id=? AND reference=? AND fingerprint=? AND state='in_flight'",
      url,k.merchantId,k.mode,k.operationId,k.reference,k.fingerprint).run();
   if(result?.meta?.changes===1)return;
   const found=await current(k);
   if(found?.state==="started"&&found?.url===url&&found?.reference===k.reference&&found?.fingerprint===k.fingerprint)return;
   throw new Error("paystack_attempt_not_owned");
  }
 });
}
