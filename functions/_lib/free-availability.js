const eligible="m.status='active' AND m.adult_assurance_status='passed' AND p.visibility='discovery' AND p.permits_invites=1";
export const availabilitySql={
 read:"SELECT s.ends_at FROM member_free_availability s JOIN members m ON m.id=s.member_id JOIN member_profiles p ON p.member_id=m.id WHERE m.telegram_user_id=? AND s.ends_at>? AND "+eligible,
 start:"INSERT INTO member_free_availability(member_id,ends_at) SELECT m.id,? FROM members m JOIN member_profiles p ON p.member_id=m.id WHERE m.telegram_user_id=? AND "+eligible+" ON CONFLICT(member_id) DO UPDATE SET ends_at=excluded.ends_at",
 pause:"DELETE FROM member_free_availability WHERE member_id=(SELECT id FROM members WHERE telegram_user_id=?)"
};
export async function changeFreeAvailability(db,telegramId,action,now=Math.floor(Date.now()/1000)){
 if(!db||typeof telegramId!=="string"||!/^[1-9]\d{0,19}$/.test(telegramId))throw new Error("Availability unavailable");
 if(action==="pause"){
  await db.prepare(availabilitySql.pause).bind(telegramId).run();
  return {available:false,endsAt:null};
 }
 if(action==="start"){
  const endsAt=now+86400;
  const r=await db.prepare(availabilitySql.start).bind(endsAt,telegramId).run();
  return r.meta?.changes===1?{available:true,endsAt}:{available:false,endsAt:null,eligible:false};
 }
 if(action==="status"){
  const r=await db.prepare(availabilitySql.read).bind(telegramId,now).first();
  return r?{available:true,endsAt:r.ends_at}:{available:false,endsAt:null};
 }
 throw new Error("Invalid availability action");
}
