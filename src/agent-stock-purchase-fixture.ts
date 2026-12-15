export const agentStockFixtureOrigin="https://emorva-stock-fixture.invalid";
export const agentStockFixturePath="/agent/stock";
const capability="agent-stock-synthetic-v1";

/** Never touch a production, preview, or dev transport. Even on the exact
 * fixture origin, a private authenticated readiness proof must match. */
export async function canOpenAgentStockFixture(origin:string,transport:typeof fetch,signal?:AbortSignal):Promise<boolean>{
 if(origin!==agentStockFixtureOrigin||signal?.aborted)return false;
 try {
  const response=await transport(agentStockFixturePath,{method:"HEAD",credentials:"same-origin",
    redirect:"error",cache:"no-store",signal});
  return !signal?.aborted&&response.status===204&&
    response.headers.get("x-emorva-stock-fixture")===capability;
 }catch{return false;}
}
