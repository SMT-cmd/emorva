import {memberReplacementRequested} from "./crown-replacement-notices.js";
import {ApiError} from "./auth.js";
const q=(env,s,...a)=>env.DB.prepare(s).bind(...a);
export function route(raw){
 if(raw==="/crown#leaderboard")return ["vote",raw];
 if(/^\/crown\?round=[a-z0-9-]{1,48}&entry=[a-z0-9-]{1,48}&votes=(?:[1-9]\d{0,2}|1000)#votes$/.test(raw))return ["vote",raw];
 if(raw==="/crown#replace-portrait")return ["contest",raw];
 if(raw==="/crown#join-crown"||raw==="/crown")return ["contest","/crown#join-crown"];
 return ["match","/app?view=profile"];
}
export async function remember(env,id,raw){
 const [purpose,destination]=route(raw);
 await q(env,`INSERT INTO signup_progress(member_id,purpose,destination) VALUES(?,?,?)
 ON CONFLICT(member_id) DO UPDATE SET purpose=excluded.purpose,destination=excluded.destination,updated=unixepoch()
 WHERE purpose<>excluded.purpose OR destination<>excluded.destination`,id,purpose,destination).run();
}
export async function storeAge(env,id,age){
 if(!Number.isInteger(age)||age<18||age>99)throw new ApiError(400,"Enter your age in years, from 18 to 99.");
 await q(env,`INSERT INTO member_profiles(member_id,age_years) SELECT id,? FROM members WHERE id=? AND status IN ('active','pending')
 ON CONFLICT(member_id) DO UPDATE SET age_years=excluded.age_years WHERE member_profiles.age_years IS NULL`,age,id).run();
 const p=await q(env,"SELECT age_years FROM member_profiles WHERE member_id=?",id).first();
 if(p?.age_years!==age)throw new ApiError(409,"Use the age saved on your account or correct it in your profile.");
}
const encode=s=>new TextEncoder().encode(s);
const base=a=>btoa(String.fromCharCode(...new Uint8Array(a)));
export async function saveEmailPreference(env,user,choice,raw){
 if(!env.JOURNEY_KEY||!user?.email_confirmed_at||!user.id||!user.email||typeof user.email!=="string")return;
 const row=await q(env,"SELECT member_id FROM email_member_identities WHERE provider_subject=?",user.id).first();
 if(!row)return;
 const id=row.member_id;
 if(raw)await remember(env,id,raw);

 const key=await crypto.subtle.importKey("raw",Uint8Array.from(atob(env.JOURNEY_KEY),v=>v.charCodeAt(0)),"AES-GCM",false,["encrypt"]);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const box=base(iv)+"."+base(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encode(id)},key,encode(user.email)));
 await q(env,`INSERT INTO review_mail(member_id,email_box,expires) VALUES(?,?,unixepoch()+2592000)
 ON CONFLICT(member_id) DO UPDATE SET email_box=excluded.email_box,expires=excluded.expires`,id,box).run();
 if(choice!==true)return;
 await q(env,`INSERT INTO signup_progress(member_id,email_box,consent_at) VALUES(?,?,unixepoch())
 ON CONFLICT(member_id) DO UPDATE SET email_box=excluded.email_box,consent_at=unixepoch()`,id,box).run();
}
export async function progress(env,id){
 const r=await q(env,"SELECT purpose,destination,consent_at FROM signup_progress WHERE member_id=?",id).first();
 const {results}=await q(env,"SELECT kind,created FROM member_notices WHERE member_id=? ORDER BY id DESC LIMIT 3",id).all();
 return {purpose:r?.purpose,destination:r?route(r.destination)[1]:null,updates:!!r?.consent_at,notices:results,...(await memberReplacementRequested(env,id).catch(()=>false)?{replacementRequested:true}:{})};
}
