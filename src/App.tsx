import OperationsDesk from "./OperationsDesk";
import EmailSignin from "./EmailSignin";
import {TelegramWebFinish} from "./TelegramWebSignin";
import Site from "./Site";
import MemberSpace from "./MemberSpace";
import ConnectionDesk from "./ConnectionDesk";
import FounderDesk from "./FounderDesk";
export default function App(){const path=window.location.pathname;return path.replace(/\/$/,"")==="/operations"?<OperationsDesk/>:path==="/sign-in/email"?<EmailSignin/>:path==="/sign-in/telegram"?<TelegramWebFinish/>:path.replace(/\/$/,"")==="/founder"?<FounderDesk/>:path.startsWith("/app/desk")?<ConnectionDesk/>:path.startsWith("/app")?<MemberSpace/>:<Site/>;}
