const Crown=lazy(()=>import("./Crown"));
import "./flagship-workspace.css";
// Keep shared layout rules ahead of the responsive bottom dock even when a desk loads later.
import "./connection-desk.css";
import "./credits-workspace.css";
import "./agent-application.css";
import "./compact-workspace.css";
import "./founder-desk.css";
import {lazy,Suspense} from "react";
import {AppMissing,BootState} from "./AppChrome";
const AgentApplication=lazy(()=>import("./AgentApplication"));
const OperationsDesk=lazy(()=>import("./OperationsDesk"));
import EmailSignin from "./EmailSignin";
import {TelegramWebFinish} from "./TelegramWebSignin";
import Site from "./Site";
import MobileInformation from "./MobileInformation";
import {usesAppPresentation} from "../shared/entry-routing";
import {entryDevice} from "./entry-device";
import MemberSpace from "./MemberSpace";
const ConnectionDesk=lazy(()=>import("./ConnectionDesk"));
const FounderDesk=lazy(()=>import("./FounderDesk"));
const CreditWorkspace=lazy(()=>import("./CreditWorkspace"));
import {isTelegramMiniApp} from "./InstallEmorva";
import {hasTelegramAccountLink,TelegramAccountLinkClaim} from "./TelegramAccountLink";

export default function App(){
 return <Suspense fallback={<main className="member-app route-loading"><BootState branded title="Opening Emorva…"/></main>}><Page/></Suspense>;
}

function Page(){
 const path=window.location.pathname.replace(/\/$/,"");
 if(path==="/crown")return isTelegramMiniApp()?<MemberSpace/>:<Crown/>;
 if(path==="/operations")return <OperationsDesk/>;
 if(path==="/sign-in/email")return <EmailSignin/>;
 if(path==="/sign-in/telegram")return <TelegramWebFinish/>;
 if(path==="/founder")return <FounderDesk/>;
 if(path==="/agents/apply")return <AgentApplication/>;
 if(path.startsWith("/app/")&&path!=="/app/credits"&&path!=="/app/desk")return <AppMissing/>;
 if(isTelegramMiniApp()&&hasTelegramAccountLink())return <TelegramAccountLinkClaim/>;
 if(path==="/app/credits")return isTelegramMiniApp()?<MemberSpace/>:<CreditWorkspace/>;
 if(path==="/app/desk")return isTelegramMiniApp()?<MemberSpace/>:<ConnectionDesk/>;
 if(path==="/app")return <MemberSpace/>;
 if(usesAppPresentation(entryDevice()))return <MobileInformation path={path||"/"}/>;
 return <Site/>;
}
