// Existing public policy text, shared by desktop and mobile. Layout-only change.
export type LegalTopic={id:string;heading:string;body:string};
export const privacyTopics:LegalTopic[]=[
  {
    "id": "privacy-1",
    "heading": "Information and choice",
    "body": "When you create an Emorva account, Emorva uses your account and profile settings, selected connection intentions and age-assurance status to operate your account. We remember your signup path to help you resume. The founder can see signup progress, referral sources and payment status. Crown portraits stay private until approved for publication. If you opt in, Emorva stores your confirmed email encrypted and uses Resend for review updates and one unfinished registration reminder. Turn these off in Account → Notifications."
  },
  {
    "id": "age-check-privacy",
    "heading": "Media and verification",
    "body": "With your consent, Emorva temporarily stores a document photo and selfie in private storage for the founder to review your age. They are removed after review or withdrawal and set to expire after 7 days at the latest. We keep your stated age, consent record, access log and decision. Completing an age check does not authorize anyone to see your profile. Profile media sharing requires a separate choice. Authorized founder safety review may inspect uploaded profile photos and videos and record internal moderation flags; this does not make them visible to other members. Members can manage visibility and blocking in their account. Where the account support form is available, members can request access, corrections, or deletion. A request does not immediately delete an account."
  },
  {
    "id": "privacy-3",
    "heading": "Financial and contact data",
    "body": "Payment outcomes must be verified server-side. Contact details must not be shown without both members' current permission. We will publish a full privacy notice before production onboarding."
  }
];
export const termsTopics:LegalTopic[]=[
  {
    "id": "terms-1",
    "heading": "Adults only",
    "body": "Emorva is intended only for adults aged 18 and over. Age assurance is mandatory for access to matching. Self-declared age is not enough."
  },
  {
    "id": "terms-2",
    "heading": "No guaranteed encounters",
    "body": "A connection fee covers the introduction only, not another person’s time, a meeting, or consent. Both people decide whether to take the next step."
  },
  {
    "id": "automated-use",
    "heading": "No scraping, mirroring or unauthorized reuse",
    "body": "Do not use automated tools to collect or copy information from Emorva without our written permission. Do not harvest member details, copy or mirror the site, use its content for AI training or indexing by AI services, or reverse engineer the service, except where applicable law expressly permits it. Ordinary search engines may index public pages in accordance with our crawler instructions. Never bypass access, privacy or rate controls."
  },
  {
    "id": "terms-4",
    "heading": "Current release",
    "body": "Review the price and terms shown at checkout before paying. Payment cannot replace age review."
  }
];
export function LegalArticle({privacy=false}:{privacy?:boolean}){
 return <article className="shell legal-copy">{(privacy?privacyTopics:termsTopics).map(topic=><section key={topic.id}><h2 id={topic.id}>{topic.heading}</h2><p>{topic.body}</p></section>)}</article>;
}
