import {Reviewer} from "./ReviewInbox";
import {CrownPortrait,PortraitEditor,SavedPortraitEditor} from "./CrownPortrait";
import {DEFAULT_FOCUS,type PortraitFocus} from "../shared/crown-portrait";
import {CrownAge,progress} from "./Journeys";
import {crownCommunityEligible,crownCommunityUrl} from "../shared/crown-community";
import {CompletionDialog} from "./CompletionDialog";
import {crownReferralAlias,namedCrownReferral} from "../shared/onboarding-link-status";
import { CrownGallery } from "./CrownGallery";
import { CrownReviewCard } from "./CrownReviewCard";
import CrownAgentSurplusReview from "./CrownAgentSurplusReview";
import { amounts, qualifier } from "../shared/crown-rules";
import { expandedCrownValue, expandedCrownCash, hasExpandedCrownPrizeRules } from "../shared/crown-prizes";
import CrownPrizePackage from "./CrownPrizePackage";
import CrownShare from "./CrownShare";
import { useEffect, useState } from "react";
import "./crown.css";

type Entry = {
 replacementRequired?:boolean;
 replacementSubmitted?:boolean;
 ageReady?:boolean;
 ageStage?:string;
 ageReviewId?:string;
 eligibility?:"declared"|"required"|"conflict";
 recommendation?:{decision?:string;agent?:string;flagged?:boolean};
  slug: string;
  display_name: string;
  photo_key: string;
  votes: number;
  focus?:PortraitFocus;
  position: number;
  qualified: boolean;
  needed: number;
};
type Round = {
  community?: string;
  practice?: boolean;
  memberEntry?: boolean;
  receipt?: { votes: number; amount: number; status: string; confirmed?:boolean; slug?:string; round?:string };
  campaignSchedule?:{onboardingOpens:number;votingOpens:number|null;registrationOpen:boolean};
  channelAnnouncementAvailable?:boolean;
  fylAnnouncementAvailable?:boolean;
  fylAnnouncementConsentVersion?:string;
  ownFylAnnouncementConsent?:{optedIn:boolean;version:string}|null;
  channelAnnouncementConsentVersion?:string;
  ownChannelAnnouncementConsent?:{optedIn:boolean;version:string}|null;
  contestantReady?:{ready:boolean;verified?:boolean;age?:number;eligibility?:"declared"|"required"|"conflict";next?:"signup"|"age"|"profile"|"telegram"|"media"|"supporter"|"eligibility"};
  ownAgeStage?:string;
  replacementRequired?:boolean;
  declinedPortraits?: {slug:string;display_name:string;declined_ms:number;state:"used"|"requested"|"available"|"orders";notificationState?:string|null;notificationChannel?:string|null}[];
  futureScheduleId?:string;
  canSelectVotingStart?:boolean;
  sandbox?: boolean;
  liveCheckout?: boolean;
  checkoutProvider?: "paystack";
  liveRules?: {content: string;digest: string;voterTermsVersion?:string};
  ownAgentMeasurement?: {available:boolean;optedIn:boolean};
  ownAgentReward?: {available:boolean;optedIn:boolean};
  rewardReviewAvailable?: boolean;
  agentMeasurement?: {rows:{agent:string;alias?:string;linkedEntrants:number;countedVotes:number}[];recruitmentRows?:{agent:string;alias?:string;proofEntrants:number;countedVotes:number}[];limited:boolean;cohortMin:number};
  phase: "open" | "closed" | "upcoming" | "unavailable";
  entries: Entry[];
  round?: string;
  end?: number;
  admin?: boolean;
  queue?: Entry[];
  signedIn?: boolean;
  mine?: "pending" | "approved" | "withdrawn";
  slug?: string;
};
const manage = new URLSearchParams(location.search).get("manage") === "1";
const query = new URLSearchParams(location.search);
const endpoint = "/api/crown" + (manage ? "?manage=1" : "");
const reference = query.get("reference");
const selected = query.get("entry");
const shareSupported = typeof navigator.share === "function";
const format = (n: number) => n.toLocaleString("en-NG");
const photo = (key: string) =>
  endpoint + (manage ? "&" : "?") + "photo=" + encodeURIComponent(key);
