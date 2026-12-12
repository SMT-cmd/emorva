import {useEffect,useRef,type ReactNode} from "react";
import {taskStep} from "../shared/task-journey";

/** A semantic progress indicator, not a fake completion percentage. */
export function TaskProgress({current,total,label,prefix=""}:{current:number;total:number;label:string;prefix?:string}){
 const step=taskStep(current,total);
 return <div className="task-progress" role="group" aria-label={label}>
  <span>{prefix}Step {step.current} of {step.total}</span>
  <span className="task-progress-track" aria-hidden="true">{Array.from({length:step.total},(_,index)=><i key={index} className={index<step.current?"done":""}/>)}</span>
 </div>;
}
/** Move focus to the new question (not the input, which would summon the keyboard). */
export function TaskHeading({children,stage,id}:{children:ReactNode;stage:string|number;id:string}){
 const ref=useRef<HTMLHeadingElement>(null),previous=useRef(stage);
 useEffect(()=>{if(previous.current!==stage){previous.current=stage;ref.current?.focus();}},[stage]);
 return <h2 className="task-heading" id={id} ref={ref} tabIndex={-1}>{children}</h2>;
}

/** These are actual account prerequisites, not a synthetic five-step score. */
export function SetupProgress({ageConfirmed,profileSaved}:{ageConfirmed:boolean;profileSaved:boolean}){
 const completed=Number(ageConfirmed)+Number(profileSaved);
 return <div className="member-setup-overview">
  <div className="member-setup-ring" role="progressbar" aria-label="Account setup" aria-valuemin={0} aria-valuemax={2} aria-valuenow={completed} aria-valuetext={completed+" of 2 setup tasks complete"}>
   <svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><circle className="setup-ring-track" cx="60" cy="60" r="50"/><circle className="setup-ring-value" cx="60" cy="60" r="50" pathLength="100" strokeDasharray={completed*50+" 100"}/></svg>
   <span aria-hidden="true"><strong>{completed}/2</strong><small>Setup</small></span>
  </div>
  <div className="member-setup-checklist"><span>{ageConfirmed?"✓":"○"} Age check</span><span>{profileSaved?"✓":"○"} Profile</span></div>
 </div>;
}
