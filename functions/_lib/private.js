import {ApiError} from "./auth.js";
const encoder=new TextEncoder();
function binary(value){
 try{return Uint8Array.from(atob(value),c=>c.charCodeAt(0))}
 catch{throw new ApiError(503,"Private contact encryption is not configured.")}
}
function base64(bytes){return btoa(String.fromCharCode(...bytes))}
async function keyFor(env){
 if(!env.CONTACT_ENCRYPTION_KEY)throw new ApiError(503,"Private contact encryption is not configured.");
 const raw=binary(env.CONTACT_ENCRYPTION_KEY);
 if(raw.byteLength!==32)throw new ApiError(503,"Invalid contact encryption configuration.");
 return crypto.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt","decrypt"]);
}
export async function seal(env,value){
 const iv=crypto.getRandomValues(new Uint8Array(12)),key=await keyFor(env);
 const data=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,encoder.encode(value));
 return {encrypted:base64(new Uint8Array(data)),iv:base64(iv)};
}
export async function unseal(env,encrypted,iv){
 try{
  const key=await keyFor(env),data=await crypto.subtle.decrypt({name:"AES-GCM",iv:binary(iv)},key,binary(encrypted));
  return new TextDecoder().decode(data);
 }catch{throw new ApiError(503,"Unable to open private contact details.")}
}
export function checkEmail(raw){
 const value=String(raw||"").trim().toLowerCase();
 if(value.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))throw new ApiError(400,"Enter a valid email address.");
 return value;
}
export function checkPhone(raw){
 const value=String(raw||"").replace(/[\s().-]/g,"");
 if(!/^\+[1-9]\d{7,14}$/.test(value))throw new ApiError(400,"Use international phone format, for example +2348012345678.");
 return value;
}
