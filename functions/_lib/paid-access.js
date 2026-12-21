// The settlement ledger is authoritative. A quote, consent or state label alone cannot release media.
export const paidAccess = `i.state='completed' AND EXISTS (
 SELECT 1 FROM staged_web_connection_spends charge
 JOIN staged_website_connections website ON website.id=charge.connection_id
 WHERE charge.connection_id=i.id AND charge.payer_id=i.requester_id AND charge.units>0
 AND NOT EXISTS (SELECT 1 FROM staged_web_credit_reversals reversal WHERE reversal.spend_id=charge.id)
)`;
