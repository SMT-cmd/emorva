import {getWebsiteMember} from "../_lib/website-member.js";
import {makeDirectTestHandler} from "../_lib/direct-payment-test-handler.js";
const handler=makeDirectTestHandler({getMember:getWebsiteMember});
export const onRequestPost=({request,env})=>handler(request,env);

export const onRequestGet=({request,env})=>handler(request,env);
