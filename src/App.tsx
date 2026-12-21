import "./flagship-workspace.css";
import {AppMissing} from "./AppChrome";
import AgentApplication from "./AgentApplication";
import OperationsDesk from "./OperationsDesk";
import EmailSignin from "./EmailSignin";
import {TelegramWebFinish} from "./TelegramWebSignin";
import Site from "./Site";
import MobileInformation from "./MobileInformation";
import {usesAppPresentation} from "../shared/entry-routing";
import {entryDevice} from "./entry-device";
import MemberSpace from "./MemberSpace";
import ConnectionDesk from "./ConnectionDesk";
import FounderDesk from "./FounderDesk";
import CreditWorkspace from "./CreditWorkspace";
import {isTelegramMiniApp} from "./InstallEmorva";
import {hasTelegramAccountLink,TelegramAccountLinkClaim} from "./TelegramAccountLink";

export default function App(){
 const path=window.location.pathname.replace(/\/$/,"");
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
