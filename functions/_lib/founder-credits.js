// A role and installed ledger support are required. A URL, client flag, agent
// profile, or arbitrary member ID never grants Founder credit authority.
export const founderCreditSchema = "EXISTS(SELECT 1 FROM sqlite_master WHERE type='view' AND name='staged_website_founder_credit_ready')";
export const founderEntitledSql = memberColumn => `(${founderCreditSchema} AND EXISTS(SELECT 1 FROM staged_founder_roles f JOIN members fm ON fm.id=f.member_id AND fm.status='active' WHERE f.member_id=${memberColumn}))`;
export async function founderCreditState(env,memberId){
 const roles=await env.DB.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='staged_founder_roles'").bind().first();
 if(!roles?.present)return {founder:false,unlimited:false};
 const result=await env.DB.prepare(`SELECT EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=?1) AS founder, ${founderEntitledSql('?1')} AS unlimited`).bind(memberId).first();
 return {founder:Boolean(result?.founder),unlimited:Boolean(result?.unlimited)};
}
export async function founderSponsorships(env,ids){
 const unique=[...new Set(ids.filter(Boolean))];
 if(!unique.length)return new Set();
 const installed=await env.DB.prepare(`SELECT ${founderCreditSchema} AS installed`).bind().first();
 if(!installed?.installed)return new Set();
 const rows=await env.DB.prepare(`SELECT receipt_id FROM staged_website_founder_sponsorships WHERE receipt_id IN (${unique.map(()=>"?").join(",")})`).bind(...unique).all();
 return new Set(rows.results.map(row=>row.receipt_id));
}
export async function founderReceipt(env,receipt){
 if(!receipt)return receipt;
 return (await founderSponsorships(env,[receipt.id])).has(receipt.id)?{...receipt,founderSponsored:true}:receipt;
}
