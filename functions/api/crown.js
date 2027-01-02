import {dispatchReplacementNotices} from "../_lib/crown-replacement-notices.js";
import {replacementGrant,queueGrant,replaceFlaggedPortrait,declinedPermitsInstalled,declinedPortraits,authorizeDeclinedPortrait,notifyExistingDeclinedPortrait} from "../_lib/crown-replacement.js";
import {assign,finishCrown} from "../_lib/review-tasks.js";
import {changePosition} from "../_lib/crown-portrait-position.js";
import {channelConsentVersion,ownCrownChannelConsent,setOwnCrownChannelConsent} from "../_lib/crown-channel-consent.js";
import {fylConsentVersion,fylConsentInstalled,ownFylCrownConsent,setOwnFylCrownConsent,queueFylCrownEdit} from "../_lib/crown-fyl-consent.js";
import {partnerConfigured} from "../_lib/community-partner.js";
import {crownChannelEnabled,postCrownAnnouncement} from "../_lib/crown-channel-announcement.js";
import {remember,storeAge} from "../_lib/signup-progress.js";
import {crownEligibilityInstalled,declareCrownWoman,crownAgeStage} from "../_lib/crown-eligibility.js";
import {hasConfirmedCommunityJoin} from "../_lib/telegram-community.js";
import {crownCommunityUrl,crownCommunityEligible} from "../../shared/crown-community.ts";
import {crownScheduleEnv,scheduleFlag,isScheduledCrown,createCrownSchedule,readCrownSchedule,selectCrownVotingStart,crownVotingWindow,crownContestantReady} from "../_lib/crown-onboarding-schedule.js";
import { startDirectCrownOrder } from "../_lib/crown-paystack.js";
import { rewardConsentInstalled,rewardReviewEnabled,publishedRewardPolicy,ownRewardConsent,setRewardConsent } from "../_lib/crown-agent-surplus.js";
import { agentSignupProvenanceEnabled } from "../_lib/agent-onboarding.js";
import { crownProductionHost } from "../_lib/crown-environment.js";
import { practice, trial, withdrawRetiredPractice } from "../_lib/crown-practice.js";
import { ApiError, bodyJson, responseError } from "../_lib/auth.js";
import { getWebsiteMember } from "../_lib/website-member.js";
import { sameOrigin } from "../_lib/telegram-web-session.js";
import { founderAccess } from "../_lib/founder-access.js";
import { initialize, sandbox } from "../_lib/crown-checkout.js";
import { leaderboard } from "../_lib/crown.js";
import { agentMeasurementInstalled, agentMeasurementEnabled, ownCrownAgentConsent,
  setCrownAgentConsent, crownAgentSummary, hasEligibleCrownAgent } from "../_lib/crown-agent-measurement.js";
import { liveCrownConfig, liveCrownPublic, crownStore, crownRules, crownCollecting,
  startCrownOrder, liveLeaderboard } from "../_lib/crown-build-wave.js";
import {
  slugOK,
  entryState,
  validatePortrait,submitEntry,
  moderate,
} from "../_lib/crown-entries.js";