async function call(data?: object) {
  const response = await fetch(
    !data && reference && !manage
      ? endpoint + "?reference=" + encodeURIComponent(reference)
      : endpoint,
    {
      method: data ? "POST" : "GET",
      cache: "no-store",
      referrerPolicy: "same-origin",
      signal: AbortSignal.timeout(14000),
      headers: { "Content-Type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    },
  );
  const result = (await response.json().catch(() => null)) as
    (Round & { error?: string }) | null;
  if (!response.ok || !result)
    throw new Error(
      result?.error ||
        "We couldn’t reach Crown. Check your connection and retry.",
    );
  return result;
}
async function prepare(file: File) {
  if (
    !/^image\/(jpeg|webp|png)$/.test(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw Error("Choose a JPG, PNG or WebP under 12 MB.");
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 900 / Math.max(image.width, image.height));
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  for (const quality of [0.86, 0.72, 0.55, 0.4]) {
    const jpeg = canvas.toDataURL("image/jpeg", quality);
    if (jpeg.length < 260000) return jpeg;
  }
  throw Error("Choose a smaller portrait.");
}
export default function Crown() {
  const [round, set] = useState<Round>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [notice, tell] = useState("");
  const [age,setAge]=useState(""),[woman,setWoman]=useState(false);
  const [name, rename] = useState(""),
    [pic, preview] = useState(""),
    [focus,setFocus]=useState<PortraitFocus>({...DEFAULT_FOCUS}),
    [consent, agree] = useState(false),
    [reviewAgent,setReviewAgent]=useState(""),
    [channelConsent, agreeChannel] = useState(false),
    [fylConsent, agreeFyl] = useState(false),
    [entryRulesAccepted, acceptEntryRules] = useState(false),
    [search, find] = useState("");
  const [qty, amount] = useState(query.get("votes") || "2"),
    [confirm, ask] = useState(false),
    [now, tick] = useState(Date.now());
  const [communityPrompt,setCommunityPrompt]=useState(false);
  const communityHref=crownCommunityUrl(round?.community);
  const communityEligible=!manage&&Boolean(round&&crownCommunityEligible(round));
  useEffect(()=>{
    if(!communityEligible||!round?.round||!round.slug||round.liveCheckout){setCommunityPrompt(false);return;}
    const key="emorva-crown-community:"+round.round+":"+round.slug;
    try{if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,"shown");}catch{}
    setCommunityPrompt(true);
  },[communityEligible,round?.round,round?.slug,round?.liveCheckout]);
  const [opening,setOpening]=useState(""),[closing,setClosing]=useState(""),[futureRules,setFutureRules]=useState(""),[votingStart,setVotingStart]=useState("");
  const [id, setId] = useState(""),
    [date, setDate] = useState("");
  const refresh = async (data?: object, message = "") => {
    wait(true);
    fail("");
    tell("");
    try {
      if (data) {
        await call({ ...data, round: round?.round });
        tell(message);
        preview("");
        agree(false);
        acceptEntryRules(false);
        ask(false);
      }
      const state = await call();
      if (!Array.isArray(state.entries))
        throw Error("Competition data unavailable.");
      set(state);
      tick(Date.now());
    } catch (e) {
      fail(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Check your connection and refresh to see the latest status.",
      );
    } finally {
      wait(false);
    }
  };
  useEffect(() => {
    document.title = "Emorva Crown";
    try{sessionStorage.removeItem("emorva-crown-journey");}catch{}
    void refresh();
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!round?.round || (!reference&&round.phase !== "open") || busy || (reference&&round.receipt?.status!=="Awaiting confirmation")) return;
    let current = true;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const next = await call();
        if (
          current &&
          next.round === round.round &&
          Array.isArray(next.entries)
        ) {
          set(next);
          tick(Date.now());
        }
      } catch {
        /* Preserve edits and the last successful leaderboard until refresh. */
      }
    }, reference?5000:30000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [round?.round, round?.phase, round?.receipt?.status, busy]);
  const [email, mail] = useState("");
  const [acceptedRules, acceptRules] = useState(false);
  useEffect(() => { acceptRules(false); acceptEntryRules(false); },[round?.liveRules?.digest]);
  const contestant = round?.entries.find(
    (e) => e.slug === selected && round.round === query.get("round"),
  );
  async function checkout() {
    wait(true);
    fail("");
    try {
      const live=Boolean(round?.liveCheckout && round?.liveRules);
      const attemptKey="crown-order:" + round?.round + ":" + selected + ":" + qty + ":" + round?.liveRules?.digest;
      let purchaseId: string | null = null;
      if(live) {
        purchaseId=sessionStorage.getItem(attemptKey) || crypto.randomUUID();
        sessionStorage.setItem(attemptKey,purchaseId);
      }
      const result = (await call({
        action: "checkout",
        ...(live ? {purchaseId,voterTermsVersion:round?.liveRules?.voterTermsVersion,adultConfirmed:acceptedRules,acceptRules:acceptedRules,rulesDigest:round?.liveRules?.digest} : {}),
        round: round?.round,
        slug: selected,
        email,
        votes: Number(qty),
      })) as unknown as { url: string };
      const target = new URL(result.url);
      if (target.origin !== (live ? (round?.checkoutProvider==="paystack" ? "https://checkout.paystack.com" : "https://buildwave.slttradehub.trade") : "https://checkout.korapay.com"))
        throw Error("Checkout unavailable.");
      if (live) {
        if(namedInvite&&purchaseId&&round?.checkoutProvider==="paystack")sessionStorage.setItem("crown-agent:crown-direct-"+purchaseId,namedInvite);
        sessionStorage.removeItem(attemptKey);
      }
      location.assign(target.href);
    } catch (e) {
      fail(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Checkout unavailable. Please retry.",
      );
      wait(false);
    }
  }
  const open =
    round?.phase === "open" && (round.practice || Number(round.end) > now);
  useEffect(() => {
    if (manage && open && location.hash.startsWith("#review-"))
      (document.getElementById(location.hash.slice(1))||document.getElementById("review-entries"))?.scrollIntoView();
    if (contestant && location.hash === "#votes")
      document.getElementById("votes")?.scrollIntoView();
  }, [contestant?.slug,open]);
  const url =
    round?.mine === "approved"
      ? location.origin + "/vote/" + round.round + "/" + round.slug
      : "";
  const valid = /^(?:[1-9]\d{0,2}|1000)$/.test(qty) && (!round?.liveRules || Number(qty)>=2);
  const crownAlias=crownReferralAlias(location.search);
  const namedInvite=namedCrownReferral(location.search)??(()=>{if(!reference)return null;try{const stored=sessionStorage.getItem("crown-agent:"+reference);return stored?namedCrownReferral("?agentInvite="+encodeURIComponent(stored)):null}catch{return null}})();
  const crownStandings=namedInvite?"/crown?agentInvite="+encodeURIComponent(namedInvite)+"#leaderboard":"/crown#leaderboard";
  const joinHref = round?.signedIn ? "#join-crown" : namedInvite?"/"+namedInvite+"?return=%2Fcrown":crownAlias ? "/a/"+crownAlias+"?return=%2Fcrown" : "/sign-in/email?mode=signup&return=%2Fcrown%23join-crown";
  const attributedSignin = namedInvite?"/"+namedInvite+"?return=%2Fcrown&mode=login":"/sign-in/email?return=%2Fcrown%23join-crown";
  const attributedMatch = namedInvite?"/"+namedInvite:"/sign-in/email?mode=signup&return=%2Fapp";
  const onboardingStep = round?.contestantReady?.next;
  const supporterOnly = Boolean(round?.signedIn && onboardingStep === "supporter");
  useEffect(() => {
    if (!supporterOnly) return;
    if (location.hash === "#join-crown") {
      history.replaceState(history.state, "", location.pathname + location.search + "#leaderboard");
    }
    if (location.hash === "#leaderboard") document.getElementById("leaderboard")?.scrollIntoView();
  }, [supporterOnly]);
  const verified=round?.contestantReady?.verified===true;
  const votePath=contestant?"/crown?round="+round?.round+"&entry="+contestant.slug+"&votes="+(valid?qty:"2")+"#votes":"/crown#leaderboard";
  const [section,selectSection]=useState(location.hash);
  const replacementMode=section==="#replace-portrait"&&!manage;
  useEffect(()=>{const changed=()=>selectSection(location.hash);window.addEventListener("hashchange",changed);return()=>window.removeEventListener("hashchange",changed)},[]);
  useEffect(()=>{
   if(!round||manage||contestant)return;
   if(section==="#join-crown"||section==="#leaderboard"||replacementMode)requestAnimationFrame(()=>document.getElementById(section.slice(1))?.scrollIntoView());
  },[section,round?.round,round?.phase,round?.mine,round?.signedIn,round?.replacementRequired,round?.contestantReady?.ready,contestant?.slug]);
  useEffect(()=>{
   if(!round?.signedIn||!round.campaignSchedule||manage)return;
   const destination=contestant?votePath:section==="#join-crown"?"/crown#join-crown":replacementMode?"/crown#replace-portrait":null;
   if(!destination)return;
   const t=setTimeout(()=>void progress({destination}).catch(()=>{}),350);
   return ()=>clearTimeout(t);
  },[round?.signedIn,round?.round,votePath,section]);
  const reloadAge=async()=>{const next=await call();set(next);return next.contestantReady?.verified===true};
  const visibleVoteForm = Boolean(!manage && !round?.practice && contestant && open && (round?.liveCheckout || round?.sandbox));
  const prizePartner = Boolean(round?.campaignSchedule && round.liveRules?.content.split(/\r?\n/).includes("Prize partner: Global Web Stores."));
  const expandedPrizes = Boolean(!manage && !round?.practice && !round?.sandbox && round?.campaignSchedule && hasExpandedCrownPrizeRules(round.liveRules?.content));
  return (
    <main className={manage?"crown crown-manage":"crown"}>
      {communityPrompt&&communityEligible&&communityHref&&<CompletionDialog title={round?.mine==="pending"?"Entry received":"You’re in!"} detail="While you wait for voting to begin, join the Emorva Crown community for contest updates and announcements." primary={{label:"Join Telegram community",href:communityHref}} secondary={{label:"Not now"}} onDismiss={()=>setCommunityPrompt(false)}/>}
      <header>
        <a href={namedInvite==="fyl-connect"?"/fyl-connect/crown":"/"} className="cr-logo">
          <img src="/assets/emorva-mark.png" width="31" height="31" alt="" />
          emorva.
        </a>
        <a href={manage ? "/founder" : namedInvite&&!round?.signedIn?attributedMatch:"/app"}>
          {manage ? "Admin desk" : "Member space"}
        </a>
      </header>
      <div className="cr-layout">
        <aside>
          <img src="/assets/portrait.jpg" alt="" className="cr-cover" />
          <div>
            <h1>
              Emorva <i>Crown</i>
            </h1>
            {prizePartner && <small className="cr-prize-partner">Prize partner: Global Web Stores</small>}
            <p className="cr-hero-tagline">{expandedPrizes ? "Become the Face of Emorva." : "Own the spotlight."}</p>
            <p className="cr-hero-prize">
              {!round ? "Community competition · 18+" : round.practice
                ? "Free practice round · No cash prize"
                : round.liveRules
                  ? <>{expandedPrizes ? <>₦{format(expandedCrownValue)} in cash &amp; rewards <br/>₦{format(expandedCrownCash)} total cash prizes</> : "₦100,000 cash grand prize"}{open && <span className="cr-hero-entry"> · Free entry (18+)</span>}</>
                  : round.sandbox ? "Competition preview · No live payments" : "Community competition · 18+"}
            </p>
          </div>
        </aside>
        <article>
          {manage && <div className="cr-top">
            <strong>
              {!round ? (manage ? "Contest management" : "Emorva Crown") : round.practice
                ? "Practice · 18+"
                : manage
                  ? "Contest management"
                  : round.liveRules ? "Competition · 18+" : round.sandbox ? "Competition preview" : "Emorva Crown"}
            </strong>
            <button
              className="cr-text"
              disabled={busy}
              onClick={() => refresh()}
            >
              Refresh
            </button>
          </div>}
          {busy && (
            <p role="status">{round ? "Updating…" : "Loading competition…"}</p>
          )}
          {notice && <p role="status">{notice}</p>}
          {error && (
            <div role="alert">
              {error}{" "}
              <button
                className="cr-text"
                disabled={busy}
                onClick={() => refresh()}
              >
                Check status
              </button>
            </div>
          )}
          {!round && error && manage && (
            <a href="/founder">Sign in as admin</a>
          )}
          {round && (
            <>
              {reference&&!round.receipt&&<p role="status">Receipt unavailable in this browser. Keep your reference and contact support before paying again.</p>}
              {reference&&!round.receipt?.confirmed&&<button onClick={()=>void refresh()} disabled={busy}>Check payment status</button>}
              {round.receipt && (
                <section role="status">
                  <h3>{round.liveRules ? "Latest Crown order" : "Test receipt"}</h3>
                  <strong>{round.receipt.status}</strong>
                  <p>
                    {format(round.receipt.votes)} votes · ₦
                    {format(round.receipt.amount)}
                  </p>
                  <small>{reference}</small>
                  {round.receipt.confirmed&&round.liveRules&&<div>
                    <p>Your payment was independently verified and your votes were counted.</p>
                    {round.liveCheckout&&round.receipt.slug&&round.receipt.round===round.round&&<a className="cr-cta" href={namedInvite?"/crown?round="+encodeURIComponent(round.receipt.round??"")+"&entry="+encodeURIComponent(round.receipt.slug)+"&votes=2&agentInvite="+encodeURIComponent(namedInvite)+"#votes":"/vote/"+round.receipt.round+"/"+round.receipt.slug}>Vote again for this contestant</a>}
                    {round.liveCheckout&&<a className="cr-cta" href={crownStandings}>Choose another contestant</a>}
                    {round.signedIn?<a href="/app?view=discover">Explore Emorva connections (optional)</a>:<a className="cr-cta" href={attributedMatch}>Join Emorva matchmaking (optional)</a>}
                  </div>}
                </section>
              )}
              {manage && round.rewardReviewAvailable && !open && round.round && <CrownAgentSurplusReview round={round.round}/>}
              {round.agentMeasurement && manage && (
                <section>
                  <h3>Entrants linked to approved agents</h3>
                  <p>These entries opted into private reporting. A link does not prove who brought the contestant. No rewards or vote revenue shares are assigned.</p>
                  <p>Counted paid votes exclude reversals. Groups of fewer than {round.agentMeasurement.cohortMin} entrants are hidden.</p>
                  {round.agentMeasurement.limited ? <p>This round is too large for this pilot report.</p> :
                    round.agentMeasurement.rows.length ? <ul>
                      {round.agentMeasurement.rows.map((row,index)=><li key={row.alias || index}>
                        <strong>{row.agent}{row.alias ? " · "+row.alias : ""}</strong>: {format(row.linkedEntrants)} linked entrants, {format(row.countedVotes)} counted paid votes
                      </li>)}
                    </ul> : <p>No groups can be shown.</p>}
                  {round.agentMeasurement.recruitmentRows && !round.agentMeasurement.limited && <>
                    <h4>Entrants with verified signup-link evidence</h4>
                    <p>Only optional, new email signup records with a reviewed agent link used at first account creation are included. Existing accounts, Telegram-only signups and later agent selections are not inferred. This is measurement only, not a reward.</p>
                    {round.agentMeasurement.recruitmentRows.length ? <ul>
                      {round.agentMeasurement.recruitmentRows.map((row,index)=><li key={row.alias || index}>
                       <strong>{row.agent}{row.alias ? " · "+row.alias : ""}</strong>: {format(row.proofEntrants)} proven signup-link entrants, {format(row.countedVotes)} counted paid votes
                      </li>)}
                    </ul> : <p>No provenance-backed groups can be shown.</p>}
                  </>}
                </section>
              )}
              {!manage && round.ownAgentMeasurement &&
                (round.ownAgentMeasurement.available || round.ownAgentMeasurement.optedIn) && (
                <section>
                  <h3>Optional agent reporting</h3>
                  <p>Allow the organizer to include your approved entry and counted votes in a private report grouped by the approved Emorva agent already linked to your account. Your name or photo is not included in that report. This is optional and won’t affect your entry, votes, or prize.</p>
                  <button disabled={busy} onClick={()=>void refresh(
                    {action:"agent_measurement",optedIn:!round.ownAgentMeasurement?.optedIn},
                    round.ownAgentMeasurement?.optedIn ? "You’re no longer included in agent reporting." : "You’ve allowed private agent reporting."
                  )}>{round.ownAgentMeasurement.optedIn ? "Stop including my entry" : "Include my entry"}</button>
                </section>
              )}
              {!manage && round.ownAgentReward && (round.ownAgentReward.available || round.ownAgentReward.optedIn) && (
                <section>
                  <h3>Optional agent reward review</h3>
                  <p>Read the published contest and reward rules. You may separately choose to let the organizer use your verified signup-link evidence and individually qualifying votes when reviewing the shared agent surplus pool. No reward is guaranteed. This won’t affect your votes, entry or prize.</p>
                  <a href="#crown-rules">Read published rules</a>
                  <button disabled={busy} onClick={()=>void refresh(
                    {action:"agent_reward_measurement",optedIn:!round.ownAgentReward?.optedIn,rulesDigest:round.liveRules?.digest},
                    round.ownAgentReward?.optedIn?"You’re no longer included in reward review.":"You’ve allowed private reward review."
                  )}>{round.ownAgentReward.optedIn?"Stop including my entry in reward review":"Allow private reward review"}</button>
                </section>
              )}
              {selected && !contestant && (
                <p role="alert">
                  That entry is no longer listed. Choose a contestant below.
                </p>
              )}
              {manage && <section><h2>{open?"Entries are open":round.end?"This round has ended":"No active round"}</h2>{round.end&&<p>{open?"Closes":"Closed"} {new Date(round.end).toLocaleString("en-GB",{timeZone:"Africa/Lagos",dateStyle:"medium",timeStyle:"short"})} WAT</p>}{round.campaignSchedule&&<p>{round.campaignSchedule.votingOpens===null?"Voting start remains unannounced.":"Voting opens "+new Date(round.campaignSchedule.votingOpens).toLocaleString("en-GB",{timeZone:"Africa/Lagos",dateStyle:"medium",timeStyle:"short"})+" WAT"}</p>}</section>}
              {!replacementMode&&!manage && !contestant && !reference && <div className="cr-intro"><div className="cr-primary-actions"><a className="cr-cta cr-secondary" href="#leaderboard">Vote for a contestant</a>{open&&!round.mine&&!supporterOnly&&<a className="cr-cta" href={joinHref}>Enter Crown free</a>}</div>{open&&!round.signedIn&&<a className="cr-signin" href={attributedSignin}>Already a member? Sign in</a>}</div>}
              {expandedPrizes && !contestant && !reference && <CrownPrizePackage/>}
              {manage&&round.futureScheduleId&&<form onSubmit={e=>{e.preventDefault();void refresh({action:"schedule_future",id:round.futureScheduleId,opensMs:Date.parse(opening+":00+01:00"),closesMs:Date.parse(closing+":00+01:00"),rules:futureRules,confirmSchedule:true},"Future onboarding scheduled.")}}><h3>Schedule approved future round</h3><p>{round.futureScheduleId} · Do not change existing published rules. Only the independently pinned future rules can be submitted.</p><label>Onboarding opens (WAT)<input type="datetime-local" required value={opening} onChange={e=>setOpening(e.target.value)}/></label><label>Registration and voting close (WAT)<input type="datetime-local" required value={closing} onChange={e=>setClosing(e.target.value)}/></label><label>Exact approved published rules<textarea required value={futureRules} onChange={e=>setFutureRules(e.target.value)}/></label><button disabled={busy}>Confirm future round</button></form>}
              {manage&&round.campaignSchedule&&open&&round.campaignSchedule.votingOpens===null&&<section><h3>Voting start</h3>{round.canSelectVotingStart?<form onSubmit={e=>{e.preventDefault();void refresh({action:"select_voting_start",votingOpensMs:Date.parse(votingStart+":00+01:00"),confirmVotingStart:true},"Voting start selected.")}}><label>Voting opens (WAT, at least 72 hours after onboarding opens)<input type="datetime-local" required value={votingStart} onChange={e=>setVotingStart(e.target.value)}/></label><button disabled={busy}>Confirm voting start</button></form>:<p>Separate paid Crown approval and operational clearance are required before scheduling voting.</p>}</section>}
              {manage && round.phase === "unavailable" && (
                <p>No competition is available. Entries and payments are closed.</p>
              )}
              {round.admin && !open && !round.liveRules && !round.futureScheduleId && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void refresh(
                      {
                        action: "schedule",
                        id,
                        end: Date.parse(date + ":00+01:00"),
                      },
                      "Preview round opened.",
                    );
                  }}
                >
                  <label>
                    Round name
                    <input
                      required
                      pattern="[a-z0-9\-]+"
                      maxLength={48}
                      value={id}
                      onChange={(e) => setId(e.target.value)}
                      placeholder="january-edition"
                    />
                  </label>
                  <label>
                    Close entries (WAT)
                    <input
                      type="datetime-local"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </label>
                  <button disabled={busy}>Open preview entries</button>
                </form>
              )}
              {round.admin && open && (
                <section id="review-entries" style={{scrollMarginTop:80}}>
                  <h3>{round.practice ? "Manage published entries" : "Crown Review"} · {round.queue?.length||0} pending</h3>
                  {!round.queue?.length && <p>You’re caught up.</p>}
                  <div className="cr-review-list">{round.queue?.map(e=><CrownReviewCard key={e.slug} entry={e} photoUrl={photo(e.photo_key)} busy={busy} practice={!!round.practice}
                    onApprove={()=>void refresh({action:"approve",slug:e.slug,photoKey:e.photo_key},"Entry published.")}
                    onDecline={()=>{if(!round.practice||window.confirm("Remove this practice entry, picture and votes?"))void refresh({action:"decline",slug:e.slug,photoKey:e.photo_key},"Entry removed.")}}/>)}</div>
                </section>
              )}
              {manage&&open&&!!round.declinedPortraits?.length&&<section className="cr-entry-steps" aria-label="Declined Crown portraits"><h3>Declined portraits</h3><p>Only moderator-declined portraits are listed here. Send a one-time replacement request to a selected entrant if you want to review a different photo. Voluntary withdrawals and entries with payment orders stay locked.</p>{round.declinedPortraits.map(item=><article key={item.slug} className="cr-review"><h4>{item.display_name}</h4><p>{item.state==="requested"?"Replacement requested. Share the link below.":item.state==="used"?"Replacement already used.":item.state==="orders"?"Payment order exists; manual resolution required.":"Declined by a moderator"}</p>{item.state==="available"&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm("Request one new portrait from "+item.display_name+"? This only reopens that entrant after they submit a fresh photo."))void refresh({action:"request_declined_replacement",slug:item.slug,confirm:true},"Replacement requested. Check the private notification status below.");}}>Request new portrait</button>}{item.state==="requested"&&<><p role="status">{item.notificationState==="accepted"?"Notification accepted by "+(item.notificationChannel==="telegram"?"Telegram":"email provider")+".":item.notificationState==="check"?"Delivery unconfirmed. Check before contacting again.":item.notificationState==="unavailable"?"No authorized channel could deliver. Share the link privately if needed.":item.notificationState==="cancelled"?"Notification cancelled; request changed.":item.notificationState==="not_installed"?"Notification service is not installed.":item.notificationState?"Notification queued; awaiting provider confirmation.":"No automatic notification recorded for this earlier request."}</p>{item.notificationState==null&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm("Send one private replacement notice to "+item.display_name+"?"))void refresh({action:"notify_declined_replacement",slug:item.slug,confirm:true},"Notification queued.");}}>Notify contestant</button>}<button type="button" disabled={busy} onClick={async()=>{try{await navigator.clipboard.writeText(location.origin+"/crown#replace-portrait");tell("Replacement link copied.")}catch{tell(location.origin+"/crown#replace-portrait")}}}>Copy direct replacement link</button></>}</article>)}</section>}
              {!manage&&contestant&&!visibleVoteForm&&<section id="votes"><h3>{contestant.display_name}</h3><CrownPortrait src={photo(contestant.photo_key)} alt={"Contest portrait of "+contestant.display_name} focus={contestant.focus} large/><p>{format(contestant.votes)} {contestant.votes===1?"vote":"votes"}</p><p>Voting is not open.</p><a href={crownStandings}>View contestants</a></section>}
              {visibleVoteForm && contestant && (
                <section id="votes">
                  <h3>Vote for {contestant.display_name}</h3>
                  <CrownPortrait src={photo(contestant.photo_key)} alt={"Contest portrait of "+contestant.display_name} focus={contestant.focus} large/>
                  <p>{format(contestant.votes)} {contestant.votes===1?"vote":"votes"}</p>
                  <p>
                    ₦50 per vote.{" "}
                    {round.liveCheckout ? "Minimum: two votes for ₦100." : round.sandbox && open
                      ? "Test mode only. No real payments."
                      : "Payments are closed."}
                  </p>
                  <div className="cr-options">
                    {(round.liveRules ? [2,...amounts.slice(1)] : amounts).map((n) => (
                      <button
                        key={n}
                        aria-pressed={String(n) === qty}
                        onClick={() => amount(String(n))}
                      >
                        {format(n)}
                      </button>
                    ))}
                  </div>
                  <label>
                    Number of votes
                    <input
                      inputMode="numeric"
                      value={qty}
                      onChange={(e) => amount(e.target.value)}
                      maxLength={6}
                    />
                  </label>
                  <output aria-live="polite">
                    {valid
                      ? "₦" + format(Number(qty) * 50)
                      : (round.liveRules ? "Enter 2 to 1,000 whole votes." : "Enter 1 to 1,000 whole votes.")}
                  </output>
                  {round.checkoutProvider==="paystack"&&<p>No account or ID upload needed. Paystack uses your email for the receipt.</p>}
                  {round.liveRules && <details id="crown-rules">
                    <summary>Published contest rules</summary>
                    <p style={{whiteSpace:"pre-wrap"}}>{round.liveRules.content}</p>
                  </details>}
                  {contestant && (round.sandbox || (round.liveCheckout&&round.checkoutProvider==="paystack") || (round.liveCheckout && round.signedIn&&(!round.campaignSchedule||verified))) && open && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void checkout();
                      }}
                    >
                      <label>
                        {round.liveCheckout ? "Receipt email" : "Test receipt email"}
                        <input
                          type="email" autoComplete="email"
                          required
                          maxLength={254}
                          value={email}
                          onChange={(e) => mail(e.target.value)}
                        />
                      </label>
                      {round.liveCheckout && <label>
                        <input type="checkbox" required checked={acceptedRules}
                          onChange={event=>acceptRules(event.target.checked)} />
                        I’m 18 or older, I’m not voting for myself and I accept the contest rules.
                      </label>}
                      <button disabled={!valid || busy || (round.liveCheckout && !acceptedRules)}>
                        {busy ? "Connecting…" : round.liveCheckout
                          ? (round.checkoutProvider==="paystack" ? "Continue to Paystack" : "Continue to Build Wave") : "Continue to Kora test checkout"}
                      </button>
                      {error && <p role="alert">{error}</p>}
                    </form>
                  )}
                </section>
              )}
              {!replacementMode&&!manage&&!contestant&&!reference&&<CrownGallery entries={round.entries} round={round.round||""} search={search} onSearch={find} photo={photo} canVote={Boolean(round.liveCheckout&&open)} open={Boolean(open)} supporterOnly={supporterOnly} agentInvite={namedInvite}/>}
              <div id="join-crown" className="cr-join-anchor" />
              {!manage&&!contestant&&!reference&&(replacementMode||round.replacementRequired)&&<section id="replace-portrait" className="cr-entry-steps" aria-label="Replace Crown portrait"><h3>Replace your Crown portrait</h3>{!open?<p>Portrait replacement is unavailable because this round is not open.</p>:!round.signedIn?<><p>Use the same account you entered Crown with. Sign in to see your private replacement request.</p><a className="cr-cta" href="/sign-in/email?mode=login&return=%2Fcrown%23replace-portrait">Sign in to replace portrait</a></>:round.replacementRequired?<><p>Our review team requested a new portrait. Your entry, voting link and any confirmed votes stay the same. Do not withdraw or create another account.</p>{round.contestantReady?.ready?<form onSubmit={e=>{e.preventDefault();void refresh({action:"replace_portrait",slug:round.slug,photo:pic,focus,consent},"Replacement sent for review.");}}><label>New Crown portrait<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={async e=>{const file=e.target.files?.[0];preview("");setFocus({...DEFAULT_FOCUS});agree(false);fail("");if(!file)return;wait(true);try{preview(await prepare(file))}catch(err){fail(err instanceof Error?err.message:"Choose a readable JPG.")}finally{wait(false)}}}/></label>{pic&&<PortraitEditor src={pic} alt="Your replacement portrait" value={focus} onChange={setFocus} busy={busy}/>}<label className="cr-check"><input type="checkbox" required checked={consent} onChange={e=>agree(e.target.checked)}/>I own this new portrait and agree to display it with my name publicly after approval.</label>{error&&<p role="alert">{error}</p>}<button disabled={busy||!pic||!consent}>Send replacement for review</button></form>:<><p>Complete your private age verification and confirm Crown eligibility before uploading.</p>{!verified&&<CrownAge role="contest" age={round.contestantReady?.age||0} onDone={reloadAge}/>}</>}</>:<p role="status">{round.mine==="withdrawn"?"This entry is no longer listed. Contact support; do not create another account.":round.mine==="approved"?"Your entry is already published. No replacement is requested.":round.mine==="pending"?"Your entry is awaiting review. No replacement is requested right now.":"No Crown portrait replacement is requested for this account. Make sure you signed in with your original account."}</p>}</section>}
              {!replacementMode&&!manage&&!contestant&&!reference&&section!=="#leaderboard"&&open&&round.signedIn&&round.campaignSchedule&&!supporterOnly&&!round.mine&&<div className="cr-entry-steps">
                <p><b>Age verification:</b> {verified?"Verified.":round.ownAgeStage==="pending"?"Photos received. Review pending.":"Not verified yet."} Complete age verification before uploading your Crown portrait.</p>
                {!verified&&<details><summary>{round.ownAgeStage==="pending"?"View age review status":"Start private age verification"}</summary><CrownAge role="contest" age={round.contestantReady?.age||0} onDone={reloadAge}/></details>}
              </div>}
              {!manage&&!contestant&&!reference&&round.campaignSchedule&&round.signedIn&&supporterOnly&&<p className="cr-eligibility-help">Crown entry is for women aged 18 or older. Your current account details do not meet this requirement. You can still view and support contestants. If your recorded account details are incorrect, <a href="/app?view=profile&section=support">contact support</a>.</p>}
              {!replacementMode&&!manage &&
                open &&
                !contestant && !reference && section!=="#leaderboard" && !round.mine &&
                !supporterOnly && (!round.campaignSchedule || !round.signedIn || verified) &&
                (round.signedIn ? (
                  <form id="crown-entry-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void refresh(
                        { action: "enter", reviewAgent, name, photo: pic, focus, consent, channelAnnouncementConsent:round.channelAnnouncementAvailable&&channelConsent, channelAnnouncementConsentVersion:round.channelAnnouncementConsentVersion,fylAnnouncementConsent:round.fylAnnouncementAvailable&&fylConsent,fylAnnouncementConsentVersion:round.fylAnnouncementConsentVersion, ...(round.campaignSchedule?{woman18:woman,age:round.contestantReady?.age||Number(age)}:{}), ...(round.checkoutProvider==="paystack"?{acceptEntryRules:entryRulesAccepted,rulesDigest:round.liveRules?.digest}:{}) },
                        round.practice
                          ? "Your link is ready."
                          : "Entry sent for review.",
                      );
                    }}
                  >
                    <h3>
                      {round.practice
                        ? "Register for practice"
                        : "Enter the contest"}
                    </h3>
                    <p>
                      {round.practice
                        ? round.memberEntry ? "For women aged 18+. Your public entry is separate from your private profile. Sign in to this account to manage it." : "Use this browser to manage or remove your entry. Registration is separate from your matchmaking account."
                        : "Choose one public portrait and a name. Your age is verified. Your entry stays private until our review team approves your portrait. No Telegram or matchmaking profile needed."}
                    </p>
                    <label>
                      Public name
                      <input
                        value={name}
                        required
                        minLength={2}
                        maxLength={36}
                        onChange={(e) => rename(e.target.value)}
                        placeholder="First name or nickname"
                      />
                    </label>
                    {round.campaignSchedule&&<>
                     {round.contestantReady?.age?<p>Account age · {round.contestantReady.age}</p>:<label>Age in years<input type="number" inputMode="numeric" min={18} max={99} required value={age} onChange={e=>setAge(e.target.value)}/></label>}
                     <label className="cr-check"><input type="checkbox" required checked={woman} onChange={e=>setWoman(e.target.checked)}/>I confirm that I’m a woman aged 18 or older.</label>
                    </>}
                    <label>
                      Contest portrait
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={busy}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          preview("");
                          setFocus({...DEFAULT_FOCUS});
                          agree(false);
                          fail("");
                          if (!f) return;
                          wait(true);
                          try {
                            preview(await prepare(f));
                          } catch (err) {
                            fail(
                              err instanceof Error && err.name === "Error"
                                ? err.message
                                : "We couldn’t open that image. Try a JPG.",
                            );
                          } finally {
                            wait(false);
                          }
                        }}
                      />
                    </label>
                    {pic && (
                      <PortraitEditor src={pic} alt="Your chosen portrait" value={focus} onChange={setFocus} busy={busy}/>
                    )}
                    <label className="cr-check">
                      <input
                        type="checkbox"
                        required
                        checked={consent}
                        onChange={(e) => agree(e.target.checked)}
                      />
                      {round.practice
                        ? "I’m 18 or older. This is my photo and I agree to publish it with my name immediately on the public practice leaderboard and shared links."
                        : "I own this photo and agree to display my name and photo publicly on the leaderboard and shared links after approval."}{" "}
                      Copies already shared may remain online.
                    </label>
                    <Reviewer select={setReviewAgent}/>
                    {round.channelAnnouncementAvailable&&<label className="cr-check"><input type="checkbox" checked={channelConsent} onChange={e=>agreeChannel(e.target.checked)}/>Optional: after approval, let EmorvaBot announce my approved Crown portrait, public contestant name and link in the official Emorva Telegram channel. Copies shared there may remain online.</label>}
                    {round.fylAnnouncementAvailable&&<label className="cr-check"><input type="checkbox" checked={fylConsent} onChange={e=>agreeFyl(e.target.checked)}/>Optional: allow my approved Crown portrait, public name and contestant link to be announced in FYL Connect, Emorva’s partner Telegram group. Copies may remain online.</label>}
                    {error && <p role="alert">{error}</p>}
                    {round.checkoutProvider==="paystack" && round.liveRules && <>
                      <details><summary>Published entry and contest rules</summary>
                        <p style={{whiteSpace:"pre-wrap"}}>{round.liveRules.content}</p></details>
                      <label className="cr-check"><input type="checkbox" required checked={entryRulesAccepted}
                        onChange={e=>acceptEntryRules(e.target.checked)}/>I have read and accept the published contest rules.</label>
                    </>}
                    <button disabled={busy || !pic || !consent || (!!round.campaignSchedule&&!woman) || (round.checkoutProvider==="paystack"&&!entryRulesAccepted)}>
                      {round.practice
                        ? "Register and get my link"
                        : "Send for review"}
                    </button>
                  </form>
                ) : (
                  section==="#join-crown"?<div className="journey-box"><h3>Enter Crown for free</h3><p>One Emorva account for Crown and matchmaking. Women 18+ can enter now and verify before publication.</p><div className="journey-links"><a href={joinHref}>Create Emorva account</a><a href={attributedSignin}>Sign in</a></div></div>:null
                ))}
              {!contestant&&!round.replacementRequired&&section!=="#leaderboard"&&round.mine==="pending"&&round.campaignSchedule&&!verified&&<div className="cr-entry-steps"><p><b>Age verification:</b> {round.ownAgeStage==="pending"?"Photos received. Review pending.":"Still needed before publication."}</p><details open={round.ownAgeStage!=="pending"}><summary>{round.ownAgeStage==="pending"?"View age review status":"Complete private age check"}</summary><CrownAge role="contest" age={round.contestantReady?.age||0} onDone={reloadAge}/></details></div>}
              {!contestant&&(round.mine==="pending"||round.mine==="approved"||round.replacementRequired)&&round.campaignSchedule&&round.contestantReady?.eligibility==="required"&&<section className="cr-entry-steps"><h3>Confirm Crown eligibility</h3><p>Women aged 18 or older may enter. This confirmation does not change your matchmaking profile.</p><label className="cr-check"><input type="checkbox" checked={woman} onChange={e=>setWoman(e.target.checked)}/>I confirm that I’m a woman aged 18 or older.</label><button type="button" disabled={busy||!woman} onClick={()=>void refresh({action:"declare_eligibility",woman18:woman},"Crown eligibility confirmed.")}>Confirm eligibility</button></section>}
              {!replacementMode&&!contestant&&round.mine && (
                <section>
                  <h3>
                    {
                      {
                        pending: round.campaignSchedule&&!verified?"Portrait saved privately":"Awaiting approval from our review team",
                        approved: "Your entry is published",
                        withdrawn: round.replacementRequired?"Replacement portrait requested":"Your entry is no longer listed",
                      }[round.mine]
                    }
                  </h3>
                  {(round.mine==="pending"||round.mine==="approved")&&round.ownChannelAnnouncementConsent&&<div className="cr-community"><h4>Optional Telegram announcement</h4><p>After approval, EmorvaBot can share your approved Crown portrait, public contestant name and link in the official Emorva Telegram channel. Copies shared there may remain online. Changing this preference will not send or resend a post. This does not affect your entry or eligibility.</p>
                    <button type="button" disabled={busy} onClick={()=>void refresh({action:"channel_announcement_consent",version:round.ownChannelAnnouncementConsent?.version,optedIn:!round.ownChannelAnnouncementConsent?.optedIn},"Announcement preference saved.")}>{round.ownChannelAnnouncementConsent.optedIn?"Turn off Telegram announcement":"Allow Telegram portrait announcement"}</button>
                    <p>{round.ownChannelAnnouncementConsent.optedIn?"Your optional photo announcement is enabled.":"Your photo and name will not be automatically announced on Telegram."}</p></div>}
                  {(round.mine==="pending"||round.mine==="approved")&&round.ownFylAnnouncementConsent&&<div className="cr-community"><h4>FYL Connect portrait announcement</h4><p>Let EmorvaBot share your approved public portrait and name in FYL Connect. If a generic announcement already exists, it can be updated in place. This is optional and does not affect eligibility. Copies may remain online.</p><button type="button" disabled={busy} onClick={()=>void refresh({action:"fyl_announcement_consent",version:round.ownFylAnnouncementConsent?.version,optedIn:!round.ownFylAnnouncementConsent?.optedIn},"FYL announcement preference saved.")}>{round.ownFylAnnouncementConsent.optedIn?"Turn off FYL portrait announcement":"Allow FYL portrait announcement"}</button></div>}
                  {communityEligible&&communityHref&&<div className="cr-community"><p>Stay up to date with the contest.</p><a className="cr-cta cr-secondary" href={communityHref} target="_blank" rel="noopener noreferrer">Join Telegram community</a></div>}
                  {url && (
                    <>
                      <a className="cr-cta" href={url}>
                        View my contestant page
                      </a>
                      <label>
                        Your public link
                        <input
                          readOnly
                          value={url}
                          onFocus={(e) => e.currentTarget.select()}
                        />
                      </label>
                      {shareSupported && (
                        <button
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(url);
                              tell("Link copied.");
                            } catch {
                              tell("Select and copy your public link.");
                            }
                          }}
                        >
                          Copy link
                        </button>
                      )}
                      <button
                        disabled={busy}
                        onClick={async () => {
                          try {
                            if (typeof navigator.share === "function")
                              await navigator.share({
                                title: "Emorva Crown",
                                text: "See my Emorva Crown entry",
                                url,
                              });
                            else {
                              await navigator.clipboard.writeText(url);
                              tell("Link copied.");
                            }
                          } catch (e) {
                            if ((e as Error).name !== "AbortError") tell(url);
                          }
                        }}
                      >
                        {shareSupported ? "Share entry" : "Copy link"}
                      </button>
                      {round.entries
                        .filter((e) => e.slug === round.slug)
                        .map((e) => (
                          <div key={e.slug}>
                            {open&&<SavedPortraitEditor src={photo(e.photo_key)} alt={"Your approved portrait"} focus={e.focus} busy={busy} onSave={focus=>void refresh({action:"position",slug:e.slug,focus},"Portrait framing saved.")}/>}
                            <CrownShare name={e.display_name} url={url} src={photo(e.photo_key)} focus={e.focus} votes={e.votes} votingOpen={Boolean(round.liveCheckout&&open||round.practice&&open)}/>
                          </div>
                        ))}
                    </>
                  )}
                  {round.mine !== "withdrawn" && !round.replacementRequired &&
                    (confirm ? (
                      <>
                        <p>
                          {round.practice
                            ? "Delete your portrait, link and test votes? You can register again."
                            : "Remove your entry and portrait? You can’t re-enter this round."}
                        </p>
                        <button
                          disabled={busy}
                          onClick={() =>
                            refresh(
                              { action: "withdraw", slug: round.slug },
                              "Entry withdrawn.",
                            )
                          }
                        >
                          Remove entry
                        </button>
                        <button className="cr-text" onClick={() => ask(false)}>
                          Keep entry
                        </button>
                      </>
                    ) : (
                      <button className="cr-text" onClick={() => ask(true)}>
                        Withdraw entry
                      </button>
                    ))}
                </section>
              )}
              {round.liveRules&&!visibleVoteForm&&<details id="crown-rules"><summary>Contest rules</summary><p style={{whiteSpace:"pre-wrap"}}>{round.liveRules.content}</p></details>}
              {manage&&<details><summary>How it works</summary><p>Reach {format(qualifier)} votes to qualify. Only confirmed valid votes count.</p><p>Supporters receive no prize. Matchmaking requires mutual consent.</p></details>}
            </>
          )}
          <footer>
            <small>An Emorva initiative</small>
            <a href="/safety">Safety &amp; support</a>
            <a href="/privacy">Privacy</a>
          </footer>
        </article>
      </div>
    </main>
  );
}
