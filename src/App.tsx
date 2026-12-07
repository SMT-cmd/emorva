import Site from "./Site";
import MemberSpace from "./MemberSpace";
import ConnectionDesk from "./ConnectionDesk";
export default function App(){const path=window.location.pathname;return path.startsWith("/app/desk")?<ConnectionDesk/>:path.startsWith("/app")?<MemberSpace/>:<Site/>;}
