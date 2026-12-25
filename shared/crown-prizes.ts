// An expanded prize package is shown only when the server's independently
// approved, digest-pinned future round rules contain every exact term.
// Merely approving a proposed budget or displaying sponsor branding does not
// make the package published or payable.
export const expandedCrownPrizeTiers = [
  { title: "Face of Emorva", cash: 100000, annualPlan: 15000, banner: 150000, days: 90 },
  { title: "First runner-up", cash: 30000, annualPlan: 15000, banner: 60000, days: 30 },
  { title: "Second runner-up", cash: 15000, annualPlan: 15000, banner: 20000, days: 7 },
] as const;
export const expandedCrownCash = expandedCrownPrizeTiers.reduce((n,t)=>n+t.cash,0);
export const expandedCrownValue = expandedCrownPrizeTiers.reduce((n,t)=>n+t.cash+t.annualPlan+t.banner,0);
export const expandedCrownRules = [
  "Organizer-funded fixed prize: NGN 145000.00.",
  "Prize partner: Global Web Stores.",
  "Expanded prize package: NGN 420000.00 total listed value; NGN 145000.00 cash and NGN 275000.00 in Global Web Stores services.",
  "Face of Emorva: NGN 100000.00 cash, NGN 15000.00 annual website plan, and NGN 150000.00 90-day on-site spotlight.",
  "First runner-up: NGN 30000.00 cash, NGN 15000.00 annual website plan, and NGN 60000.00 30-day on-site spotlight.",
  "Second runner-up: NGN 15000.00 cash, NGN 15000.00 annual website plan, and NGN 20000.00 7-day on-site spotlight.",
] as const;
export function hasExpandedCrownPrizeRules(content: unknown): boolean {
  if(typeof content !== "string") return false;
  const lines=content.split(/\r?\n/);
  return expandedCrownRules.every(line=>lines.filter(x=>x===line).length===1)
    && lines.filter(x=>x.startsWith("Organizer-funded fixed prize:")).length===1
    && lines.filter(x=>x.startsWith("Expanded prize package:")).length===1;
}
export function hasOriginalCrownPrizeRules(content: unknown): boolean {
  if(typeof content !== "string") return false;
  const lines=content.split(/\r?\n/);
  return lines.filter(x=>x==="Organizer-funded fixed prize: NGN 100000.00.").length===1
    && lines.filter(x=>x.startsWith("Organizer-funded fixed prize:")).length===1
    && !lines.some(x=>x.startsWith("Expanded prize package:"));
}
