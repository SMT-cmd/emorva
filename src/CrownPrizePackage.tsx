import {expandedCrownPrizeTiers,expandedCrownCash,expandedCrownValue} from "../shared/crown-prizes";
const money=(n:number)=>"₦"+n.toLocaleString("en-NG");
export default function CrownPrizePackage(){
 return <section className="cr-prize-package" aria-labelledby="cr-prize-title">
  <h2 id="cr-prize-title">The prizes</h2>
  <p>{money(expandedCrownCash)} in cash · {money(expandedCrownValue-expandedCrownCash)} in business rewards</p>
  <ol className="cr-prize-tiers">
   {expandedCrownPrizeTiers.map(t=><li key={t.title}>
     <div className="cr-tier-heading"><h3>{t.title}</h3><strong>{money(t.cash+t.annualPlan+t.banner)}</strong></div>
     <p className="cr-tier-cash">{money(t.cash)} cash</p>
     <p>Annual GWS website plan · {money(t.annualPlan)}</p>
     <p>{t.days}-day GWS sponsored banner · {money(t.banner)}</p>
   </li>)}
  </ol>
  <small>Listed service values. Eligibility and redemption are subject to the published competition rules.</small>
 </section>;
}
