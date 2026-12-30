const eligible="m.status='active' AND m.adult_assurance_status='passed' AND p.visibility='discovery' AND p.permits_invites=1";

// Identity lookup columns are chosen by the verified server entry point only.
const statements=column=>({
 read:`SELECT s.ends_at FROM member_free_availability s JOIN members m ON m.id=s.member_id JOIN member_profiles p ON p.member_id=m.id WHERE m.${column}=? AND s.ends_at>? AND ${eligible}`,
 start:`INSERT INTO member_free_availability(member_id,ends_at) SELECT m.id,? FROM members m JOIN member_profiles p ON p.member_id=m.id WHERE m.${column}=? AND ${eligible} ON CONFLICT(member_id) DO UPDATE SET ends_at=excluded.ends_at`,
 pause:`DELETE FROM member_free_availability WHERE member_id=(SELECT m.id FROM members m WHERE m.${column}=?)`
});
export const availabilitySql=statements("telegram_user_id");
const websiteAvailabilitySql=statements("id");

async function change(db,sql,id,action,now){
 if(action==="pause"){
  await db.prepare(sql.pause).bind(id).run();
  return {available:false,endsAt:null};
 }
 if(action==="start"){
  const endsAt=253402300799;
  const r=await db.prepare(sql.start).bind(endsAt,id).run();
  return r.meta?.changes===1?{available:true,endsAt}:{available:false,endsAt:null,eligible:false};
 }
 if(action==="status"){
  const r=await db.prepare(sql.read).bind(id,now).first();
  return r?{available:true,endsAt:r.ends_at}:{available:false,endsAt:null};
 }
 throw new Error("Invalid availability action");
}

export async function changeFreeAvailability(db,telegramId,action,now=Math.floor(Date.now()/1000)){
 if(!db||typeof telegramId!=="string"||!/^[1-9]\d{0,19}$/.test(telegramId))throw new Error("Availability unavailable");
 return change(db,availabilitySql,telegramId,action,now);
}

export async function changeWebFreeAvailability(db,memberId,action,now=Math.floor(Date.now()/1000)){
 if(!db||typeof memberId!=="string"||memberId.length<1||memberId.length>120)throw new Error("Availability unavailable");
 return change(db,websiteAvailabilitySql,memberId,action,now);
}

// The current mode is authoritative. A paused free opt-in must never fall
// back to an unrelated paid reservation. Matching callers still enforce
// active adult assurance, profile consent and the selected enabled intent.
export function matchingAvailability(free,intent,now){
 return free
  ?{sql:"EXISTS (SELECT 1 FROM member_free_availability a WHERE a.member_id=p.member_id AND a.ends_at>?)",args:[Math.floor(Date.parse(now)/1000)]}
  :{sql:"EXISTS (SELECT 1 FROM availability_sessions a WHERE a.member_id=p.member_id AND a.intent_id=? AND a.state='reserved' AND a.expires_at>?)",args:[intent,now]};
}
