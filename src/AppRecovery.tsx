import {Component,createRef,type ReactNode} from "react";
import {StateGlyph} from "./ExperienceState";
import AccessDock from "./AccessDock";
import {Ambient} from "./AppChrome";

export default class AppRecovery extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 private heading=createRef<HTMLHeadingElement>();

 static getDerivedStateFromError(){
  return {failed:true};
 }

 componentDidMount(){
  this.focusFailure();
 }

 componentDidUpdate(){
  this.focusFailure();
 }

 private focusFailure(){
  if(this.state.failed)this.heading.current?.focus();
 }

 render(){
  if(!this.state.failed)return this.props.children;
  const privatePage=/^\/(?:app(?:\/|$)|founder(?:\/|$)|operations(?:\/|$)|sign-in\/|agents\/apply(?:\/|$))/.test(location.pathname);
  if(privatePage)return <main className="member-app app-access-screen app-system-screen"><Ambient/><div className="app-access-stage">
   <header className="app-system-brand"><a href="/app"><img src="/assets/emorva-mark.png" alt="" width="34" height="34"/>Emorva</a></header>
   <section className="app-system-body"><div className="app-system-art"><StateGlyph kind="server"/></div><h1 ref={this.heading} tabIndex={-1}>We couldn’t open this page</h1><p>Refresh to try again. If you just submitted something, check its status before sending it again.</p><button className="member-primary" type="button" onClick={()=>window.location.reload()}>Refresh page</button><a className="member-secondary" href="/app">Back to app</a></section>
   </div><AccessDock/></main>;
  return <main className="startup-screen">
   <div className="startup-panel startup-recovery">
    <p className="startup-brand"><img src="/assets/emorva-mark.png" alt="" width="42" height="42"/>emorva<span>.</span></p>
    <div className="startup-illustration"><StateGlyph kind="error"/></div>
    <h1 ref={this.heading} tabIndex={-1}>We couldn’t open this page</h1>
    <p>Refresh to try again. If you just submitted something, check its status before sending it again.</p>
    <div className="startup-actions">
     <button type="button" onClick={()=>window.location.reload()}>Refresh page</button>
     <a href="/">Back to home</a>
     <a href="/safety">Safety &amp; help</a>
    </div>
   </div>
  </main>;
 }
}
