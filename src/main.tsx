import React from "react";
import {createRoot} from "react-dom/client";
import App from "./App";
import {mobileUserAgent,rootAppEntry} from "../shared/entry-routing";
import AppRecovery from "./AppRecovery";
import {isTelegramMiniApp,rememberTelegramLaunch} from "./InstallEmorva";
import "./site.css";
import "./public-navigation.css";
import "./task-journey.css";

function loadTelegram() {
 if (!isTelegramMiniApp()||window.Telegram?.WebApp) return Promise.resolve();
 return new Promise<void>(resolve=>{
  const script=document.createElement("script");
  const finish=()=>{window.clearTimeout(timer);resolve();};
  const timer=window.setTimeout(()=>{script.remove();finish();},4500);
  script.src="https://telegram.org/js/telegram-web-app.js?65";
  script.referrerPolicy="no-referrer";
  script.addEventListener("load",finish,{once:true});
  script.addEventListener("error",finish,{once:true});
  document.querySelector("head")?.appendChild(script);
 });
}
const root=document.getElementById("root");
if(!root)throw new Error("Emorva root element missing");
const entry=rootAppEntry(new URL(location.href),{
 width:window.innerWidth,
 mobileAgent:mobileUserAgent(navigator.userAgent),
 touchOnly:navigator.maxTouchPoints>0&&window.matchMedia("(pointer: coarse)").matches&&window.matchMedia("(hover: none)").matches,
 installed:window.matchMedia("(display-mode: standalone)").matches||(navigator as Navigator&{standalone?:boolean}).standalone===true,
});
const telegram=isTelegramMiniApp();
// Keep fixed app navigation above an overlay keyboard when the browser exposes
// the visual viewport. A zoomed viewport is not a keyboard.
function bindAppViewport(){
 const v=window.visualViewport;
 if(!v)return;
 const update=()=>{
  const element=document.activeElement;
  const editing=element instanceof HTMLElement&&element.matches('input:not([type="checkbox"]):not([type="radio"]),textarea,select,[contenteditable="true"]');
  const inset=editing&&Math.abs(v.scale-1)<.02?Math.max(0,window.innerHeight-v.height-v.offsetTop):0;
  document.documentElement.style.setProperty("--app-keyboard-inset",Math.round(inset)+"px");
 };
 v.addEventListener("resize",update);v.addEventListener("scroll",update);
 document.addEventListener("focusin",update);document.addEventListener("focusout",()=>requestAnimationFrame(update));
 update();
}
function mount(){
 bindAppViewport();
 if(telegram)rememberTelegramLaunch();
 createRoot(root!,{onCaughtError:()=>{/* Do not expose errors with potentially sensitive page details. */}})
  .render(<React.StrictMode><AppRecovery><App/></AppRecovery></React.StrictMode>);
}
if(entry){
 // Navigate before mounting the public site. Use a real document navigation
 // so /app receives its own headers and Telegram policy; replace avoids a Back loop.
 location.replace(entry);
}else{
 if(/^\/(?:app(?:\/|$)|sign-in\/|founder(?:\/|$)|operations(?:\/|$)|agents\/apply(?:\/|$))/.test(location.pathname))document.title="Emorva";
 if(telegram)void loadTelegram().then(mount);
 else mount();
}

if(!entry&&import.meta.env.PROD&&window.self===window.top&&!telegram&&"serviceWorker" in navigator){
 const register=()=>{void navigator.serviceWorker.register("/emorva-sw.js",{updateViaCache:"none"}).catch(()=>{/* The site still works without offline support. */});};
 if(document.readyState==="complete")register();
 else window.addEventListener("load",register,{once:true});
}
