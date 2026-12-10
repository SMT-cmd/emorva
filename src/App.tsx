import Site from "./Site";
import MemberSpace from "./MemberSpace";
import AgencyDemo from "./AgencyDemo";
export default function App(){if(window.location.pathname.replace(/\/$/,"")==="/workspace-demo")return <AgencyDemo/>;return window.location.pathname.startsWith("/app")?<MemberSpace/>:<Site/>;}
