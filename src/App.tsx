import OperationsDesk from "./OperationsDesk";
import EmailSignin from "./EmailSignin";
import {TelegramWebFinish} from "./TelegramWebSignin";
import Site from "./Site";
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
 if(isTelegramMiniApp()&&hasTelegramAccountLink())return <TelegramAccountLinkClaim/>;
 if(path==="/app/credits"&&!isTelegramMiniApp())return <CreditWorkspace/>;
 if(path==="/app/desk")return <ConnectionDesk/>;
 if(path==="/app"||path.startsWith("/app/"))return <MemberSpace/>;
 return <Site/>;
}
