import {ApiError} from "./auth.js";
export function validateFocus(value){
 if(value===undefined)return null;
 if(!value||!Number.isInteger(value.x)||!Number.isInteger(value.y)||value.x<0||value.x>100||value.y<0||value.y>100)
  throw new ApiError(400,"Choose a valid portrait position.");
 return {x:value.x,y:value.y};
}
export function insertFocus(db,key,focus,table){
 if(!focus)return [];
 // The preceding entry insert is conditional. Never create an orphan crop.
 return [db.prepare(`INSERT INTO crown_portrait_positions(photo_key,x,y) SELECT photo_key,?,? FROM ${table} WHERE photo_key=?`).bind(focus.x,focus.y,key)];
}
export async function withPortraitPositions(db,entries){
 if(!entries.length)return entries;
 const positions=new Map();
 // Legacy preview databases can render the original default before migration.
 try{
  for(let i=0;i<entries.length;i+=80){
   const keys=entries.slice(i,i+80).map(e=>e.photo_key);
   const data=await db.prepare(`SELECT photo_key,x,y FROM crown_portrait_positions WHERE photo_key IN (${keys.map(()=>"?").join(",")})`).bind(...keys).all();
   for(const r of data.results)positions.set(r.photo_key,{x:r.x,y:r.y});
  }
 }catch{return entries}
 return entries.map(e=>positions.has(e.photo_key)?{...e,focus:positions.get(e.photo_key)}:e);
}
export async function changePosition(db,{round,slug,memberId,focus}){
 const value=validateFocus(focus);
 if(!value)throw new ApiError(400,"Choose a portrait position.");
 // The exact approved entry and its authenticated owner are checked by the write.
 const result=await db.prepare(`INSERT INTO crown_portrait_positions(photo_key,x,y)
 SELECT photo_key,?,? FROM crown_entries WHERE round_id=? AND slug=? AND member_id=? AND approved_ms IS NOT NULL AND withdrawn_ms IS NULL
 ON CONFLICT(photo_key) DO UPDATE SET x=excluded.x,y=excluded.y`).bind(value.x,value.y,round,slug,memberId).run();
 if(!result.meta.changes)throw new ApiError(403,"Only the approved contestant can adjust this portrait.");
}
export async function changePracticePosition(db,{slug,owner,focus,now}){
 const value=validateFocus(focus);
 if(!value)throw new ApiError(400,"Choose a portrait position.");
 const result=await db.prepare(`INSERT INTO crown_portrait_positions(photo_key,x,y)
 SELECT photo_key,?,? FROM crown_practice WHERE slug=? AND owner=? AND expires_ms>?
 ON CONFLICT(photo_key) DO UPDATE SET x=excluded.x,y=excluded.y`).bind(value.x,value.y,slug,owner,now).run();
 if(!result.meta.changes)throw new ApiError(403,"Only the contestant can adjust this portrait.");
}
