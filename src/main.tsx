import React from "react";
import {createRoot} from "react-dom/client";
import App from "./App";
import AppRecovery from "./AppRecovery";
import {isTelegramMiniApp,rememberTelegramLaunch} from "./InstallEmorva";
import "./site.css";
import "./public-navigation.css";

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
const telegram=isTelegramMiniApp();
function mount(){
 if(telegram)rememberTelegramLaunch();
 createRoot(root!,{onCaughtError:()=>{/* Do not expose errors with potentially sensitive page details. */}})
  .render(<React.StrictMode><AppRecovery><App/></AppRecovery></React.StrictMode>);
}
if(telegram)void loadTelegram().then(mount);
else mount();

if(import.meta.env.PROD&&window.self===window.top&&!telegram&&"serviceWorker" in navigator){
 const register=()=>{void navigator.serviceWorker.register("/emorva-sw.js",{updateViaCache:"none"}).catch(()=>{/* The site still works without offline support. */});};
 if(document.readyState==="complete")register();
 else window.addEventListener("load",register,{once:true});
}
