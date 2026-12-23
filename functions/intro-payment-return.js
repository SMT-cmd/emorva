// Navigation only. The requests screen reads authenticated server state.
export function onRequestGet() {
 return new Response(null,{status:303,headers:{
  "location":"/app?view=requests","cache-control":"private, no-store","referrer-policy":"no-referrer"
 }});
}
export const onRequestHead=onRequestGet;
