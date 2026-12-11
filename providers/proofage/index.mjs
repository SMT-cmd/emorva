import {ProofAgeClient} from "@proofage/node";
import {createProofAgeService} from "./proofage-adapter.mjs";

export default {
  async fetch(request, env) {
    if (env.PROOFAGE_ADAPTER_ENABLED !== "true" || !env.PROOFAGE_API_KEY || !env.PROOFAGE_SECRET_KEY)
      return Response.json({error:"Verification temporarily unavailable."},{status:503,headers:{"cache-control":"no-store"}});
    const client = new ProofAgeClient({
      apiKey:env.PROOFAGE_API_KEY,
      secretKey:env.PROOFAGE_SECRET_KEY,
      timeout:2300,
      retryAttempts:1,
    });
    return createProofAgeService({
      client, db:env.PROOFAGE_AGE_DB, workspaceId:env.PROOFAGE_WORKSPACE_ID,
      callbackUrl:env.PROOFAGE_RETURN_URL, expectedMode:env.PROOFAGE_MODE,
      verifiedPrivateConfig:env.PROOFAGE_PRIVATE_CONFIRMED==="true",
      verifiedNoPaymentMethod:env.PROOFAGE_NO_CARD_CONFIRMED==="true",
      maxReservations:Number(env.PROOFAGE_MAX_STARTS),
    }).fetch(request);
  },
};
