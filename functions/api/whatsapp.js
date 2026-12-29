import {founderAccess} from "../_lib/founder-access.js";
import {whatsapp} from "../_lib/whatsapp-group.js";
export const onRequest=ctx=>whatsapp(ctx,founderAccess);
