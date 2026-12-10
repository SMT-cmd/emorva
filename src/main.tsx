import React from "react";
import {createRoot} from "react-dom/client";
import App from "./App";
import "./site.css";

function loadTelegram() {
 if (!/^\/app(?:\/|$)/.test(window.location.pathname)||window.Telegram?.WebApp) return Promise.resolve();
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
void loadTelegram().then(()=>createRoot(root).render(<React.StrictMode><App/></React.StrictMode>));
