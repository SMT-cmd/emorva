// Offline test-mode ledger foundation. No route, provider transport, withdrawal,
// spend, payout, or changes to the existing purchased-credits balance.
const token = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const positive = n => Number.isSafeInteger(n) && n > 0;
const maxTestKobo = 100_000_00;
const maxQuoteMs = 15 * 60_000;

export function makeCashWalletTestRail({db, runMode, merchantScope, referenceFactory, verifyEvent}) {
  if (runMode !== 'isolated-test' || !token(merchantScope) || typeof db?.prepare !== 'function' ||
      typeof verifyEvent !== 'function' || typeof referenceFactory !== 'function') {
    throw new Error('Cash wallet test rail is disabled');
  }

  // Integration boundary: this actor must come from authenticated application
  // session + server-owned merchant/customer mapping, never client fields.
  async function quote(actor, amountKobo, nowMs) {
    if (!token(actor?.memberId) || !token(actor?.customerCode) || actor?.isAssuredActive !== true ||
        !positive(amountKobo) || amountKobo > maxTestKobo || !positive(nowMs) ||
        !positive(nowMs + maxQuoteMs)) throw new Error('Invalid funding intent');
    const reference = referenceFactory();
    if (typeof reference !== 'string' || !/^wf-test-[A-Za-z0-9_-]{16,80}$/.test(reference)) {
      throw new Error('Invalid funding reference');
    }
    const expiresMs = nowMs + maxQuoteMs;
    await db.prepare('INSERT INTO wallet_cash_test_quote VALUES(?,?,?,?,?,?,?)')
      .bind(reference,actor.memberId,actor.customerCode,merchantScope,amountKobo,nowMs,expiresMs).run();
    return {reference, amountKobo, currency:'NGN', expiresMs};
  }

  // verifyEvent is an injected test adapter, not a production signature parser.
  // The production integration must authenticate webhook bytes, verify the
  // payment via the server-side provider account and normalize that result.
  async function accept(event) {
    const v = await verifyEvent(event);
    if (!v || v.domain !== 'test' || v.merchantScope !== merchantScope || v.currency !== 'NGN' ||
        !token(v.reference) || !token(v.transactionId) || !token(v.customerCode) ||
        !positive(v.amountKobo) || !positive(v.paidMs)) return {state:'rejected'};
    const q = await db.prepare('SELECT * FROM wallet_cash_test_quote WHERE reference=? AND merchant_scope=?')
      .bind(v.reference,merchantScope).first();
    if (!q || q.provider_customer !== v.customerCode || q.amount_kobo !== v.amountKobo ||
        v.paidMs < q.opened_ms || v.paidMs > q.expires_ms) return {state:'rejected'};
    const held = () => db.prepare('SELECT 1 AS held FROM wallet_cash_test_hold WHERE reference=?')
      .bind(v.reference).first();
    const prior = () => db.prepare('SELECT * FROM wallet_cash_test_receipt WHERE reference=?')
      .bind(v.reference).first();
    if (v.kind === 'refund' || v.kind === 'chargeback') {
      if (v.isFullReversal !== true || !token(v.eventIdentity)) return {state:'review'};
      // Before a success receipt exists, an authoritative provider event may
      // place a hold on the immutable quote. If a receipt does exist, match it.
      await db.prepare(`INSERT INTO wallet_cash_test_hold(reference,event_identity)
        SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM wallet_cash_test_receipt
          WHERE reference=? AND provider_transaction_id<>?)
        AND NOT EXISTS(SELECT 1 FROM wallet_cash_test_receipt
          WHERE merchant_scope=? AND provider_transaction_id=? AND reference<>?)
        ON CONFLICT DO NOTHING`)
        .bind(v.reference,v.eventIdentity,v.reference,v.transactionId,merchantScope,v.transactionId,v.reference).run();
      return {state:(await held()) ? 'held' : 'rejected'};
    }
    if (v.kind !== 'success') return {state:'rejected'};
    const result = await db.prepare(`INSERT INTO wallet_cash_test_receipt
      SELECT reference,merchant_scope,?,? FROM wallet_cash_test_quote
      WHERE reference=? AND NOT EXISTS(SELECT 1 FROM wallet_cash_test_hold WHERE reference=?)
      ON CONFLICT DO NOTHING`).bind(v.transactionId,v.paidMs,v.reference,v.reference).run();
    if (await held()) return {state:'held'};
    const receipt = await prior();
    if (!receipt || receipt.provider_transaction_id !== v.transactionId || receipt.paid_ms !== v.paidMs) return {state:'rejected'};
    return {state:result.meta.changes === 1 ? 'recorded_pending' : 'already_recorded'};
  }
  return {quote,accept};
}
