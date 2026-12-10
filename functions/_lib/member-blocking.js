export const memberBlockingGuardEnabled=env=>env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true"||env.MEMBER_BLOCKING_ENABLED==="true";
export const memberBlockingEnabled=env=>env.MEMBER_BLOCKING_GUARDS_REQUIRED==="true"&&env.MEMBER_BLOCKING_ENABLED==="true";
// Expressions are SQL fragments chosen by the server, never values from the caller.
export const unblockedPairSql=(enabled,left,right)=>enabled?
 "(NOT EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a="+left+" AND member_b="+right+"))":"1";
export const interactionOpenSql=(enabled,interactionId)=>enabled?
 "(NOT EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id="+interactionId+"))":"1";
