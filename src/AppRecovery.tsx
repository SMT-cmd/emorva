import {Component,createRef,type ReactNode} from "react";
import {StateGlyph} from "./ExperienceState";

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
  return <main className="startup-screen">
   <div className="startup-panel startup-recovery">
    <p className="startup-brand"><img src="/assets/emorva-mark.png" alt="" width="42" height="42"/>emorva<span>.</span></p>
    <div className="startup-illustration"><StateGlyph kind="error"/></div>
    <h1 ref={this.heading} tabIndex={-1}>We couldn’t open this page</h1>
    <p>Refresh to try again. If you were submitting something, check whether it went through before sending it again.</p>
    <div className="startup-actions">
     <button type="button" onClick={()=>window.location.reload()}>Refresh page</button>
     <a href="/">Back to home</a>
     <a href="/safety">Safety &amp; help</a>
    </div>
   </div>
  </main>;
 }
}
