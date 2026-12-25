import CrownAgentSurplusReview from "./CrownAgentSurplusReview";
import { amounts, qualifier } from "../shared/crown-rules";
import CrownShare from "./CrownShare";
import { useEffect, useState } from "react";
import "./crown.css";

type Entry = {
  slug: string;
  display_name: string;
  photo_key: string;
  votes: number;
  position: number;
  qualified: boolean;
  needed: number;
};
type Round = {
  practice?: boolean;
  memberEntry?: boolean;
  receipt?: { votes: number; amount: number; status: string; confirmed?:boolean; slug?:string; round?:string };
  campaignSchedule?:{onboardingOpens:number;votingOpens:number|null;registrationOpen:boolean};
  contestantReady?:{ready:boolean;next?:"signup"|"age"|"profile"|"telegram"|"media"};
  futureScheduleId?:string;
  canSelectVotingStart?:boolean;
  sandbox?: boolean;
  liveCheckout?: boolean;
  checkoutProvider?: "paystack";
  liveRules?: {content: string;digest: string};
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
  const [name, rename] = useState(""),
    [pic, preview] = useState(""),
    [consent, agree] = useState(false),
    [entryRulesAccepted, acceptEntryRules] = useState(false),
    [search, find] = useState("");
  const [qty, amount] = useState(query.get("votes") || "100"),
    [confirm, ask] = useState(false),
    [now, tick] = useState(Date.now());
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
    void refresh();
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!round?.round || round.phase !== "open" || busy) return;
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
    }, 30000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [round?.round, round?.phase, busy]);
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
        ...(live ? {purchaseId,acceptRules:acceptedRules,rulesDigest:round?.liveRules?.digest} : {}),
        round: round?.round,
        slug: selected,
        email,
        votes: Number(qty),
      })) as unknown as { url: string };
      const target = new URL(result.url);
      if (target.origin !== (live ? (round?.checkoutProvider==="paystack" ? "https://checkout.paystack.com" : "https://buildwave.slttradehub.trade") : "https://checkout.korapay.com"))
        throw Error("Checkout unavailable.");
      if (live) sessionStorage.removeItem(attemptKey);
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
  const remaining = Math.max(0, Math.floor(((round?.end || 0) - now) / 1000));
  useEffect(() => {
    if (contestant && location.hash === "#votes")
      document.getElementById("votes")?.scrollIntoView();
  }, [contestant?.slug]);
  const url =
    round?.mine === "approved"
      ? location.origin + "/vote/" + round.round + "/" + round.slug
      : "";
  const shown = round?.entries.filter((e) =>
    e.display_name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const valid = /^(?:[1-9]\d{0,2}|1000)$/.test(qty) && (!round?.liveRules || Number(qty)>=2);
  const prizePartner = Boolean(round?.campaignSchedule && round.liveRules?.content.split(/\r?\n/).includes("Prize partner: Global Web Stores."));
  return (
    <main className="crown">
      <header>
        <a href="/" className="cr-logo">
          <img src="/assets/emorva-mark.png" width="31" height="31" alt="" />
          emorva.
        </a>
        <a href={manage ? "/founder" : "/app"}>
          {manage ? "Founder desk" : "Member space"}
        </a>
      </header>
      <div className="cr-layout">
        <aside>
          <img src="/assets/portrait.jpg" alt="" className="cr-cover" />
          <div>
            <span>Face of Emorva</span>
            <h1>
              Emorva <i>Crown</i>
            </h1>
            {prizePartner && <small className="cr-prize-partner">Prize partner: Global Web Stores</small>}
            <p>
              {!round ? "Community competition · 18+" : round.practice
                ? "Free practice round · No cash prize"
                : round.liveRules || round.sandbox
                  ? "₦100,000 grand prize"
                  : "Paid voting is not open."}
            </p>
          </div>
        </aside>
        <article>
          <div className="cr-top">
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
          </div>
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
            <a href="/founder">Open founder sign-in</a>
          )}
          {round && (
            <>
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
                    {round.liveCheckout&&round.receipt.slug&&round.receipt.round===round.round&&<a className="cr-cta" href={"/vote/"+round.receipt.round+"/"+round.receipt.slug}>Vote again for this contestant</a>}
                    {round.liveCheckout&&<a className="cr-cta" href="/crown#leaderboard">Choose another contestant</a>}
                    <a href="/app?view=discover">Explore Emorva connections (optional)</a>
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
              <h2>
                {open
                  ? "Entries are open"
                  : round.end
                    ? "This round has ended"
                    : "No active round"}
              </h2>
              {round.practice ? (
                <p>
                  Try Crown for free. Reach 1,500 votes to qualify. Test votes won’t carry over to the
                  ₦100,000 competition.{" "}
                  {round.end
                    ? "Your entry expires on " +
                      new Date(round.end).toLocaleDateString("en-GB", {
                        timeZone: "Africa/Lagos",
                      }) +
                      "."
                    : "Entries stay up for 30 days unless you remove them."}
                </p>
              ) : round.end ? (
                <p>
                  {open ? "Closes" : "Closed"}{" "}
                  {new Date(round.end).toLocaleString("en-GB", {
                    timeZone: "Africa/Lagos",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  WAT
                  {open && (
                    <strong className="cr-time">
                      {Math.floor(remaining / 86400)}d{" "}
                      {Math.floor(remaining / 3600) % 24}h{" "}
                      {Math.floor(remaining / 60) % 60}m {remaining % 60}s
                    </strong>
                  )}
                </p>
              ) : (
                <p>
                  We’ll post the opening date and final rules here. Entry is
                  free for women aged 18 and over.
                </p>
              )}
              {open && round.checkoutProvider==="paystack" && !round.liveCheckout && <p role="status">Free contestant entries are open. Paid voting is not yet available.</p>}
              {round.campaignSchedule&&<section><h3>Contestant registration</h3><p>{open?"Registration remains open, including during voting. Entry is free.":"Registration is closed."}</p><p>{round.campaignSchedule.votingOpens===null?"Voting start will be announced separately.": "Voting start: "+new Date(round.campaignSchedule.votingOpens).toLocaleString("en-GB",{timeZone:"Africa/Lagos",dateStyle:"medium",timeStyle:"short"})+" WAT."}</p></section>}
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
                <section>
                  <h3>{round.practice ? "Manage published entries" : "Review entries"}</h3>
                  {!round.queue?.length && <p>You’re caught up.</p>}
                  {round.queue?.map((e) => (
                    <div key={e.slug} className="cr-review">
                      <img src={photo(e.photo_key)} alt={e.display_name} />
                      <strong>{e.display_name}</strong>
                      {!round.practice && <button
                        disabled={busy}
                        onClick={() =>
                          refresh(
                            { action: "approve", slug: e.slug },
                            "Entry published.",
                          )
                        }
                      >
                        Approve and publish
                      </button>}
                      <button
                        className="cr-text"
                        disabled={busy}
                        onClick={() =>
                          (!round.practice || window.confirm("Remove this practice entry, picture and votes?")) && refresh(
                            { action: "decline", slug: e.slug },
                            "Entry removed.",
                          )
                        }
                      >
                        {round.practice ? "Remove entry" : "Decline"}
                      </button>
                    </div>
                  ))}
                </section>
              )}
              {!manage &&
                open &&
                !round.mine &&
                (round.signedIn && (!round.campaignSchedule||round.contestantReady?.ready) ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void refresh(
                        { action: "enter", name, photo: pic, consent, ...(round.checkoutProvider==="paystack"?{acceptEntryRules:entryRulesAccepted,rulesDigest:round.liveRules?.digest}:{}) },
                        round.practice
                          ? "Your link is ready."
                          : "Entry sent for review.",
                      );
                    }}
                  >
                    <h3>
                      {round.practice
                        ? "Register for practice"
                        : "Enter the competition"}
                    </h3>
                    <p>
                      {round.practice
                        ? round.memberEntry ? "For women aged 18+. Your public entry is separate from your private profile. Sign in to this account to manage it." : "Use this browser to manage or remove your entry. Registration is separate from your matchmaking account."
                        : "For women aged 18+ with a verified adult account. Your matchmaking profile stays separate."}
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
                    <label>
                      Contest portrait
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={busy}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          preview("");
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
                      <img
                        className="cr-preview"
                        src={pic}
                        alt="Your chosen portrait"
                      />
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
                    {error && <p role="alert">{error}</p>}
                    {round.checkoutProvider==="paystack" && round.liveRules && <>
                      <details><summary>Published entry and contest rules</summary>
                        <p style={{whiteSpace:"pre-wrap"}}>{round.liveRules.content}</p></details>
                      <label className="cr-check"><input type="checkbox" required checked={entryRulesAccepted}
                        onChange={e=>acceptEntryRules(e.target.checked)}/>I have read and accept the published contest rules.</label>
                    </>}
                    <button disabled={busy || !pic || !consent || (round.checkoutProvider==="paystack"&&!entryRulesAccepted)}>
                      {round.practice
                        ? "Register and get my link"
                        : "Send for review"}
                    </button>
                  </form>
                ) : (
                  round.signedIn ? <div><h3>Finish your Emorva account before joining Crown</h3><p>Complete your member profile, adult verification, Telegram linking and private photo setup. Entering Crown is still free.</p><a className="cr-cta" href="/app?view=profile">Complete member onboarding</a></div> : <div><a className="cr-cta" href="/sign-in/email?mode=signup&return=/crown">Create your account to Join Crown</a><a href="/sign-in/email?return=/crown">Already a member? Sign in</a></div>
                ))}
              {round.mine && (
                <section>
                  <h3>
                    {
                      {
                        pending: "Awaiting review",
                        approved: "Your entry is published",
                        withdrawn: "Your entry is no longer listed",
                      }[round.mine]
                    }
                  </h3>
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
                          <CrownShare
                            key={e.slug}
                            name={e.display_name}
                            url={url}
                            src={photo(e.photo_key)}
                          />
                        ))}
                    </>
                  )}
                  {round.mine !== "withdrawn" &&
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
              <section id="leaderboard">
                <h3>Leaderboard</h3>
                <p>{format(round.entries.filter(e=>e.qualified).length)} qualified · {format(qualifier)} votes to qualify</p>
                {round.practice && round.entries.length > 0 && (
                  <p>Choose a name to cast free test votes.</p>
                )}
                {round.entries.length > 0 && (
                  <input
                    aria-label="Find a contestant"
                    placeholder="Find a contestant"
                    type="search"
                    value={search}
                    onChange={(e) => find(e.target.value)}
                  />
                )}
                {!shown?.length && (
                  <p>
                    {round.entries.length
                      ? "No matching entries."
                      : "No entries yet."}{" "}
                    {round.entries.length > 0 && (
                      <button className="cr-text" onClick={() => find("")}>
                        Clear search
                      </button>
                    )}
                  </p>
                )}
                {shown?.map((e) => (
                  <a
                    key={e.slug}
                    className="cr-rank"
                    href={"/vote/" + round.round + "/" + e.slug}
                  >
                    <b>{e.position}</b>
                    <img alt="" loading="lazy" src={photo(e.photo_key)} />
                    <strong>{e.display_name}<small className={e.qualified?"cr-qualified":""}>{e.qualified?"Qualified":format(e.needed)+" to go"}</small></strong>
                    <span>{format(e.votes)} {e.votes===1?"vote":"votes"}</span>
                  </a>
                ))}
              </section>
              {!manage&&round.campaignSchedule&&!round.liveCheckout&&contestant&&<section id="votes"><h3>Meet {contestant.display_name}</h3><img className="cr-preview" src={photo(contestant.photo_key)} alt={contestant.display_name}/><p>{round.campaignSchedule.votingOpens===null?"Voting start will be announced separately.":"Voting is not currently open."}</p>{round.liveRules&&<details id="crown-rules"><summary>Published contest rules</summary><p style={{whiteSpace:"pre-wrap"}}>{round.liveRules.content}</p></details>}</section>}
              {!manage && !round.practice && (!round.campaignSchedule||round.liveCheckout) && (
                <section id="votes">
                  <h3>
                    {contestant
                      ? "Support " + contestant.display_name
                      : "Vote calculator"}
                  </h3>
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
                  {round.liveRules && <details id="crown-rules">
                    <summary>Published contest rules</summary>
                    <p style={{whiteSpace:"pre-wrap"}}>{round.liveRules.content}</p>
                  </details>}
                  {contestant && round.liveCheckout && !round.signedIn &&
                    <a className="cr-cta" href={"/sign-in/email?return=" + encodeURIComponent(location.pathname+location.search+location.hash)}>Sign in to support this entry</a>}
                  {contestant && (round.sandbox || (round.liveCheckout && round.signedIn)) && open && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void checkout();
                      }}
                    >
                      <label>
                        {round.liveCheckout ? "Receipt email" : "Test receipt email"}
                        <input
                          type="email"
                          required
                          maxLength={254}
                          value={email}
                          onChange={(e) => mail(e.target.value)}
                        />
                      </label>
                      {round.liveCheckout && <label>
                        <input type="checkbox" required checked={acceptedRules}
                          onChange={event=>acceptRules(event.target.checked)} />
                        I have read and accept the published contest rules.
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
              <details>
                <summary>How it works</summary>
                <p>
                  Reach {format(qualifier)} votes to qualify. Supporters can vote again, up to 1,000 votes each time. Only qualified entries compete for first place. Ties share a rank. Practice votes have no cash value and won’t count in a paid round.
                </p>
                <p>
                  Voting gives no access to a contestant’s contact details.
                  Supporters receive no prize. Matchmaking is separate and
                  always requires mutual consent.
                </p>
              </details>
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
