import {makeCashWalletTestHandler} from "../_lib/cash-wallet-test-handler.js";
const handler=makeCashWalletTestHandler();
export const onRequestPost=({request,env})=>handler(request,env);
