// Trusted synthetic accounting boundary. No HTTP binding or provider client.
const token=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export function makeCashWalletSpendTest({db,mode,merchantScope,verifySettlement,now=Date.now,newId=()=>crypto.randomUUID()}){
 if (mode!=="isolated-test" || !/^emorva-test-[A-Za-z0-9_-]+$/.test(merchantScope??"") ||
     typeof db?.prepare!=="function" || typeof verifySettlement!=="function")
  throw Error("Wallet spend test disabled");
 const sql=(q,...a)=>db.prepare(q).bind(...a);
 return {
  async recognizeSettlement(input) {
   const s=await verifySettlement(input);
   if(s?.domain!=="test"||s.currency!=="NGN"||s.merchantScope!==merchantScope||s.isReconciled!==true||
    !token(s.reference)||!token(s.settlementIdentity)||!token(s.providerIdentity)||!Number.isSafeInteger(s.principalKobo))
    throw Error("Unverified test settlement");
   const result=await sql(`INSERT INTO wallet_spend_test_settlement
    SELECT q.reference,?,?,q.merchant_scope FROM wallet_cash_test_quote q JOIN wallet_cash_test_receipt r USING(reference)
    WHERE q.reference=? AND q.merchant_scope=? AND q.amount_kobo=? AND r.provider_transaction_id=?
    ON CONFLICT DO NOTHING`,s.settlementIdentity,s.providerIdentity,s.reference,merchantScope,s.principalKobo,s.providerIdentity).run();
   const prior=await sql("SELECT * FROM wallet_spend_test_settlement WHERE reference=?",s.reference).first();
   if(!prior||prior.settlement_identity!==s.settlementIdentity||prior.provider_identity!==s.providerIdentity||prior.merchant_scope!==merchantScope)
    throw Error("Settlement needs review");
   return {status:result.meta.changes===1?"recorded_test_only":"replayed"};
  },
  async holdForReconciliation(input) {
   // Only independently verified synthetic provider evidence can add a hold.
   // A partial/uncertain refund freezes spend; it is not booked as a whole refund.
   const h=await verifySettlement(input);
   if(h?.domain!=="test"||h.currency!=="NGN"||h.merchantScope!==merchantScope||h.needsReview!==true||
      !["refund","chargeback"].includes(h.kind)||!token(h.reference)||!token(h.eventIdentity)||!token(h.providerIdentity))
     throw Error("Unverified test reversal evidence");
   await sql(`INSERT INTO wallet_cash_test_hold
    SELECT r.reference,? FROM wallet_cash_test_receipt r
    WHERE r.reference=? AND r.provider_transaction_id=? AND r.merchant_scope=?
    ON CONFLICT DO NOTHING`,h.eventIdentity,h.reference,h.providerIdentity,merchantScope).run();
   const prior=await sql(`SELECT h.event_identity FROM wallet_cash_test_hold h JOIN wallet_cash_test_receipt r USING(reference)
    WHERE r.reference=? AND r.provider_transaction_id=? AND r.merchant_scope=?`,h.reference,h.providerIdentity,merchantScope).first();
   if(!prior)throw Error("Reversal needs review");
   return {status:"funding_review"};
  },
  async quote(memberId,connectionId){
   if(!token(memberId)||!token(connectionId))throw Error("Invalid test connection");
   const q=await sql("SELECT * FROM wallet_spend_test_context WHERE id=? AND payer=? AND merchant=?",connectionId,memberId,merchantScope).first();
   if(!q)throw Error("Wallet quote unavailable");
   const quoteId="ws-test-"+newId(),totalKobo=q.payer_agent===q.peer_agent?500000:600000,expiresMs=now()+300000;
   await sql("INSERT INTO wallet_spend_test_quote VALUES(?,?,?,?,?,?,?,?,?,?,?)",quoteId,connectionId,memberId,q.peer,merchantScope,
    q.payer_agent,q.peer_agent,q.payer_revision,q.peer_revision,totalKobo,expiresMs).run();
   return {quoteId,totalKobo,currency:"NGN",expiresMs};
  },
  async spend(memberId,quoteId){
   if(!token(memberId)||!token(quoteId))throw Error("Invalid test wallet quote");
   const q=await sql("SELECT * FROM wallet_spend_test_quote WHERE quote_id=? AND member_id=? AND merchant_scope=?",quoteId,memberId,merchantScope).first();
   if(!q)throw Error("Wallet quote unavailable");
   const old=()=>sql("SELECT quote_id FROM wallet_spend_test_receipt WHERE connection_id=?",q.connection_id).first();
   const prior=await old();
   if(prior){if(prior.quote_id===quoteId)return {status:"replayed",quoteId};throw Error("Another wallet quote already paid");}
   try{await sql("INSERT INTO wallet_spend_test_receipt VALUES(?,?,?)",q.connection_id,quoteId,now()).run();}
   catch(error){if((await old())?.quote_id===quoteId)return {status:"replayed",quoteId};throw error;}
   return {status:"recorded_test_only",quoteId};
  }
 };
}
