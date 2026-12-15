import {useEffect,useState} from "react";
import {agentStockFixturePath,canOpenAgentStockFixture} from "./agent-stock-purchase-fixture";

export default function AgentStockPurchaseFixtureLink({active,online,revision}:{
 active:boolean;online:boolean;revision:object;
}){
 const [verifiedRevision,setVerifiedRevision]=useState<object|null>(null);
 useEffect(()=>{
  if(!active||!online)return;
  const controller=new AbortController();
  void canOpenAgentStockFixture(window.location.origin,window.fetch.bind(window),controller.signal).then(ready=>{
   if(!controller.signal.aborted)setVerifiedRevision(ready?revision:null);
  });
  return ()=>controller.abort();
 },[active,online,revision]);
 return active&&online&&verifiedRevision===revision
  ?<a className="founder-light-action" href={agentStockFixturePath}>Buy credits (test only)</a>
  :null;
}