// A browser-bound buyer key keeps guest receipts private across Paystack redirects.
async function guestBuyer(request,create=false){
 const name="__Host-emorva-voter";
 let token=(request.headers.get("cookie")||"").split(";").map(s=>s.trim()).find(s=>s.startsWith(name+"="))?.slice(name.length+1);
 if(!/^[a-f0-9]{64}$/.test(token||"")){
  if(!create)return null;
  token=(crypto.randomUUID()+crypto.randomUUID()).replaceAll("-","");
 }
 const id="guest:"+Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),n=>n.toString(16).padStart(2,"0")).join("");
 return {id,cookie:name+"="+token+"; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax"};
}
const headers = {
  "cache-control": "private, no-store",
  vary: "Cookie",
  "x-content-type-options": "nosniff",
};
const reply = (data) => Response.json(data, { headers });
async function handle({ request, env, waitUntil }) {
  if (practice(new URL(request.url))) return trial({ request, env });
  const post = request.method === "POST",
    url = new URL(request.url);
  if (post) sameOrigin(request);
  if(post && crownProductionHost(url.hostname) && url.searchParams.get("retiredPractice")==="1"){
    const b=await bodyJson(request,300);
    if(b.action!=="withdraw")throw new ApiError(404,"Competition unavailable.");
    return reply(await withdrawRetiredPractice(env,request,b.slug));
  }
  const config=liveCrownConfig(env,url.origin);
  const live=liveCrownPublic(env,config);
  const db=live ? await crownStore(config) : env.CROWN_PREVIEW_DB;
  if (!live && (crownProductionHost(url.hostname) || !db || env.CROWN_PREVIEW !== "enabled")) {
    if (post || url.searchParams.has("photo"))
      throw new ApiError(404, "Competition unavailable.");
    return reply({ phase: "unavailable", entries: [] });
  }
  const body = post ? await bodyJson(request, 269000) : {},
    now = Date.now();
  const admin = url.searchParams.get("manage") === "1";
  const founder =
    admin && !request.headers.has("authorization")
      ? await founderAccess(request, env)
      : null;
  if (admin && !founder?.memberId)
    throw new ApiError(403, "Sign in to the founder desk first.");
  if(admin&&live&&body.action==="schedule_future"){
    await createCrownSchedule({db,env,actor:founder.memberId,body,now});
    return reply({ok:true});
  }
  if (admin && body.action === "schedule") {
    if (live) throw new ApiError(403,"Live rounds require separately approved, published rules.");
    if (
      !slugOK(body.id) ||
      !Number.isSafeInteger(body.end) ||
      body.end <= now ||
      body.end - now > 366 * 86400000
    )
      throw new ApiError(400, "Choose a round name and future closing time.");
    const result = await db
      .prepare(
        `INSERT OR IGNORE INTO crown_rounds SELECT ?,?,?,1
     WHERE NOT EXISTS(SELECT 1 FROM crown_rounds WHERE enabled=1 AND closes_ms>?)`,
      )
      .bind(body.id, now, body.end, now)
      .run();
    if (!result.meta.changes)
      throw new ApiError(
        409,
        "Round name used or another round is still open.",
      );
    return reply({ ok: true });
  }
  const round = await db
    .prepare(
      "SELECT * FROM crown_rounds WHERE enabled=1 AND opens_ms<=? ORDER BY opens_ms DESC LIMIT 1",
    )
    .bind(now)
    .first();
  if (!round) {
    if (post || url.searchParams.has("photo"))
      throw new ApiError(404, "No active competition.");
    return reply({ phase: "upcoming", entries: [], admin,...(admin&&live&&scheduleFlag(env)?{futureScheduleId:crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID")}:{}) });
  }
  const rules=live ? await crownRules(db,round,env,now) : null;
  if (live && !rules) {
    if (post || url.searchParams.has("photo")) throw new ApiError(404,"Competition unavailable.");
    return reply({phase:"unavailable",entries:[],admin,...(admin&&now>=round.closes_ms&&scheduleFlag(env)?{futureScheduleId:crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID")}:{})});
  }
  const id = round.id,
    open = now < round.closes_ms;
  const future=live&&isScheduledCrown(env,round);
  const schedule=future?await readCrownSchedule(db,env,round):null;
  const voting=future?await crownVotingWindow(db,env,round,now):null;
  if(admin&&future&&body.action==="select_voting_start"){
    if(!crownCollecting(env,config))throw new ApiError(403,"Voting start awaits provider approval and operational clearance.");
    await selectCrownVotingStart({db,env,round,actor:founder.memberId,body,now});
    return reply({ok:true});
  }
  const directDigest=live&&config.mode==="paystack-direct"?rules.digest:null;
  if (url.searchParams.has("photo") && !post) {
    const key = url.searchParams.get("photo");
    const image = await db
      .prepare(
        `SELECT p.jpeg,e.member_id,e.slug,e.photo_key,e.approved_ms,e.withdrawn_ms FROM crown_entries e JOIN crown_photos p ON p.photo_key=e.photo_key
     WHERE e.round_id=? AND e.photo_key=? AND e.withdrawn_ms IS NULL AND (e.approved_ms IS NOT NULL OR ?=1)
     ${directDigest?"AND EXISTS(SELECT 1 FROM crown_direct_entry_consents c WHERE c.round_id=e.round_id AND c.slug=e.slug AND c.rules_digest=?)":""}`,
      )
      .bind(id, key, admin ? 1 : 0,...(directDigest?[directDigest]:[]))
      .first();
    if (!image||(admin&&future&&(await replacementGrant(env,db,id,image))?.required)) throw new ApiError(404, "Photo unavailable.");
    // Cloudflare D1 reads BLOB columns as numeric arrays, not Response
    // BodyInit. Normalize explicitly to binary bytes (including local test
    // bindings that return typed views). Never return an empty 200 image.
    const value=image.jpeg;
    const jpeg=value instanceof ArrayBuffer?new Uint8Array(value):
      ArrayBuffer.isView(value)?new Uint8Array(value.buffer,value.byteOffset,value.byteLength):
      Array.isArray(value)&&value.length<=196608&&value.every(n=>Number.isInteger(n)&&n>=0&&n<=255)?Uint8Array.from(value):null;
    if(!jpeg||jpeg.length<4||jpeg.length>196608||jpeg[0]!==255||jpeg[1]!==216||jpeg.at(-2)!==255||jpeg.at(-1)!==217)
      throw new ApiError(404,"Photo unavailable.");
    return new Response(jpeg, {
      headers: {
        ...headers,
        "content-type": "image/jpeg",
        "content-security-policy": "default-src 'none'",
      },
    });
  }
  if (post && body.round !== id)
    throw new ApiError(409, "The round changed. Refresh the page.");
  if (post && body.action === "checkout") {
    if (live && !admin && open) {
      if(future&&!voting.open)throw new ApiError(403,"Voting has not opened.");
      const member=await getWebsiteMember(request,env);
      if(config.mode==="paystack-direct"){
        const guest=member?null:await guestBuyer(request,true);
        if(member&&await env.DB.prepare("SELECT 1 FROM member_profiles WHERE member_id=? AND age_years<18").bind(member.id).first())throw new ApiError(403,"Voting is for adults only.");
        const checkout=await startDirectCrownOrder({env,origin:url.origin,round,member,guestId:guest?.id,body,now});
        const result=reply({url:checkout});
        if(guest)result.headers.set("set-cookie",guest.cookie);
        return result;
      }
      return reply({url:await startCrownOrder({env,origin:url.origin,round,member,body,now})});
    }
    if (!open || !slugOK(body.slug) || !sandbox(env, url.origin))
      throw new ApiError(403, "Voting is closed.");
    return reply({ url: await initialize(env, url.origin, body) });
  }
  const member = admin ? null : await getWebsiteMember(request, env);
  const contestantReady=future&&!admin&&open?await crownContestantReady(env,member):null;
  const ownAgeStage=future&&!admin&&open?await crownAgeStage(env,member,now):null;
  if(post&&body.action==="declare_eligibility"){
    if(!future||!open||admin||!member||!["pending","active"].includes(member.status))throw new ApiError(403,"Sign in to confirm Crown eligibility.");
    await declareCrownWoman(env,member.id,body.woman18);
    const partner=await fylConsentInstalled(db)?await partnerConfigured(env):null;
    const preference=partner?await ownFylCrownConsent(db,id,member.id,partner.chat_id,now):null;
    if(preference?.optedIn)await queueFylCrownEdit(env,id,preference.slug,partner.chat_id);
    return reply({ok:true});
  }
  const measurementInstalled=live && agentMeasurementInstalled(env);
  const measurementEnabled=measurementInstalled && agentMeasurementEnabled(env);
  if (post && live && body.action==="agent_reward_measurement") {
    if (admin || !member || (body.optedIn===true && member.status!=="active"))
      throw new ApiError(403,"Sign in to manage this preference.");
    await setRewardConsent({db,env,round,rules,memberId:member.id,optedIn:body.optedIn,rulesDigest:body.rulesDigest,now});
    return reply({ok:true});
  }
  if (post && live && body.action==="agent_measurement") {
    if (admin || !member || (body.optedIn===true && member.status!=="active"))
      throw new ApiError(403,"Sign in to manage this preference.");
    await setCrownAgentConsent({db,env,roundId:id,memberId:member.id,optedIn:body.optedIn,now});
    if(body.optedIn===false&&rewardConsentInstalled(env))
      await setRewardConsent({db,env,round,rules,memberId:member.id,optedIn:false,now});
    return reply({ok:true});
  }
  const fylPartner=future&&crownChannelEnabled(env)&&member&&open&&await fylConsentInstalled(db)?await partnerConfigured(env):null;
  if(post&&body.action==="fyl_announcement_consent"){
    if(admin||!member||!fylPartner||!["pending","active"].includes(member.status))throw new ApiError(403,"Only the contestant may update this optional FYL preference.");
    const result=await setOwnFylCrownConsent({db,round:id,memberId:member.id,chatId:fylPartner.chat_id,version:body.version,optedIn:body.optedIn,now});
    await queueFylCrownEdit(env,id,result.slug,fylPartner.chat_id);
    return reply({ok:true,fylConsent:{optedIn:result.optedIn,version:result.version}});
  }
  if(post&&body.action==="channel_announcement_consent"){
    if(admin||!member||!future||!open||!crownChannelEnabled(env)||!["pending","active"].includes(member.status))throw new ApiError(403,"Only the contestant may update this optional preference.");
    return reply({ok:true,channelConsent:await setOwnCrownChannelConsent({db,round:id,memberId:member.id,version:body.version,optedIn:body.optedIn,now})});
  }
  if(admin&&future&&open&&body.action==="request_declined_replacement"){const result=await authorizeDeclinedPortrait({db,round:id,actor:founder.memberId,body,now,rulesDigest:directDigest});dispatchReplacementNotices({env,waitUntil});return reply(result);}
  if(admin&&future&&open&&body.action==="notify_declined_replacement"){const result=await notifyExistingDeclinedPortrait({env,db,round:id,actor:founder.memberId,body,now});dispatchReplacementNotices({env,waitUntil});return reply(result);}
  if (post) {
    const announcement=async()=>{
      if(env.COMMUNITY_TIMER){
       await env.DB.prepare("INSERT OR IGNORE INTO community_crown(round,slug) VALUES(?,?)").bind(id,body.slug).run();
       return 'queued';
      }
      return postCrownAnnouncement({db,env,round:id,slug:body.slug,now:Date.now(),rulesDigest:directDigest,voteOpen:open&&voting?.open===true&&crownCollecting(env,config),
      eligible:async memberId=>{const applicant=await env.DB.prepare("SELECT id,status,adult_assurance_status FROM members WHERE id=?").bind(memberId).first();return Boolean(applicant&&(await crownContestantReady(env,applicant)).ready);}});
    };
    if(admin&&future&&body.action==='announce_approved'&&open&&crownChannelEnabled(env)){
      return reply({ok:true,announcement:await announcement().catch(()=>'unconfirmed')});
    }
    if (!admin && body.agent===true && ["approve","decline"].includes(body.action))
      throw new ApiError(403,"Agents submit recommendations; only the Founder can decide.");
    if (admin && ["approve", "decline"].includes(body.action)) {
      if (!open) throw new ApiError(409, "The round has ended.");
      const entry=future?await db.prepare("SELECT member_id,slug,photo_key,approved_ms,withdrawn_ms FROM crown_entries WHERE round_id=? AND slug=? AND withdrawn_ms IS NULL").bind(id,body.slug).first():null;
      const grant=future&&entry?await replacementGrant(env,db,id,entry):null;
      if(grant?.required&&body.action==="approve")throw new ApiError(409,"Wait for the requested replacement portrait.");
      if(grant&&!grant.required&&body.photoKey!==entry.photo_key)throw new ApiError(409,"Review the replacement portrait before deciding.");
      if(future&&body.action==="approve"){
        const applicant=entry&&await env.DB.prepare("SELECT id,status,adult_assurance_status FROM members WHERE id=?").bind(entry.member_id).first();
        const readiness=applicant?await crownContestantReady(env,applicant):null;
        if(readiness?.eligibility!=="declared")throw new ApiError(403,"Entrant must confirm women-only Crown eligibility without conflicting account details before publication.");
        if(!readiness.ready)throw new ApiError(403,"Complete the private adult review before publishing this portrait.");
      }
      const actor=founder.memberId;
      await moderate(db, id, body.slug, body.action, actor, now,entry?.photo_key??null);
      if(future)await finishCrown(env,id,body.slug,body.action,actor).catch(()=>{});
      if(future&&body.action==='approve'&&crownChannelEnabled(env)){
        const posting=announcement().catch(()=>{console.error(JSON.stringify({event:'crown_announcement_unconfirmed'}));});
        if(typeof waitUntil==='function')waitUntil(posting);else await posting;
      }
      if(entry)await env.DB.prepare("INSERT OR IGNORE INTO member_notices(member_id,kind,source) VALUES(?,?,?)").bind(entry.member_id,body.action==="approve"?"published":"declined",body.slug).run().catch(()=>{});
    } else if (member && open && ["active","pending"].includes(member.status) && body.action==="position") {
      if(!slugOK(body.slug))throw new ApiError(400,"Choose an entry.");
      await changePosition(db,{round:id,slug:body.slug,memberId:member.id,focus:body.focus});
    } else if (member && body.action === "withdraw") {
      await moderate(db, id, body.slug, "withdraw", member.id, now);
      if(future)await finishCrown(env,id,body.slug,"withdraw",member.id).catch(()=>{});
      const partnerForWithdrawal=fylPartner??await partnerConfigured(env);
      if(partnerForWithdrawal)await queueFylCrownEdit(env,id,body.slug,partnerForWithdrawal.chat_id);
    } else if (member && open && future && body.action==="replace_portrait"){
      if(!contestantReady?.ready)throw new ApiError(403,"Complete age verification and Crown eligibility first.");
      return reply(await replaceFlaggedPortrait({env,db,round:id,member,body,now,rulesDigest:directDigest}));
    } else if (member && open && body.action === "enter") {
      if(future){
        if(body.woman18!==true||contestantReady?.next==="supporter"||!["pending","active"].includes(member.status))throw new ApiError(403,"Entry is for women aged 18 or older.");
        if(!contestantReady?.verified||!contestantReady?.age)throw new ApiError(403,"Complete your private age verification before sending a Crown portrait.");
        validatePortrait(body);
        if(body.acceptEntryRules!==true||body.rulesDigest!==rules?.digest)throw new ApiError(409,"Read and accept the published rules first.");
        await storeAge(env,member.id,body.age);
        await declareCrownWoman(env,member.id,body.woman18);
        await remember(env,member.id,"/crown#join-crown");
      }else{
      const profile = await env.DB.prepare(
        "SELECT gender,age_years FROM member_profiles WHERE member_id=?",
      )
        .bind(member.id)
        .first();
      if (
        member.status !== "active" ||
        member.adult_assurance_status !== "passed" ||
        profile?.gender !== "female" ||
        !(profile.age_years >= 18)
      )
        throw new ApiError(
          403,
          "This round is for women aged 18 or over. Check your profile and age verification in Member space.",
        );
      }
      const slug=await submitEntry(db, id, member, body, now,live&&config.mode==="paystack-direct"?rules:null,future&&crownChannelEnabled(env),fylPartner?.chat_id??null);
      if(future)await assign(env,"crown",member.id,slug,id,body.reviewAgent).catch(()=>console.warn("Team review retained"));
    } else
      throw new ApiError(
        403,
        "This action is unavailable. Check your sign-in and the closing time.",
      );
    return reply({ ok: true });
  }
  const mine = member
    ? await db
        .prepare(
          "SELECT slug,member_id,photo_key,approved_ms,withdrawn_ms FROM crown_entries WHERE round_id=? AND member_id=?",
        )
        .bind(id, member.id)
        .first()
    : null;
  const ownReplacement=future&&open&&mine?await replacementGrant(env,db,id,mine):null;
  let queue = admin
    ? (
        await db
          .prepare(
            "SELECT member_id,slug,display_name,photo_key,approved_ms,withdrawn_ms FROM crown_entries WHERE round_id=? AND approved_ms IS NULL AND withdrawn_ms IS NULL ORDER BY consent_ms LIMIT 200",
          )
          .bind(id)
          .all()
      ).results
    : undefined;
  if(queue){
   const eligible=new Set(),checks=new Map(),ageReviewIds=new Map(),eligibilities=new Map(),recommendations=new Map();
   const declarations=future&&await crownEligibilityInstalled(env);
   if(future)for(let i=0;i<queue.length;i+=80){
    const ids=queue.slice(i,i+80).map(e=>e.member_id);
    const declaration=declarations?" OR EXISTS(SELECT 1 FROM crown_eligibility_declarations d WHERE d.member_id=m.id AND d.version='crown-woman-18-v1')":"";
    const rows=await env.DB.prepare(`SELECT m.id,
      CASE WHEN p.gender IN ('male','nonbinary') THEN 'conflict'
           WHEN p.gender='female'${declaration} THEN 'declared' ELSE 'required' END eligibility,
      CASE WHEN m.status='active' AND m.adult_assurance_status='passed' AND p.age_years BETWEEN 18 AND 99 THEN 1 ELSE 0 END adultReady
      FROM members m LEFT JOIN member_profiles p ON m.id=p.member_id WHERE m.id IN (${ids.map(()=>"?").join(",")})`).bind(...ids).all();
    rows.results.forEach(r=>{eligibilities.set(r.id,r.eligibility);if(r.eligibility==="declared"&&r.adultReady===1)eligible.add(r.id);});
    if(ids.some(id=>!eligible.has(id))){
     try{
      const states=await env.DB.prepare(`SELECT m.id,CASE WHEN m.status='active' AND m.adult_assurance_status='passed' THEN CASE WHEN p.age_years BETWEEN 18 AND 99 THEN 'passed' ELSE 'age_details' END WHEN m.status NOT IN ('pending','active') THEN 'eligibility'
      ELSE coalesce((SELECT CASE WHEN state='pending' AND submitted<=? THEN 'expired' ELSE state END FROM manual_age_reviews WHERE member_id=m.id ORDER BY submitted DESC LIMIT 1),'missing') END stage,
      (SELECT id FROM manual_age_reviews WHERE member_id=m.id AND state='pending' AND submitted>? ORDER BY submitted DESC LIMIT 1) review_id
      FROM members m LEFT JOIN member_profiles p ON m.id=p.member_id WHERE m.id IN (${ids.map(()=>"?").join(",")})`).bind(now-604800000,now-604800000,...ids).all();
      states.results.forEach(r=>{checks.set(r.id,r.stage);if(r.stage==="pending"&&/^[a-f0-9-]{36}$/i.test(r.review_id||""))ageReviewIds.set(r.id,r.review_id);});
     }catch{console.warn("Age queue status unavailable");}
    }
   }
   if(future&&queue.length){
    try{
     const slugs=queue.map(e=>e.slug);
     for(let i=0;i<slugs.length;i+=80){
      const batch=slugs.slice(i,i+80);
      const rows=await env.DB.prepare(`SELECT t.ref,t.id,r.decision,p.display_name,t.flagged,t.flag_by FROM review_tasks t
       LEFT JOIN review_recommendations r ON r.task_id=t.id LEFT JOIN staged_agent_applications p ON p.member_id=t.agent
       WHERE t.kind='crown' AND t.round=? AND t.outcome IS NULL AND t.ref IN (${batch.map(()=>"?").join(",")})`).bind(id,...batch).all();
      rows.results.forEach(r=>recommendations.set(r.ref,{decision:r.decision,agent:r.display_name,flagged:!!r.flagged,flag:r.flag_by?{id:r.id,flagged:r.flagged,flag_by:r.flag_by}:null}));
     }
    }catch{console.warn("Crown recommendation status unavailable");}
   }
   const permits=new Map();
   if(future&&queue.length&&await declinedPermitsInstalled(db))for(let i=0;i<queue.length;i+=80){
    const slugs=queue.slice(i,i+80).map(e=>e.slug);
    const rows=await db.prepare("SELECT slug,replacement_photo_key,consumed_ms FROM crown_declined_portrait_permits WHERE round_id=? AND slug IN ("+slugs.map(()=>"?").join(",")+")").bind(id,...slugs).all();
    rows.results.forEach(r=>permits.set(r.slug,r));
   }
   queue=(await Promise.all(queue.map(async entry=>{
    const {member_id,approved_ms,withdrawn_ms,...e}=entry;
    const rec=recommendations.get(e.slug),grant=future?await queueGrant(entry,rec?.flag,permits.get(e.slug)):null;
    return {...e,photo_key:grant?.required?"":e.photo_key,replacementRequired:grant?.required??false,replacementSubmitted:!!grant&&!grant.required,ageStage:checks.get(member_id),ageReviewId:ageReviewIds.get(member_id),eligibility:eligibilities.get(member_id),ageReady:!future||eligible.has(member_id),recommendation:grant?{flagged:true}:rec?{decision:rec.decision,agent:rec.agent,flagged:rec.flagged}:undefined};
   }))).sort((a,b)=>Number(b.ageReady)-Number(a.ageReady)).slice(0,30);
  }
  const reference = url.searchParams.get("reference");
  let receipt;
  const guestReceipt=live&&reference&&config.mode==="paystack-direct"?await guestBuyer(request):null;
  if (live && (member||guestReceipt)) {
    const order=await db.prepare(`SELECT votes,amount_minor,state,slug,round_id FROM crown_live_orders
    WHERE round_id=? AND (buyer=? OR buyer=?) AND (? IS NULL OR reference=?) ORDER BY created_ms DESC LIMIT 1`).bind(id,member?.id??null,guestReceipt?.id??null,reference,reference).first();
    if (order) receipt={votes:order.votes,amount:order.amount_minor/100,
      ...(order.state==="success"?{confirmed:true,slug:order.slug,round:order.round_id}:{}),
      status:{success:"Votes confirmed",refunded:"Refund recorded",review:"Payment under review",
        failed:"Payment failed",cancelled:"Payment cancelled"}[order.state]||"Awaiting confirmation"};
  }
  if (
    reference &&
    sandbox(env, url.origin) &&
    /^crown-[a-f0-9-]{36}$/.test(reference)
  ) {
    const order = await db
      .prepare(
        "SELECT votes,amount_ngn,paid_ms,reversed_ms FROM crown_orders WHERE reference=?",
      )
      .bind(reference)
      .first();
    if (order)
      receipt = {
        votes: order.votes,
        amount: order.amount_ngn,
        status: order.reversed_ms
          ? "Reversed"
          : order.paid_ms
            ? "Confirmed"
            : "Awaiting confirmation",
      };
  }
  const agentMeasurement=measurementEnabled && admin
    ? await crownAgentSummary(db,env.DB,id,{provenance:agentSignupProvenanceEnabled(env)}) : undefined;
  const ownAgentMeasurement=measurementInstalled && member && mine && mine.withdrawn_ms==null
    ? { available:measurementEnabled && await hasEligibleCrownAgent(env.DB,member.id),
       optedIn:await ownCrownAgentConsent(db,id,member.id) } : undefined;
  const ownAgentReward=live && rewardConsentInstalled(env) && member && mine && mine.withdrawn_ms==null
    ? {available:open&&!!ownAgentMeasurement?.optedIn&&rewardReviewEnabled(env)&&publishedRewardPolicy(rules),
       optedIn:await ownRewardConsent(db,id,member.id)} : undefined;
  const community=crownCommunityUrl(crownScheduleEnv(env,"CROWN_COMMUNITY_TELEGRAM_URL"));
  const communityEligible=live&&future&&!admin&&crownCommunityEligible({round:id,phase:open?"open":"closed",signedIn:!!member,mine:entryState(mine),community});
  const communityJoined=communityEligible && await hasConfirmedCommunityJoin(env,member.id,community);
  return reply({
    ...(communityEligible&&!communityJoined?{community}:{}),
    receipt,
    agentMeasurement,
    ownAgentMeasurement,
    ownAgentReward,
    rewardReviewAvailable:live && admin && !open && rewardReviewEnabled(env) ? true : undefined,
    liveRules: config?.mode==="paystack-direct"&&rules?{...rules,voterTermsVersion:"guest-18-v1",publishedContent:rules.content,content:rules.content
      .replace("Supporters need a verified adult account to vote but do not need a matchmaking profile.","Supporters confirm they are 18 or older at checkout. No account, ID upload or matchmaking profile is required to vote.")
      .replace("Supporters must be verified adults","Supporters must confirm they are 18 or older")}:rules,
    channelAnnouncementAvailable: future&&crownChannelEnabled(env),
    channelAnnouncementConsentVersion: future&&crownChannelEnabled(env)?channelConsentVersion:undefined,
    ownChannelAnnouncementConsent: future&&open&&crownChannelEnabled(env)&&member&&["pending","approved"].includes(entryState(mine))?await ownCrownChannelConsent(db,id,member.id,now):undefined,
    fylAnnouncementAvailable: Boolean(fylPartner),
    fylAnnouncementConsentVersion: fylPartner?fylConsentVersion:undefined,
    ownFylAnnouncementConsent: fylPartner&&["pending","approved"].includes(entryState(mine))?await ownFylCrownConsent(db,id,member.id,fylPartner.chat_id,now):undefined,
    liveCheckout: live && open && (!future||voting.open) && crownCollecting(env,config),
    ...(future?{campaignSchedule:{onboardingOpens:schedule.onboarding_opens_ms,votingOpens:schedule.voting_opens_ms,registrationOpen:open},contestantReady,ownAgeStage,...(admin?{canSelectVotingStart:crownCollecting(env,config)&&crownScheduleEnv(env,"CROWN_SCHEDULED_PAID_PROVIDER_APPROVAL")==="approved"}:{})}:{}),
    ...(admin&&live&&!open&&scheduleFlag(env)&&!future?{futureScheduleId:crownScheduleEnv(env,"CROWN_SCHEDULED_ROUND_ID")}:{}),
    ...(live&&config.mode==="paystack-direct"?{checkoutProvider:"paystack"}:{}),
    sandbox: sandbox(env, url.origin),
    phase: open ? "open" : "closed",
    round: id,
    end: round.closes_ms,
    admin,
    queue,
    signedIn: !!member,
    mine: entryState(mine),
    ...(ownReplacement?.required?{replacementRequired:true}:{}),
    ...(future&&admin&&open?{declinedPortraits:await declinedPortraits(db,id)}:{}),
    slug: mine?.slug,
    entries: live ? await liveLeaderboard(db,id,directDigest) : await leaderboard(db,id),
  });
}
export async function onRequestGet(context) {
  try {
    return await handle(context);
  } catch (e) {
    return responseError(e);
  }
}
export const onRequestPost = onRequestGet;
export async function drainCrown(env,now,slotKey=null,expected=null){
 const q=(sql,...args)=>env.DB.prepare(sql).bind(...args);
 const item=expected?await q("SELECT * FROM community_crown WHERE state='queued' AND round=? AND slug=?",expected.round,expected.slug).first():await q("SELECT * FROM community_crown WHERE state='queued' ORDER BY created LIMIT 1").first();
 if(!item)return "empty";
 const config=liveCrownConfig(env,"https://emorva.afrinethub.com.ng");
 if(!liveCrownPublic(env,config))return "disabled";
 const db=await crownStore(config);
 const round=await db.prepare("SELECT * FROM crown_rounds WHERE enabled=1 AND opens_ms<=? AND closes_ms>? AND id=?").bind(now,now,item.round).first();
 let outcome="expired";
 if(round){
  const rules=await crownRules(db,round,env,now);
  if(config.mode==="paystack-direct"&&!rules?.digest)return "unavailable";
  const voting=await crownVotingWindow(db,env,round,now);
  outcome=await postCrownAnnouncement({db,env,round:item.round,slug:item.slug,now,rulesDigest:config.mode==="paystack-direct"?rules.digest:null,voteOpen:voting?.open===true&&crownCollecting(env,config),
   eligible:async memberId=>{const applicant=await q("SELECT id,status,adult_assurance_status FROM members WHERE id=?",memberId).first();return Boolean(applicant&&(await crownContestantReady(env,applicant)).ready);}});
 }
 if(!["disabled","unavailable"].includes(outcome)){
  const change=q("UPDATE community_crown SET state=? WHERE round=? AND slug=?",outcome,item.round,item.slug);
  if(outcome==="posted"&&slotKey)await env.DB.batch([change,q("INSERT OR IGNORE INTO community_crown_slots(slot,round,slug) VALUES(?,?,?)",slotKey,item.round,item.slug)]);else await change.run();
 }
 return outcome;
}
