const font=document.querySelector<HTMLLinkElement>("#brand-font");
if(font)font.media="all";
function recover(code:string){
 const p=document.querySelector<HTMLElement>(".startup-headline");
 if(!p)return;
 p.textContent="Having trouble opening Emorva? ("+code+")";
 const retry=document.createElement("a");
 retry.href=location.href;
 retry.textContent="Try again";
 retry.onclick=e=>{e.preventDefault();location.reload()};
 const actions=document.querySelector(".startup-actions");
 if(actions&&!actions.querySelector("[data-retry]")){retry.dataset.retry="1";actions.insertBefore(document.createTextNode(" · "),actions.firstChild);actions.insertBefore(retry,actions.firstChild)}
}
const timer=setTimeout(()=>recover("slow connection"),15000);
import("./main").then(()=>clearTimeout(timer)).catch(err=>{
 clearTimeout(timer);
 const line=String(err?.stack||"").match(/\.js:(\d+:\d+)/)?.[1];
 recover((err instanceof ReferenceError?"reference":err instanceof SyntaxError?"syntax":err instanceof TypeError?"load":"startup")+(line?" "+line:""));
});
export {};
