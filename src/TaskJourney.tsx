import {useEffect,useRef,type ReactNode} from "react";
import {taskStep} from "../shared/task-journey";

/** A semantic progress indicator, not a fake completion percentage. */
export function TaskProgress({current,total,label}:{current:number;total:number;label:string}){
 const step=taskStep(current,total);
 return <div className="task-progress" role="group" aria-label={label}>
  <span>Step {step.current} of {step.total}</span>
  <span className="task-progress-track" aria-hidden="true">{Array.from({length:step.total},(_,index)=><i key={index} className={index<step.current?"done":""}/>)}</span>
 </div>;
}
/** Move focus to the new question (not the input, which would summon the keyboard). */
export function TaskHeading({children,stage,id}:{children:ReactNode;stage:string|number;id:string}){
 const ref=useRef<HTMLHeadingElement>(null),previous=useRef(stage);
 useEffect(()=>{if(previous.current!==stage){previous.current=stage;ref.current?.focus();}},[stage]);
 return <h2 className="task-heading" id={id} ref={ref} tabIndex={-1}>{children}</h2>;
}
