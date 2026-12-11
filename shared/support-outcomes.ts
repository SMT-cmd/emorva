export const supportTopics={
 account_help:"Account or sign-in help",
 safety_help:"Safety concern",
 privacy_access:"Request a copy of my data",
 privacy_correction:"Correct my data",
 privacy_deletion:"Request account deletion",
} as const;

export type SupportKind=keyof typeof supportTopics;

export const supportOutcomes={
 resolved_separately:{
  label:"Resolved through approved support process",
  description:"Support recorded that it handled your request separately. This ticket does not include any private details.",
  kinds:["account_help","safety_help","privacy_access","privacy_correction"],
 },
 closed_no_action:{
  label:"Reviewed; no action taken",
  description:"Support reviewed and closed this request without taking action.",
  kinds:["account_help","safety_help","privacy_access","privacy_correction","privacy_deletion"],
 },
 deletion_referred:{
  label:"Referred for separate deletion review",
  description:"Support forwarded your request for separate deletion review. Closing this ticket did not delete your account or data.",
  kinds:["privacy_deletion"],
 },
} as const satisfies Record<string,{label:string;description:string;kinds:readonly SupportKind[]}>;

export type SupportOutcome=keyof typeof supportOutcomes;
export function outcomesFor(kind:SupportKind):SupportOutcome[]{
 return (Object.keys(supportOutcomes) as SupportOutcome[]).filter(key=>
  (supportOutcomes[key].kinds as readonly SupportKind[]).includes(kind));
}
