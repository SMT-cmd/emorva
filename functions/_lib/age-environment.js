import {ApiError} from "./auth.js";

export function ageFlowEnabled(env){
 const flag=env.AGE_ASSURANCE_ENABLED;
 if(flag===undefined||flag==="true")return true;
 if(flag==="false")return false;
 throw new ApiError(503,"Age verification is temporarily unavailable.");
}
