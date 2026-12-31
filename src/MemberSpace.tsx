import AgentShortcuts from "./AgentShortcuts";
import DashboardMenu from "./DashboardMenu";
import DirectoryPhoto from "./DirectoryPhoto";
import {Updates,progress} from "./Journeys";
import {ageJourneyReturnPath,isCrownAgeJourney} from "../shared/age-verification-journey";
import SignupProvenancePrivacy from "./SignupProvenancePrivacy";
import {AgentRosterConsent} from "./AgentRoster";
import {IntroSharingConsent,type IntroPermission} from "./IntroSharingConsent";
import {DiscoveryPhoto} from "./DiscoveryPhoto";
import {WebsiteIntroductionContacts} from "./WebsiteIntroductionContacts";
import {IntroExchange} from "./IntroExchange";
import {FounderFreeConnection} from "./FounderFreeConnection";
import {BuildWaveIntroCheckout} from "./BuildWaveIntroCheckout";
import TelegramAlbum from "./TelegramAlbum";
import MemberInvites from "./MemberInvites";
import {CompletionDialog,PendingMoment} from "./CompletionDialog";
import {SetupProgress,TaskHeading,TaskProgress} from "./TaskJourney";
import {emailSigninHref,safeAppDestination} from "../shared/app-navigation";
import {BootState,Ambient,AppHelp,ReconnectNotice} from "./AppChrome";
import AccessDock from "./AccessDock";
import {LocationFields} from "./LocationFields";
import {canonicalState} from "../shared/nigeria-locations";
import {agentOnboardingToken} from "./ReferralLink";
import {MemberSupport} from "./MemberSupport";
import {BlockMember,BlockingSettings,type BlockEntry} from "./MemberBlocking";
import BrowserAlerts from "./BrowserAlerts";
import NotificationPreference from "./NotificationPreference";
import ReportProfile from "./ReportProfile";
import {ExperienceError,FailureNotice,NetworkNotice,Notice,StateGlyph,readAccountJson,useOnline} from "./ExperienceState";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {GROUPS,INTENTS,type GroupId} from "../shared/catalog";
import "./members.css";
import {emailAction} from "./EmailSignin";
import InstallEmorva, {isTelegramMiniApp} from "./InstallEmorva";
import {OpenWebsite,telegramOnboardingLink,telegramSigninLink,telegramWeb} from "./TelegramWebSignin";
import {TelegramAccountLinkSettings} from "./TelegramAccountLink";
import {IntroductionMedia,PrivateProfileMedia} from "./IntroductionMedia";
import {PrivateContactSettings,WebsiteContactConsent} from "./WebsiteContactConsent";
import WebsiteCheckout from "./WebsiteCheckout";
import {checkoutConnectionTarget} from "./CheckoutWalletLink";
import AgeAssurance,{isAgeCheckReturn} from "./AgeAssurance";
type Member={id:string;discoveryWaiting?:boolean;matchmakingReviewPending?:boolean;agentNetwork?:boolean;agentNetworkAssignment?:"active"|"unassigned"|"unavailable";directConnections?:boolean;founderFreeConnections?:boolean;founderCredits?:{founder:boolean;unlimited:boolean};status:string;ageAssurance:string;identityVerification:string;telegramAlbumEnabled?:boolean;introExchangeAvailable?:boolean;telegramOnboarding?:{linked:boolean};profile:{public_name?:string;age_years?:number;gender?:string;city?:string;state_region?:string;local_government?:string;area?:string;bio?:string;visibility?:string}|null;intents:string[];wallets:{kind:string;balance:number;reserved:number}[]};
type Result={id:string;name:string;age:number;city:string;bio:string;identityStatus:string;photoUrl?:string};
type Intro={id:string;intent_id:string;state:string;direction:string;created_at:string;expires_at:string;websiteCheckout?:boolean;introExchange?:boolean;buildWaveCheckout?:boolean;buildWaveReserved?:boolean;directCheckout?:boolean;founderFreeConnection?:boolean;checkoutMode?:"two_payer"|"requester_only"};
declare global {interface Window {Telegram?:{WebApp?:{initData?:string;ready?:()=>void;expand?:()=>void;openLink?:(url:string)=>void}}}}
type Availability={available:boolean;endsAt:number|null};
type SearchPool="explore"|"own_agent"|"cross_agent";
type MemberTab="home"|"profile"|"discover"|"requests";
const memberTabs:ReadonlyArray<{id:MemberTab;label:string}>=[
 {id:"home",label:"Home"},{id:"discover",label:"Discover"},{id:"requests",label:"Requests"}
];
function currentTab():MemberTab{
 if(!isTelegramMiniApp()&&isAgeCheckReturn())return "profile";
 const query=new URLSearchParams(location.search),view=query.get("view");
 if(view==="home"||view==="profile"||view==="discover"||view==="requests")return view;
 return INTENTS.some(intent=>intent.id===query.get("intent"))?"discover":location.hash==="#age-verification"||location.hash==="#private-details"||location.hash==="#profile-media"?"profile":"home";
}
type ProfileSection="details"|"availability"|"media"|"account"|"age"|"notifications"|"privacy"|"support"|"telegram"|"install";
const profileSections:ReadonlyArray<{id:ProfileSection;label:string}>=[
 {id:"details",label:"Details"},{id:"availability",label:"Availability"},{id:"media",label:"Photos & videos"},{id:"account",label:"Account"}
];
function currentProfileSection():ProfileSection{
 if(isAgeCheckReturn()||location.hash==="#age-verification")return "age";
 if(location.hash==="#private-details")return "privacy";
 if(location.hash==="#profile-media")return "media";
 const section=new URLSearchParams(location.search).get("section");
 return section==="availability"||section==="media"||section==="account"||section==="age"||section==="notifications"||section==="privacy"||section==="support"||section==="telegram"||section==="install"?section:"details";
}
const requestState:Record<string,string>={requested:"Waiting for a response",both_accepted:"Mutual interest",pending_payment:"Mutual interest",declined:"Declined",cancelled:"Withdrawn",withdrawn:"Withdrawn",expired:"Expired",paid:"Paid",completed:"Complete"};
const timedRequestStates=["requested","both_accepted","pending_payment"];
function requestExpiresAt(value:string){
 return Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)?value.replace(" ","T")+"Z":value);
}
function tabIcon(tab:MemberTab|"availability"|"media"|"account"){
 const paths={
  availability:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2",
  media:"M3 4h18v16H3ZM3 16l5-5 5 5 3-3 5 5M16 8a1 1 0 1 0 0 2 1 1 0 1 0 0-2Z",
  account:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9 9a3 3 0 1 1 5 2.25c-1 .75-2 1-2 2.75M12 17h.01",
  home:"M3 11l9-8 9 8v9H15v-6H9v6H3z",discover:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm3.2 5.8-1.8 4.6-4.6 1.8 1.8-4.6 4.6-1.8Z",requests:"M4 5h16v11h-6l-3 3v-3H4V5Zm4 4h8m-8 3h5",profile:"M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8v-2a7 7 0 0 1 14 0v2"};
 return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[tab]}/></svg>;
}
function parseAvailability(value:unknown):Availability|null{
 if(!value||typeof value!=="object"||!("available" in value)||!("endsAt" in value)||typeof value.available!=="boolean")return null;
 const endsAt=value.endsAt;
 return endsAt===null||(typeof endsAt==="number"&&Number.isSafeInteger(endsAt))?{available:value.available,endsAt}:null;
}
function authHeaders(init:string):Record<string,string>{
 const code=init?agentOnboardingToken(location.search):"";
 return {...(init?{"authorization":"tma "+init}:{}),...(code?{"X-Emorva-Onboarding":code}:{}),"content-type":"application/json"};
}
export default function MemberSpace(){
 const init=window.Telegram?.WebApp?.initData||"";
 const standalone=!isTelegramMiniApp();
 const [returnedFromAgeCheck]=useState(()=>standalone&&isAgeCheckReturn());
 useEffect(()=>{
  if(returnedFromAgeCheck&&isAgeCheckReturn()){
   let saved=false;try{saved=sessionStorage.getItem("emorva-crown-journey")==="1";}catch{}
   history.replaceState(history.state,"",ageJourneyReturnPath(isCrownAgeJourney(location.search,saved)));
  }
 },[returnedFromAgeCheck]);
 const online=useOnline();
 const [probe,setProbe]=useState(0);
 const [web,setWeb]=useState({enabled:false,signedIn:false,checked:false,error:false,signupEnabled:false});
 const [emailWeb,setEmailWeb]=useState({enabled:false,signedIn:false,checked:false,error:false,signupEnabled:false});
 const signedIn=!!init||web.signedIn||emailWeb.signedIn;
 const [agencyEnabled,setAgencyEnabled]=useState(false),[approvedAgent,setApprovedAgent]=useState(false);
 useEffect(()=>{
  setAgencyEnabled(false);setApprovedAgent(false);
  if(!standalone||!signedIn||!online)return;
  const controller=new AbortController();
  void readAccountJson<{currentAgent?:unknown;application?:{state:string}}>("/api/credits",{cache:"no-store",signal:controller.signal})
   .then(response=>{if(!controller.signal.aborted){setAgencyEnabled(true);setApprovedAgent(!!response.currentAgent||response.application?.state==="approved");}}).catch(()=>{});
  return ()=>controller.abort();
 },[standalone,signedIn,online]);
 useEffect(()=>{
  let live=true;
  for(const [endpoint,update] of [["/api/email-signin",setEmailWeb],["/api/telegram-web-signin",setWeb]] as const){
   update(old=>({...old,checked:false,error:false}));
   void readAccountJson<{enabled?:boolean;signedIn?:boolean;signupEnabled?:boolean}>(endpoint)
    .then(state=>{if(live)update({enabled:state.enabled===true,signedIn:state.signedIn===true,checked:true,error:false,signupEnabled:state.signupEnabled===true});})
    .catch(error=>{if(live)update(old=>({...old,checked:true,error:!(error instanceof ExperienceError&&error.status===404)}));});
  }
  return ()=>{live=false;};
 },[probe]);
 const intentParam=new URLSearchParams(window.location.search).get("intent");
 const requestedIntent=INTENTS.find(item=>item.id===intentParam);
 const [signingOut,setSigningOut]=useState(false);
 const [member,setMember]=useState<Member|null>(null),[status,setStatus]=useState(""),[accountState,setAccountState]=useState<"loading"|"ready"|"error"|"expired"|"locked">("loading");
 const [founderEntry,setFounderEntry]=useState<{memberId:string;probe:number}|null>(null);
 const founderMemberId=member?.id;
 const canCheckFounder=standalone&&online&&emailWeb.checked&&emailWeb.signedIn&&!emailWeb.error&&accountState==="ready"&&!!founderMemberId;
 const showFounderEntry=canCheckFounder&&founderEntry?.memberId===founderMemberId&&founderEntry?.probe===probe;
 useEffect(()=>{
  setFounderEntry(null);
  if(!canCheckFounder||!founderMemberId)return;
  let alive=true,request:AbortController|null=null;
  const revoke=()=>{request?.abort();request=null;setFounderEntry(null);};
  const refresh=()=>{
   if(document.visibilityState!=="visible"){revoke();return;}
   if(request)return;
   const check=new AbortController();
   request=check;setFounderEntry(null);
   // The current email session and Founder role are checked by the server.
   void readAccountJson<{signedIn?:boolean;provider?:string}>("/api/founder-signin",{
    credentials:"same-origin",cache:"no-store",signal:check.signal
   }).then(result=>{
    if(alive&&!check.signal.aborted&&result.provider==="supabase"&&result.signedIn===true)
     setFounderEntry({memberId:founderMemberId,probe});
   }).catch(()=>{}).finally(()=>{if(request===check)request=null;});
  };
  const recheck=()=>{revoke();refresh();};
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)recheck();};
  refresh();
  window.addEventListener("focus",recheck);
  window.addEventListener("pageshow",restore);
  document.addEventListener("visibilitychange",recheck);
  return ()=>{
   alive=false;request?.abort();
   window.removeEventListener("focus",recheck);
   window.removeEventListener("pageshow",restore);
   document.removeEventListener("visibilitychange",recheck);
  };
 },[canCheckFounder,founderMemberId,probe]);
 const [accountFailure,setAccountFailure]=useState<unknown>(null),[requestFailure,setRequestFailure]=useState<unknown>(null);
 const [name,setName]=useState(""),[age,setAge]=useState(""),[city,setCity]=useState(""),[stateRegion,setStateRegion]=useState(""),[localGovernment,setLocalGovernment]=useState(""),[area,setArea]=useState(""),[bio,setBio]=useState("");
 const [gender,setGender]=useState("");
 const [setupStep,setSetupStep]=useState(0);
 const [editStep,setEditStep]=useState(0);
 const editWrite=useRef(false);
 const [editIssue,setEditIssue]=useState("");
 const [editSavedUnconfirmed,setEditSavedUnconfirmed]=useState(false);
 const [profileSaved,setProfileSaved]=useState(false);
 const [ageConfirmedHere,setAgeConfirmedHere]=useState(false);
 const announcedAgeReturn=useRef(false);
 const [memberCompletion,setMemberCompletion]=useState<{title:string;detail:string;view:MemberTab}|null>(null);
 const [availabilityCompletion,setAvailabilityCompletion]=useState<Availability|null>(null);
 const [setupIssue,setSetupIssue]=useState("");
 const [setupUnknown,setSetupUnknown]=useState(false);
 const setupWrite=useRef(false);
 const isFirstProfile=member!==null&&!member.profile?.public_name?.trim();
 const setupTitles=["What should we call you?","About you","Where are you based?","Tell us about yourself","Who can see your profile?"] as const;
 function changeSetupStep(next:number){
  setSetupIssue("");
  setSetupStep(next);
  requestAnimationFrame(()=>document.getElementById("profile-setup-title")?.focus());
 }
 const [intentIds,setIntentIds]=useState<string[]>([]),[discoverable,setDiscoverable]=useState(false),[group,setGroup]=useState<GroupId>("dating");
 const [tab,setTab]=useState<MemberTab>(currentTab),[results,setResults]=useState<Result[]>([]),[requests,setRequests]=useState<Intro[]>([]),[requestStateStatus,setRequestStateStatus]=useState<"loading"|"ready"|"error">("loading");
 const [resultIndex,setResultIndex]=useState(0);
 const [resultIntent,setResultIntent]=useState<string|null>(null);
 const [sentInterest,setSentInterest]=useState<string[]>([]);
 const result=results[Math.min(resultIndex,Math.max(0,results.length-1))];
 const shownResultIndex=result?results.indexOf(result):0;
 const goToResult=(index:number)=>{
  setResultIndex(index);
  requestAnimationFrame(()=>document.getElementById("discover-result-title")?.focus());
 };
 const [checkoutAvailable,setCheckoutAvailable]=useState(false);
 const [checkoutReturn,setCheckoutReturn]=useState(()=>standalone?checkoutConnectionTarget(location.hash):null);
 const [profileSection,setProfileSection]=useState<ProfileSection>(currentProfileSection);
 const [crownJourney]=useState(()=>{const q=new URLSearchParams(location.search);if(q.get("from")==="crown"){try{sessionStorage.setItem("emorva-crown-journey","1");}catch{}return true;}if(isAgeCheckReturn()){try{return sessionStorage.getItem("emorva-crown-journey")==="1";}catch{}}return false;});
 const [requestSelection,setRequestSelection]=useState<string|null>(()=>standalone?checkoutConnectionTarget(location.hash):null);
 const selectedRequest=requests.find(request=>request.id===requestSelection)??requests[0];
 const chooseRequest=(requestId:string)=>{
  if(requestId===selectedRequest?.id)return;
  const url=new URL(location.href);
  const target=checkoutConnectionTarget("#connection-"+requestId);
  url.hash=target?"connection-"+target:"";
  history.pushState(history.state,"",url);
  setStatus("");setRequestSelection(requestId);
 };

 useEffect(()=>{
  if(tab!=="requests"||requestStateStatus!=="ready"||!checkoutReturn||!requests.some(r=>r.id===checkoutReturn))return;
  document.getElementById("connection-"+checkoutReturn)?.focus();
  setCheckoutReturn(null);
 },[tab,requestStateStatus,requests,checkoutReturn]);
 const [requestTime,setRequestTime]=useState(Date.now);
 useEffect(()=>{
  if(tab!=="requests")return;
  const next=requests.map(request=>requestExpiresAt(request.expires_at)).filter(expiry=>expiry>requestTime).sort((a,b)=>a-b)[0];
  if(next===undefined)return;
  const timer=window.setTimeout(()=>setRequestTime(Date.now()),Math.min(Math.max(next-Date.now(),0),60_000));
  return ()=>window.clearTimeout(timer);
 },[tab,requests,requestTime]);
 const [targetIntent,setTargetIntent]=useState<string>(requestedIntent?.id||"casual"),[searchGender,setSearchGender]=useState("any"),[searchCity,setSearchCity]=useState(""),[searchStateRegion,setSearchStateRegion]=useState(""),[searchLga,setSearchLga]=useState(""),[searchArea,setSearchArea]=useState(""),[minAge,setMinAge]=useState(18),[maxAge,setMaxAge]=useState(99),[busy,setBusy]=useState(false);
 const [searchPool,setSearchPool]=useState<SearchPool>("own_agent"),[resultPool,setResultPool]=useState<SearchPool>("own_agent");
 const [crossNetworkConsent,setCrossNetworkConsent]=useState(false),[resultReceipt,setResultReceipt]=useState<string|null>(null);
 useEffect(()=>{if(member?.agentNetwork&&searchPool==="explore")setSearchPool("own_agent");},[member?.agentNetwork,searchPool]);
 const [searchState,setSearchState]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [searchEditing,setSearchEditing]=useState(true),[searchStep,setSearchStep]=useState(0);
 const [searchDraftError,setSearchDraftError]=useState("");
 const searchWrite=useRef(false);
 const [searchFailure,setSearchFailure]=useState<unknown>(null);
 const [reportsEnabled,setReportsEnabled]=useState(false);
 useEffect(()=>{if(!signedIn)return;let live=true;void readAccountJson<{enabled?:boolean}>("/api/member-report").then(v=>{if(live)setReportsEnabled(v.enabled===true);}).catch(()=>{});return ()=>{live=false;};},[signedIn]);
 const [blocking,setBlocking]=useState<{enabled:boolean;managed:boolean;items:BlockEntry[]}>({enabled:false,managed:false,items:[]});
 const refreshBlocks=async()=>{try{const x=await readAccountJson<{enabled:boolean;managed?:boolean;items?:BlockEntry[]}>("/api/member-blocking",{headers:authHeaders(init)});setBlocking({enabled:x.enabled===true,managed:x.managed===true,items:x.items??[]});}catch{/* Keep existing setting state until refresh succeeds. */}};
 useEffect(()=>{if(signedIn)void refreshBlocks();},[signedIn,init]);
 const onBlocked=(profileId?:string,connectionId?:string)=>{
  if(profileId)setResults(existing=>existing.filter(r=>r.id!==profileId));
  if(connectionId)setRequests(existing=>existing.filter(r=>r.id!==connectionId));
  setStatus("Account blocked. No notice was sent.");void refreshBlocks();
 };
 const agentEntryHref=approvedAgent?"/app/credits?from=agent#agent-sharing":"/agents/apply";
 const agentEntryLabel=approvedAgent?"Open agent dashboard":"Register as an agent";
 const ageVerified=member?.ageAssurance==="passed";
 const canMatch=member?.status==="active"&&ageVerified;
 const needsTelegram=member?.telegramOnboarding?.linked===false;
 const canDiscover=canMatch&&(!member?.agentNetwork||member.agentNetworkAssignment==="active");
 const memberId=member?.id;
 const [reviewState,setReviewState]=useState("");
 useEffect(()=>{
  if(!memberId||canMatch||!(tab==="home"||tab==="discover"||tab==="profile"&&profileSection==="details")||!online)return;
  let active=true;
  const refreshReview=()=>{
   if(document.hidden)return;
   void readAccountJson<{state?:string}>("/api/age-assurance",{headers:authHeaders(init),cache:"no-store"})
   .then(r=>{
    if(!active)return;
    setReviewState(r.state||"");
    if(r.state==="passed")void load(false).catch(()=>{});
   }).catch(()=>{});
  };
  refreshReview();const timer=setInterval(refreshReview,60000);
  document.addEventListener("visibilitychange",refreshReview);
  return ()=>{active=false;clearInterval(timer);document.removeEventListener("visibilitychange",refreshReview)};
 },[memberId,canMatch,tab,profileSection,online,init]);
 useEffect(()=>{
  if(!signedIn||!online||accountState!=="ready"||!memberId)return;
  const controller=new AbortController();
  let checking=false,lastCheck=-Infinity;
  const refresh=()=>{
   const now=Date.now();
   if(document.visibilityState!=="visible"||checking||now-lastCheck<1500)return;
   checking=true;lastCheck=now;
   // Resume the same account only. Never start a provider session or replace edit drafts.
   void readAccountJson<Member>("/api/me",{headers:authHeaders(init),cache:"no-store",signal:controller.signal})
    .then(fresh=>{
     if(controller.signal.aborted)return;
     if(fresh.id!==memberId){location.reload();return;}
     setMember(fresh);
    }).catch(e=>{if(!controller.signal.aborted&&e instanceof ExperienceError&&e.status===401)location.reload();}).finally(()=>{checking=false;});
  };
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)refresh();};
  window.addEventListener("focus",refresh);
  window.addEventListener("pageshow",restore);
  document.addEventListener("visibilitychange",refresh);
  return ()=>{
   controller.abort();
   window.removeEventListener("focus",refresh);
   window.removeEventListener("pageshow",restore);
   document.removeEventListener("visibilitychange",refresh);
  };
 },[accountState,canMatch,init,memberId,online,signedIn]);
 const [availability,setAvailability]=useState<Availability|null>(null);
 const [availabilityCheck,setAvailabilityCheck]=useState({probe:0,state:"loading" as "loading"|"error"|"ready"});
 useEffect(()=>{
  const onBack=()=>{
   setTab(currentTab());setProfileSection(currentProfileSection());setStatus("");setAgeConfirmedHere(false);setProfileSaved(false);setAvailabilityCompletion(null);setMemberCompletion(null);
   const target=standalone?checkoutConnectionTarget(location.hash):null;
   setRequestSelection(target);setCheckoutReturn(target);
  };
  window.addEventListener("popstate",onBack);window.addEventListener("hashchange",onBack);
  return ()=>{window.removeEventListener("popstate",onBack);window.removeEventListener("hashchange",onBack);};
 },[standalone]);
 const openProfileSection=(section:ProfileSection)=>{
  if(section===profileSection)return;
  const destination=new URL(location.href);destination.searchParams.delete("age-check");destination.searchParams.set("view","profile");
  if(section==="details")destination.searchParams.delete("section");
  else destination.searchParams.set("section",section);
  destination.hash="";
  history.pushState(history.state,"",destination);
  setStatus("");setEditIssue("");setProfileSection(section);setAgeConfirmedHere(false);setProfileSaved(false);setAvailabilityCompletion(null);setMemberCompletion(null);
  requestAnimationFrame(()=>{document.getElementById(section==="details"?"member-profile-title":"profile-section-heading")?.focus({preventScroll:true});window.scrollTo(0,0);});
 };

 const navigate=(view:MemberTab,section:ProfileSection="details")=>{
  if(view===tab&&!(view==="profile"&&profileSection!==section))return;
  const destination=new URL(location.href);destination.searchParams.delete("age-check");destination.searchParams.set("view",view);destination.searchParams.delete("section");if(view==="profile"&&section!=="details")destination.searchParams.set("section",section);destination.hash="";history.pushState(null,"",destination);
  setStatus("");setEditIssue("");setTab(view);setAgeConfirmedHere(false);setProfileSaved(false);setAvailabilityCompletion(null);setMemberCompletion(null);
  if(view!=="requests"){setRequestSelection(null);setCheckoutReturn(null);}
  if(view==="profile")setProfileSection(section);
  if(view==="requests"){setRequestSelection(null);setCheckoutReturn(null);}
  requestAnimationFrame(()=>{document.getElementById("member-content")?.focus({preventScroll:true});window.scrollTo(0,0);});
 };
 const founderUnlimited=member?.founderCredits?.unlimited===true;
 const credit=member?.wallets.find(x=>x.kind==="search")?.balance??0;
 const load=async(refreshProfile=true)=>{
  const body=await readAccountJson<Member>("/api/me",{headers:authHeaders(init)});
  setMember(body);
  if(refreshProfile){setName(body.profile?.public_name||"");setAge(String(body.profile?.age_years||""));setGender(body.profile?.gender||"");setCity(body.profile?.city||"");setStateRegion(canonicalState(body.profile?.state_region||""));setLocalGovernment(body.profile?.local_government||"");setArea(body.profile?.area||"");setBio(body.profile?.bio||"");
  setIntentIds(body.intents||[]);setDiscoverable(!body.profile?.public_name?.trim()||body.discoveryWaiting===true||body.profile?.visibility==="discovery");}
  setAccountState("ready");
  if(returnedFromAgeCheck&&!announcedAgeReturn.current&&body.status==="active"&&body.ageAssurance==="passed"&&currentTab()==="profile"&&currentProfileSection()==="age"){
   announcedAgeReturn.current=true;setAgeConfirmedHere(true);
  }
  return body;
 };
 const finishTelegram=async()=>{
  const updated=await load(false);
  if(updated.telegramOnboarding?.linked!==true)throw new Error("Could not confirm Telegram linking. Try checking its status again.");
  openProfileSection(updated.ageAssurance==="passed"?"media":"details");
 };
 const refreshAfterAgeCheck=async()=>{
  const updated=await load(false);
  const confirmed=updated.ageAssurance==="passed";
  if(confirmed&&updated.status==="active"){
   announcedAgeReturn.current=true;
   if(currentTab()==="profile"&&currentProfileSection()==="age"){setAgeConfirmedHere(true);setStatus("");}
  }
  return confirmed&&updated.status==="active";
 };
 
 const startAccount=async()=>{setAccountState("loading");setStatus("");setAccountFailure(null);try{await load();}catch(e){setAccountFailure(e);setAccountState(e instanceof ExperienceError&&e.status===401?"expired":e instanceof ExperienceError&&e.status===403?"locked":"error");setStatus(e instanceof Error?e.message:"Unable to load your account.");}};
 useEffect(()=>{if(!signedIn)return;window.Telegram?.WebApp?.ready?.();window.Telegram?.WebApp?.expand?.();void startAccount();},[init,signedIn]);
 const submit=async(e:FormEvent)=>{e.preventDefault();if(!signedIn||busy||editWrite.current||editSavedUnconfirmed)return;
  setEditIssue("");
  if(editStep<3){
   if(editStep===2&&intentIds.length>INTENTS.length){setEditIssue("Choose valid connection interests.");return;}
   setEditStep(editStep+1);return;
  }
  if(!online){setEditIssue("You’re offline. Reconnect to save your profile.");return;}

  editWrite.current=true;setBusy(true);setProfileSaved(false);setStatus("");
  let saved=false;
  try{
   const body=await readAccountJson<{ok?:boolean}>("/api/me",{method:"POST",headers:authHeaders(init),body:JSON.stringify({name,age:Number(age),gender:gender||undefined,city,stateRegion,localGovernment,area,bio,intents:intentIds,autoDiscovery:discoverable,discoverable:canMatch&&!needsTelegram&&discoverable&&intentIds.length>0})},20000);
   if(body.ok!==true)throw new Error("Could not confirm the save. Check your profile before retrying.");
   saved=true;
   await load();setEditStep(0);setProfileSaved(true);
  }catch(e){
   if(saved){setEditSavedUnconfirmed(true);setEditIssue("Your save was accepted, but we couldn’t reload your profile. Check the saved profile before continuing.");}
   else setEditIssue(e instanceof Error?e.message:"Unable to save your profile. Please try again.");
  }finally{editWrite.current=false;setBusy(false);}
 };
 async function checkEditedProfile(){
  if(!online||busy||editWrite.current||!editSavedUnconfirmed)return;
  editWrite.current=true;setBusy(true);setEditIssue("");
  try{await load();setEditSavedUnconfirmed(false);setEditStep(0);setProfileSaved(true);}
  catch{setEditIssue("We couldn’t reload your saved profile yet. Reconnect and check again.");}
  finally{editWrite.current=false;setBusy(false);}
 }
 const setupInput=()=>({name:name.trim(),age:Number(age),gender:gender||undefined,city,stateRegion,localGovernment,area,bio,intents:intentIds,autoDiscovery:discoverable,discoverable:!!canDiscover&&!needsTelegram&&discoverable&&intentIds.length>0});
 const readSavedSetup=async()=>{
  const fresh=await readAccountJson<Member>("/api/me",{headers:authHeaders(init)});
  if(!fresh.profile?.public_name?.trim())return false;
  setMember(fresh);
  setName(fresh.profile.public_name);
  setAge(String(fresh.profile.age_years??""));
  setGender(fresh.profile.gender??"");
  setCity(fresh.profile.city??"");
  setStateRegion(canonicalState(fresh.profile.state_region??""));
  setLocalGovernment(fresh.profile.local_government??"");
  setArea(fresh.profile.area??"");
  setBio(fresh.profile.bio??"");
  setIntentIds(fresh.intents??[]);
  setDiscoverable(fresh.discoveryWaiting===true||fresh.profile.visibility==="discovery");
  setSetupUnknown(false);
  setSetupIssue("");
  setProfileSaved(true);setStatus("");
  requestAnimationFrame(()=>document.getElementById("member-profile-title")?.focus());
  return true;
 };
 async function confirmSetupSave(){
  if(!online||setupWrite.current||busy)return;
  setupWrite.current=true;setBusy(true);setSetupIssue("");
  try{
   if(!await readSavedSetup()){
    setSetupUnknown(false);
    setSetupIssue("No saved profile was found. Your draft is still here; review it before saving again.");
   }
  }catch{setSetupIssue("We couldn’t check your saved profile. Reconnect and check again before retrying.");}
  finally{setupWrite.current=false;setBusy(false);}
 }
 async function advanceSetup(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(busy||setupWrite.current||setupUnknown||!signedIn||!isFirstProfile)return;
  if(name.trim().length<2){
   setSetupIssue("Enter at least 2 characters for your display name.");document.getElementById("profile-setup-name")?.focus();return;
  }
  if((!/^[0-9]{2}$/.test(age)||Number(age)<18||Number(age)>99)){
   setSetupIssue("Enter your age in whole years, from 18 to 99.");document.getElementById("profile-setup-age")?.focus();return;
  }
  if(!["female","male","nonbinary","prefer_not_to_say"].includes(gender)){setSetupIssue("Choose how you identify for your profile.");document.getElementById("profile-setup-gender")?.focus();return;}
  if(((city.trim().length>0&&city.trim().length<2)||(!stateRegion&&city.trim().length<2))){
   setSetupIssue("Choose a state or enter a town or city with at least 2 characters.");document.getElementById("profile-setup-city")?.focus();return;
  }

  if(!online)return;
  setupWrite.current=true;setBusy(true);setSetupIssue("");setStatus("");
  try{
   const saved=await readAccountJson<{ok?:boolean}>("/api/me",{method:"POST",headers:authHeaders(init),body:JSON.stringify(setupInput())});
   if(saved?.ok===true)void progress({destination:"/app?view=profile"},init).catch(()=>{});
   if(saved?.ok!==true||!await readSavedSetup())throw new Error("Profile could not be confirmed.");
  }catch(error){
   if(error instanceof ExperienceError&&(error.status===400||error.status===403))setSetupIssue(error.message);
   else {setSetupUnknown(true);setSetupIssue("We couldn’t confirm the save. Check your saved profile before you try again.");}
  }finally{setupWrite.current=false;setBusy(false);}
 }
 const [browseList,setBrowseList]=useState<{profiles:{name:string;age:number;city:string}[];more:boolean;offset:number}|null>(null);
 const [browseBusy,browseWait]=useState(false),[browseError,browseFail]=useState("");
 async function browseProfiles(offset=0){
  if(!canMatch||browseBusy)return;
  browseWait(true);browseFail("");
  try{
   const page=await readAccountJson<{profiles:{name:string;age:number;city:string}[];more:boolean}>("/api/search",{method:"POST",headers:authHeaders(init),body:JSON.stringify({browse:true,state:searchStateRegion,lga:searchLga,city:searchCity,offset})});
   setBrowseList({...page,offset});
  }catch{setBrowseList(null);browseFail("Couldn’t load profiles. Check your location and try again.")}
  finally{browseWait(false)}
 }
 const invite=new URLSearchParams(location.search).get("mutual");
 const [inviteNote,setInviteNote]=useState(""),[outside,setOutside]=useState(false);
 async function openMutual(){
  if(!invite||busy||!canDiscover)return;
  setBusy(true);
  try{
   const data=await readAccountJson<{matches:Result[];intent:string;pool:SearchPool;receipt:string;confirm?:boolean}>("/api/community-intro",{method:"POST",headers:authHeaders(init),body:JSON.stringify({id:invite,cross:outside})});
   if(data.confirm){setOutside(true);setInviteNote("Outside your network. A completed connection costs ₦2,000 extra. Viewing is free.");return}
   setResults(data.matches);setResultIndex(0);setResultIntent(data.intent);setResultPool(data.pool);setResultReceipt(data.receipt);setSearchEditing(false);setSearchState("ready");setInviteNote("");
  }catch(err){setInviteNote(err instanceof Error?err.message:"This introduction has closed.")}finally{setBusy(false)}
 }
 const search=async(e:FormEvent)=>{e.preventDefault();if(!canDiscover||busy||searchWrite.current)return;
  if(searchStep===0&&member?.agentNetwork&&searchPool==="cross_agent"&&!crossNetworkConsent){setSearchDraftError("Confirm the outside-network connection surcharge first.");return;}
  if(searchStep<2){setSearchDraftError("");setSearchStep(searchStep+1);return;}
  if(!online)return;
  if(minAge>maxAge){setSearchDraftError("Choose an ending age that is not below the starting age.");return;}
  
  searchWrite.current=true;setSearchEditing(false);setSearchDraftError("");setBusy(true);setStatus("");setSearchState("loading");setSearchFailure(null);setResults([]);setResultIndex(0);setResultIntent(null);setResultReceipt(null);
  try{const data=await readAccountJson<{matches?:Result[];creditsUsed?:number;message?:string;searchReceipt?:string;searchPool?:SearchPool}>("/api/search",{method:"POST",headers:{...authHeaders(init),"Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({intent:targetIntent,pool:searchPool,...(member?.agentNetwork&&searchPool==="cross_agent"?{confirmCrossNetwork:crossNetworkConsent}:{}),city:searchCity,state:searchStateRegion,lga:searchLga,area:searchArea,minAge,maxAge,gender:searchGender})},20000);
   if(!Array.isArray(data.matches))throw new Error("Search results could not be confirmed. Check your balance before trying again.");if(member?.agentNetwork&&(!data.searchReceipt||data.searchPool!==searchPool))throw new Error("The search network could not be confirmed. Please search again.");setResults(data.matches);setResultIntent(targetIntent);setResultPool(searchPool);setResultReceipt(data.searchReceipt||null);
   setSearchState("ready");setStatus(data.message||"Search complete");void load(false).catch(()=>{});}
  catch(e){setSearchFailure(e);setSearchState("error");setStatus("")}finally{searchWrite.current=false;setBusy(false)}
 };
 const requestIntro=async(candidate:Result,permission?:IntroPermission)=>{if(member?.introExchangeAvailable&&permission?.confirmIntroduction!==true)return;if(!canDiscover||busy||!online||!resultIntent||sentInterest.includes(candidate.id+"|"+resultIntent))return;setBusy(true);
  try{const r=await fetch("/api/introductions",{signal:AbortSignal.timeout(20000),method:"POST",headers:authHeaders(init),body:JSON.stringify({recipientId:candidate.id,intent:resultIntent,...(member?.agentNetwork?{searchReceipt:resultReceipt,searchPool:resultPool,confirmCrossNetwork:resultPool==="cross_agent"}:{}),...(member?.introExchangeAvailable?permission:{})})});
   const data=await r.json() as {ok?:boolean;id?:string;error?:string};if(!r.ok||data.ok!==true||!data.id)throw new Error(data.error||"Interest request could not be confirmed. Check Requests before trying again.");
   setSentInterest(items=>[...items,candidate.id+"|"+resultIntent]);
   setStatus("");if(currentTab()==="discover")setMemberCompletion({title:"Interest sent",detail:"No one was charged. Contact details stay private until both agree and any required payment clears.",view:"discover"});}
  catch(e){setStatus(e instanceof Error?e.message:"Request failed")}finally{setBusy(false)}
 };
 const loadRequests=async(showLoading=true)=>{
  if(!canMatch)return;
  if(showLoading)setRequestStateStatus("loading");setRequestFailure(null);
  try{
   const data=await readAccountJson<{requests?:Intro[];checkoutAvailable:boolean}>("/api/introductions",{headers:authHeaders(init)});
   setRequestTime(Date.now());
   if(!Array.isArray(data.requests))throw new Error("Emorva could not confirm your request list.");
   setRequests(data.requests);
   setCheckoutAvailable(data.checkoutAvailable===true);
   setRequestStateStatus("ready");
  }catch(error){setRequestFailure(error);setRequestStateStatus("error");}
 };
 useEffect(()=>{
  if(tab!=="requests"||!canMatch||!online)return;
  void loadRequests();
  const refresh=(e:MessageEvent)=>{if(e.data?.type==="refresh-requests")void loadRequests(false)};
  navigator.serviceWorker?.addEventListener("message",refresh);
  return ()=>navigator.serviceWorker?.removeEventListener("message",refresh);
 },[tab,canMatch,init,online,memberId]);
 const decideIntro=async(id:string,decision:"accept"|"decline"|"cancel"|"withdraw",permission?:IntroPermission)=>{
  const staged=decision==="accept"&&requests.some(q=>q.id===id&&q.introExchange);
  if(staged&&needsTelegram){navigate("profile","telegram");return;}
  if(staged&&permission?.confirmIntroduction!==true)return;
  if(!canMatch||busy||!online)return;
  setBusy(true);
  try{
   const r=await fetch("/api/introduction-decision",{signal:AbortSignal.timeout(20000),method:"POST",headers:authHeaders(init),body:JSON.stringify({id,decision,...(staged?permission:{})})});
   const d=await r.json() as {ok?:boolean;error?:string};
   if(!r.ok||d.ok!==true)throw new Error(d.error||"This request could not be confirmed. Check its status.");
   await loadRequests(false);
   setStatus("");if(currentTab()==="requests")setMemberCompletion({title:decision==="accept"?"Interest confirmed":"Request closed",detail:decision==="accept"?"Your interest is saved. No one was charged.":"This introduction request is closed.",view:"requests"});
  }catch(e){setStatus(e instanceof Error?e.message:"This request could not be updated.");await loadRequests(false);}
  finally{setBusy(false);}
 };
 useEffect(()=>{
  if(!signedIn||!online)return;
  let cancelled=false;
  setAvailabilityCheck(check=>({...check,state:"loading"}));
  void readAccountJson<unknown>("/api/free-availability",{headers:authHeaders(init)}).then(reply=>{
   if(cancelled)return;
   const state=parseAvailability(reply);
   if(!state)throw Error("Availability unavailable.");
   setAvailability(state);setAvailabilityCheck(check=>({...check,state:"ready"}));
  }).catch(()=>{if(!cancelled)setAvailabilityCheck(check=>({...check,state:"error"}));});
  return ()=>{cancelled=true;};
 },[init,signedIn,online,availabilityCheck.probe]);
 const updateAvailability=async(action:"start"|"pause")=>{
  if(!signedIn||busy||!online)return;
  setBusy(true);
  try{
   const r=await fetch("/api/free-availability",{signal:AbortSignal.timeout(20000),method:"POST",headers:authHeaders(init),body:JSON.stringify({action})});
   const body=await r.json(); const data=parseAvailability(body);
   if(!r.ok||!data){
    const msg=body&&typeof body==="object"&&"error" in body&&typeof body.error==="string"?body.error:"Unable to change availability.";
    throw new Error(msg);
   }
   setAvailability(data);
   setStatus("");
   if(currentTab()==="profile"&&currentProfileSection()==="availability")setAvailabilityCompletion(data);
  }catch(e){setStatus(e instanceof Error?e.message:"Unable to change availability.")}
  finally{setBusy(false);}
 };
 const discoveryChoice=<><label className="member-discovery"><input type="checkbox" checked={discoverable} onChange={e=>setDiscoverable(e.target.checked)}/><span>Show me in Discover when I’m ready</span></label>
  <p className="member-note">{discoverable?"After your review is approved, Telegram is linked and an interest is selected, you’ll appear automatically. Pause anytime.":"Your profile stays private."}</p></>;
 async function enableDiscovery(){
  if(busy)return;
  setBusy(true);setStatus("");
  try{
   await readAccountJson("/api/me",{method:"POST",headers:authHeaders(init),body:JSON.stringify({action:"enableDiscovery",confirmed:true})});
   const fresh=await load();
   setStatus(fresh.profile?.visibility==="discovery"?"You’re now in Discover.":fresh.matchmakingReviewPending?"Your profile is saved. Matchmaking is awaiting our review team.":"Check your profile details to finish setup.");
  }catch{setStatus("Couldn’t update visibility. Please try again.")}finally{setBusy(false)}
 }
 const reviewOptions=<nav className="review-options" aria-label="Other things you can do">
  <button type="button" onClick={()=>navigate("profile","details")}>{isFirstProfile?"Set up profile":"Edit profile"}</button>
  {!isFirstProfile&&<button type="button" onClick={()=>navigate("profile","media")}>Add a photo</button>}
  {needsTelegram?<button type="button" onClick={()=>navigate("profile","telegram")}>Link Telegram</button>:<button type="button" onClick={()=>navigate("profile","privacy")}>Privacy</button>}
  {standalone&&<a href="/crown#leaderboard" target="_blank" rel="noreferrer">View Crown</a>}
  <button type="button" onClick={()=>navigate("profile","support")}>Get help</button>
 </nav>;
 const entryScreen=!signedIn||accountState!=="ready";
 const entryDestination=returnedFromAgeCheck?ageJourneyReturnPath(crownJourney):safeAppDestination(location.pathname+location.search+location.hash)??"/app";
 const emailEntryHref=(()=>{const url=new URL(emailSigninHref(entryDestination),location.origin);const token=agentOnboardingToken(location.search);if(token)url.searchParams.set("join",token);return url.pathname+url.search;})();
 const telegramEntryHref=telegramOnboardingLink(agentOnboardingToken(location.search))||telegramSigninLink;
 const emailChoiceHref=(mode:"login"|"signup")=>{const url=new URL(emailEntryHref,location.origin);url.searchParams.set("mode",mode);return url.pathname+url.search;};
 const opening=entryScreen&&(!signedIn?(!web.checked||!emailWeb.checked):accountState==="loading");
 const welcome=!signedIn&&web.checked&&emailWeb.checked&&!web.error&&!emailWeb.error;
 const header=<header className="member-header"><div className={entryScreen?"member-entry-branding":"member-header-branding"}><a className="member-brand" href="/app" aria-label="Emorva home"><img src="/assets/emorva-mark.png" alt="" width="34" height="34"/>emorva<span aria-hidden="true">.</span></a>{!signedIn&&<span className="member-age-label" aria-label="Adults 18 and older">18+</span>}</div>{!entryScreen&&<AppHelp/>}</header>;
 const content=<>
  {!opening&&!welcome&&header}
  {!opening&&<><NetworkNotice/><ReconnectNotice/></>}
  {!signedIn?(!web.checked||!emailWeb.checked?<section className="member-panel member-entry"><BootState branded title="Checking your sign-in…"/></section>:
  web.error||emailWeb.error?<section className="member-panel member-entry"><h1>Sign-in check incomplete</h1><Notice kind="error" title="We couldn’t check your sign-in." detail="Reconnect and try again. You can still open Emorva in Telegram." disabled={!online} onRetry={()=>setProbe(n=>n+1)}/><a className="member-secondary" href={telegramSigninLink}>Open Telegram</a></section>:
  <section className="member-panel member-entry member-welcome"><div className="welcome-photo" aria-hidden="true"><img src="/assets/hero.jpg" alt="" fetchPriority="high"/></div>{header}<div className="welcome-main"><h1>Where chemistry <em>begins.</em></h1><p>Meet someone on your terms.</p>{emailWeb.enabled?<div className="welcome-auth-actions"><a className="member-primary" href={emailChoiceHref("login")}>Sign in</a>{emailWeb.signupEnabled&&<p className="welcome-register"><a href={emailChoiceHref("signup")}>Create an account</a></p>}</div>:web.enabled?<a className="member-primary" href={telegramEntryHref}>Sign in</a>:<Notice kind="locked" title="Sign-in is unavailable." detail="Check again later or visit Safety &amp; support."/>}{standalone&&<div className="welcome-crown-links"><a href="/crown#join-crown">Enter Crown</a><a href="/crown#leaderboard">Vote in Crown</a></div>}</div></section>):
  accountState!=="ready"?<section className="member-panel member-entry"><h1>Your Emorva account</h1>
  {accountState==="loading"?<BootState branded title="Loading your account…"/>:accountState==="expired"?<>
   <Notice kind="expired" title="Your session ended." detail="Sign in again to get back to your account."/>
   <a className="member-primary" href={init?telegramSigninLink:emailWeb.enabled?emailEntryHref:telegramSigninLink}>Sign in again</a>
  </>:accountState==="locked"?<Notice kind="forbidden" title="Account access unavailable" detail="This account can’t be opened right now."/>:
  <FailureNotice error={accountFailure} onRetry={()=>void startAccount()} disabled={!online}/>}</section>:
  <>
  <nav aria-label="Member space" className="member-tabs em-dock">{memberTabs.map(item=><button type="button" key={item.id} aria-current={tab===item.id||tab==="profile"&&item.id==="home"?"page":undefined} className={tab===item.id||tab==="profile"&&item.id==="home"?"active":""} onClick={()=>navigate(item.id)}>{tabIcon(item.id)}<span>{item.label}</span></button>)}<DashboardMenu founder={showFounderEntry} agent={approvedAgent} embedded={!!init} logout={()=>web.signedIn?telegramWeb("logout"):emailAction("logout")}/></nav>
  <div className="member-content" id="member-content" tabIndex={-1}>
  <p role="status" className="member-status">{busy?"":status}</p>
  {tab==="home"&&<section className="member-panel member-home-panel experience-enter" aria-labelledby="member-home-heading">
   <h1 id="member-home-heading">{member?.profile?.public_name?`Welcome, ${member.profile.public_name}`:"Welcome to Emorva"}</h1>
   {showFounderEntry&&<a className="member-primary" href="/founder">Admin dashboard</a>}
   {(approvedAgent||showFounderEntry)&&<AgentShortcuts/>}
   {!showFounderEntry&&<Updates init={init} home/>}
   {!showFounderEntry&&(!canMatch||isFirstProfile)&&<SetupProgress ageConfirmed={!!canMatch} profileSaved={!isFirstProfile}/>}
   {!showFounderEntry&&<div className="member-next-card member-home-next">
    <h2>{isFirstProfile?"Create your private profile":!canMatch?reviewState==="pending"?"Review in progress":reviewState==="retry"?"New photos requested":"Verify your age":"Who would you like to meet?"}</h2>
    <p>{isFirstProfile?"Start with your name, age and location. Add your ID later.":!canMatch?reviewState==="pending"?"Your photos are in. Keep setting up your profile while we review them.":reviewState==="retry"?"Please upload a clearer headshot and ID photo. You can do this when you’re ready.":"Verify your age to explore matches. You can add photos first.":member?.profile?.visibility==="discovery"?"Start nearby or explore further.":"You can browse privately."}</p>
    <button type="button" className="member-primary" onClick={()=>isFirstProfile?navigate("profile","details"):!canMatch?navigate("profile",reviewState==="pending"?"details":"age"):navigate("discover")}>{isFirstProfile?"Set up profile":!canMatch?reviewState==="pending"?"Continue with profile":"Verify your age":"Explore matches"}</button>
    {canMatch&&!isFirstProfile&&member?.profile?.visibility==="hidden"&&!!member?.intents?.length&&!needsTelegram?<button type="button" className="member-secondary" disabled={busy} onClick={()=>void enableDiscovery()}>Show my profile in Discover</button>:canMatch&&!isFirstProfile&&(member?.profile?.visibility!=="discovery"||!member?.intents?.length||needsTelegram)&&<button className="member-secondary" type="button" onClick={()=>{if(needsTelegram)navigate("profile","telegram");else{navigate("profile","details");setEditStep(2)}}}>{needsTelegram?"Link Telegram to be found":"Edit matching preferences"}</button>}
   </div>}
   {!canMatch&&!showFounderEntry&&<><a className="member-secondary" href="/crown#join-crown">Enter Crown</a>{!isFirstProfile&&<button type="button" className="member-secondary" onClick={()=>openProfileSection("media")}>Add photos &amp; videos</button>}</>}
   {standalone&&<details><summary>Invite friends</summary><MemberInvites/></details>}
  </section>}
  {standalone&&crownJourney&&tab==="profile"&&<a href="/crown#join-crown" className="app-back-link">Return to Crown</a>}
  {tab!=="home"&&!(crownJourney&&tab==="profile")&&<button className="app-back-link" type="button" onClick={()=>tab==="profile"&&["notifications","privacy","support","telegram","install"].includes(profileSection)?openProfileSection("account"):navigate("home")}>{tab==="profile"&&["notifications","privacy","support","telegram","install"].includes(profileSection)?"Back to Account":"Back to Home"}</button>}


  {tab==="profile"&&!crownJourney&&!(isFirstProfile&&profileSection==="details")&&["details","availability","media","account"].includes(profileSection)&&<nav className="member-profile-sections" aria-label="Profile sections">
   {profileSections.map(section=><button type="button" className="member-secondary" key={section.id} aria-current={profileSection===section.id||section.id==="details"&&profileSection==="age"||section.id==="account"&&["notifications","privacy","support","telegram","install"].includes(profileSection)?"page":undefined} onClick={()=>openProfileSection(section.id)}>{section.label}</button>)}
  </nav>}
  {tab==="profile"&&profileSection==="details"&&<section className={"member-panel experience-enter"+(isFirstProfile?" member-setup-screen":"")}><div className="member-panel-head"><h2 id="member-profile-title" tabIndex={-1}>{isFirstProfile?"Set up your profile":"Your profile"}</h2>{!isFirstProfile&&<span className="member-verification">{member?.ageAssurance==="passed"?"Age verified":reviewState==="pending"?"Review pending":"Age verification needed"}</span>}</div>
  {member?.matchmakingReviewPending&&<p role="status">Your profile can be edited while matchmaking clearance is under review.</p>}
  {!isFirstProfile&&<p className="member-note">{ageVerified?"You choose whether your profile is discoverable.":"Your profile stays private until you verify your age and choose to be discoverable."}</p>}
  {!canMatch&&!isFirstProfile&&<button type="button" className="member-secondary" onClick={()=>openProfileSection("age")}>{reviewState==="pending"?"Check review status":"Verify your age"}</button>}
  {!isFirstProfile&&<DirectoryPhoto key={member?.id} init={init}/>}
  {reviewState==="pending"&&!canMatch&&needsTelegram&&<button type="button" className="member-primary" onClick={()=>openProfileSection("telegram")}>Link Telegram</button>}
  {isFirstProfile?<form className="member-form quick-profile" onSubmit={advanceSetup}>
   <p className="member-note">Add a photo whenever you’re ready.</p>
   <label>Display name<input id="profile-setup-name" value={name} maxLength={40} minLength={2} required onChange={e=>setName(e.target.value)} placeholder="First name or nickname" autoComplete="nickname"/></label>
   <label>Age in years<input id="profile-setup-age" inputMode="numeric" type="number" required min={18} max={99} value={age} onChange={e=>setAge(e.target.value)}/></label>
   <label>Gender<select id="profile-setup-gender" required value={gender} onChange={e=>setGender(e.target.value)}><option value="">Choose one</option><option value="female">Woman</option><option value="male">Man</option><option value="nonbinary">Nonbinary</option><option value="prefer_not_to_say">Prefer not to say</option></select></label>
   <label>Town or city<input id="profile-setup-city" required minLength={2} maxLength={60} value={city} onChange={e=>setCity(e.target.value)} placeholder="e.g. Lagos" autoComplete="address-level2"/></label>
   <details><summary>Add a bio (optional)</summary><label>About you<textarea value={bio} maxLength={400} onChange={e=>setBio(e.target.value)}/></label></details>
   <label>Looking for<select value={intentIds[0]||""} onChange={e=>setIntentIds(e.target.value?[e.target.value]:[])}><option value="">Choose later</option>{GROUPS.map(g=><optgroup key={g.id} label={g.label}>{INTENTS.filter(i=>i.group===g.id).map(i=><option key={i.id} value={i.id}>{i.label}</option>)}</optgroup>)}</select></label>
   {discoveryChoice}
   {setupIssue&&<p role="alert">{setupIssue}</p>}
   {!online&&<p>Reconnect to save. Your draft is still here.</p>}
   {setupUnknown?<button type="button" className="member-primary" disabled={busy||!online} onClick={()=>void confirmSetupSave()}>Check saved profile</button>:<button className="member-primary" disabled={busy||!online}>{busy?"Saving…":"Save profile"}</button>}
   <button type="button" className="member-secondary" onClick={()=>openProfileSection("support")}>Get help</button>
  </form>:<form onSubmit={submit} className="member-form task-form">
   <TaskProgress current={editStep+1} total={4} label="Edit profile progress"/>
   <TaskHeading stage={editStep} id="edit-profile-question">{["Your name and age","Where are you based?","Connection preferences","Visibility and save"][editStep]}</TaskHeading>
   <div className="task-fields" key={editStep}>
    {editStep===0&&<><label>Display name<input required minLength={2} maxLength={40} value={name} onChange={e=>setName(e.target.value)} autoComplete="nickname"/></label><label>Age<input required type="number" min={18} max={99} value={age} onChange={e=>setAge(e.target.value)}/></label><label>Gender<select value={gender} onChange={e=>setGender(e.target.value)}><option value="">Select</option><option value="female">Woman</option><option value="male">Man</option><option value="nonbinary">Nonbinary</option><option value="prefer_not_to_say">Prefer not to say</option></select></label><label>About you (optional)<textarea value={bio} onChange={e=>setBio(e.target.value)} maxLength={400}/></label></>}
    {editStep===1&&<><LocationFields state={stateRegion} lga={localGovernment} onState={value=>{setStateRegion(value);setLocalGovernment("");}} onLga={setLocalGovernment}/><label>Town or city (optional)<input value={city} maxLength={60} onChange={e=>setCity(e.target.value)}/></label><details className="member-location-options" open={area?true:undefined}><summary>Add a neighbourhood or area (optional)</summary><label>Neighborhood or area (optional)<input value={area} maxLength={60} onChange={e=>setArea(e.target.value)} placeholder="e.g. Ikeja, not a street address"/></label></details></>}
    {editStep===2&&<><div className="member-group-tabs" aria-label="Connection preference categories">{GROUPS.map(g=><button type="button" aria-pressed={group===g.id} className={group===g.id?"active":""} onClick={()=>setGroup(g.id)} key={g.id}>{g.label}</button>)}</div><p className="member-note">Choose as many interests as you like. {intentIds.length} of {INTENTS.length} selected.</p><div className="member-options">{INTENTS.filter(i=>i.group===group).map(i=><label key={i.id}><input type="checkbox" checked={intentIds.includes(i.id)} onChange={e=>{setEditIssue("");setIntentIds(old=>e.target.checked?[...old,i.id]:old.filter(x=>x!==i.id));}}/><span>{i.label}</span></label>)}</div></>}
    {editStep===3&&<><p className="member-note">Review: {name}, {age} · {city||stateRegion}</p>{discoveryChoice}{standalone&&approvedAgent&&!crownJourney&&<a className="member-secondary" href={agentEntryHref}>Open agent dashboard instead</a>}</>}
   </div>
   {editIssue&&<p className="member-alert" role="alert">{editIssue}</p>}
   <div className="task-actions">{editStep>0&&!editSavedUnconfirmed&&<button type="button" className="member-secondary" disabled={busy} onClick={()=>{setEditIssue("");setEditStep(n=>n-1);}}>Back</button>}{editSavedUnconfirmed?<button type="button" className="member-primary" disabled={busy||!online} onClick={()=>void checkEditedProfile()}>Check saved profile</button>:<button className="member-primary" disabled={busy||editStep===3&&!online} type="submit">{editStep<3?"Continue":busy?"Saving…":"Save profile"}</button>}</div></form>}
  </section>}
  {tab==="profile"&&profileSection==="age"&&<section className="member-panel member-profile-subview task-surface"><h2 id="profile-section-heading" tabIndex={-1}>Age verification</h2>
   {canMatch?<div className="app-centered-task member-verified-state"><div className="member-static-check" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m5 12 4 4L19 6"/></svg></div><h3>{showFounderEntry?"No further age check required":ageConfirmedHere?"Verification result":"Age verification complete"}</h3>{crownJourney?<><p>Your age check is complete.</p><a className="member-primary" href="/crown#join-crown">Continue Crown</a></>:<><p>You can discover other verified adults.</p><button type="button" className="member-primary" onClick={()=>navigate("discover")}>Open Discover</button><button type="button" className="member-secondary" onClick={()=>openProfileSection("details")}>Continue profile</button></>}</div>:<><AgeAssurance linked={!needsTelegram} key={member?.id} init={init} age={member?.profile?.age_years??0} onVerified={refreshAfterAgeCheck} onContinue={()=>navigate("profile","details")} onSubmitted={()=>{setReviewState("pending");navigate("profile","details");setStatus("Both photos received. Continue setting up your profile while we review them.")}}/>{reviewOptions}{standalone&&!crownJourney&&<a className="app-back-link" href={agentEntryHref}>{agentEntryLabel}</a>}</>}
  </section>}
  {tab==="profile"&&profileSection==="availability"&&<section className="member-panel member-profile-subview" aria-labelledby="profile-section-heading"><h2 id="profile-section-heading" tabIndex={-1}>Availability</h2>
  {availability?<div className="member-availability-body member-availability-focus"><div className="availability-state-mark" aria-hidden="true"><span className={availability.available?"is-available":""}/></div><div><h3>{availability.available?"Available for introductions.":"Not available for introductions."}</h3><p>Your visible profile stays available until you pause or hide it.</p></div><button type="button" className="member-primary" disabled={busy||!online||(!availability.available&&(!canDiscover||needsTelegram||!member?.intents?.length||member?.profile?.visibility!=="discovery"))} onClick={()=>void updateAvailability(availability.available?"pause":"start")}>{availability.available?"Pause availability":"I’m available"}</button>
   {!availability.available&&needsTelegram?<p className="member-note">Link Telegram before turning on availability. <button type="button" onClick={()=>openProfileSection("telegram")}>Link Telegram</button></p>:!availability.available&&(!canMatch||!member?.intents?.length||member?.profile?.visibility!=="discovery")&&<button type="button" className="member-secondary" onClick={()=>{if(!canMatch)openProfileSection("age");else{openProfileSection("details");if(!isFirstProfile)setEditStep(2)}}}>{!canMatch?"Check age status":isFirstProfile?"Set up profile":"Edit matching preferences"}</button>}
  </div>:!online?<Notice kind="info" title="You’re offline." detail="Reconnect to check your availability."/>:
   availabilityCheck.state==="loading"?<Notice kind="loading" title="Checking your availability…"/>:
   <Notice kind="error" title="Couldn’t check your availability." onRetry={()=>setAvailabilityCheck(check=>({...check,probe:check.probe+1}))}/>}
  </section>}
  {tab==="profile"&&profileSection==="account"&&<section className="member-panel member-account member-profile-subview task-surface" aria-labelledby="profile-section-heading"><h2 id="profile-section-heading" tabIndex={-1}>Account</h2>
   {(approvedAgent||showFounderEntry)&&<AgentShortcuts/>}
   <nav className="task-menu" aria-label="Account tools">
    <button type="button" onClick={()=>openProfileSection("age")}>Age verification</button>
    <button type="button" onClick={()=>openProfileSection("notifications")}>Notifications</button>
    <button type="button" onClick={()=>openProfileSection("privacy")}>Privacy and blocked accounts</button>
    {(member?.telegramOnboarding||(standalone&&emailWeb.signedIn)||!!init&&web.enabled)&&<button type="button" onClick={()=>openProfileSection("telegram")}>Telegram account</button>}
    {standalone&&agencyEnabled&&!approvedAgent&&!showFounderEntry&&<a href="/app/credits?from=profile">{member?.directConnections?"Agents":"Credits and agents"}</a>}
    <button type="button" onClick={()=>openProfileSection("support")}>Help and support</button>
    {standalone&&<button type="button" onClick={()=>openProfileSection("install")}>Install Emorva</button>}
   </nav>
   {!init&&(web.signedIn||emailWeb.signedIn)&&<button type="button" className="member-secondary" disabled={signingOut} aria-busy={signingOut} onClick={async()=>{
    setSigningOut(true);
    try{await (web.signedIn?telegramWeb("logout"):emailAction("logout"));location.reload();}
    catch{setSigningOut(false);setStatus("Couldn’t sign out. Check your connection and try again.");}
   }}>{signingOut?"Signing out…":"Sign out"}</button>}
  </section>}
  {tab==="profile"&&profileSection==="notifications"&&<section className="member-panel task-surface"><h2 id="profile-section-heading" tabIndex={-1}>Notifications</h2>{standalone&&<BrowserAlerts/>}<Updates init={init}/><NotificationPreference init={init}/>{standalone&&emailWeb.signedIn&&<button className="member-secondary" type="button" onClick={()=>openProfileSection("telegram")}>Manage Telegram account</button>}</section>}
  {tab==="profile"&&profileSection==="privacy"&&<section className="member-panel task-surface" id="private-details"><h2 id="profile-section-heading" tabIndex={-1}>Privacy and blocked accounts</h2>{blocking.managed&&<BlockingSettings items={blocking.items} headers={authHeaders(init)} reporting={reportsEnabled} onChange={()=>void refreshBlocks()}/>} {standalone&&canMatch&&<PrivateContactSettings/>}{standalone&&<><SignupProvenancePrivacy/><AgentRosterConsent/></>}<nav className="task-menu" aria-label="Privacy and safety"><a href="/privacy">Privacy policy</a><a href="/safety">Safety</a></nav></section>}
  {tab==="profile"&&profileSection==="support"&&<section className="member-panel task-surface"><h2 id="profile-section-heading" tabIndex={-1}>Help and support</h2><MemberSupport init={init}/><nav className="task-menu" aria-label="Help and legal"><a href="/safety">Safety and support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav></section>}
  {tab==="profile"&&profileSection==="telegram"&&<section className="member-panel task-surface">
   <h2 id="profile-section-heading" tabIndex={-1}>{member?.telegramOnboarding?"Telegram setup":"Telegram account"}</h2>
   {member?.telegramOnboarding&&<ol aria-label="Telegram setup progress">
    <li aria-current={needsTelegram?"step":undefined}>{needsTelegram?"Link your Telegram account (one time)":"Telegram linked"}</li>
    <li aria-current={!needsTelegram?"step":undefined}>Add the photos you want to share. Videos are optional.</li>
   </ol>}
   {member?.telegramOnboarding&&!needsTelegram?<><p role="status">Telegram is linked.</p><button className="member-primary" type="button" onClick={()=>openProfileSection("media")}>Continue to photos &amp; videos</button><button className="member-secondary" type="button" onClick={()=>openProfileSection("notifications")}>Telegram updates</button></>:
    <>{standalone&&emailWeb.signedIn&&<><TelegramAccountLinkSettings onLinked={needsTelegram?finishTelegram:undefined}/>{!needsTelegram&&<button className="member-secondary" type="button" onClick={()=>openProfileSection("notifications")}>Telegram updates</button>}</>}{!!init&&web.enabled&&<><p className="member-note">Open a secure website sign-in link to continue in your browser.</p><OpenWebsite init={init} onboardingCode={agentOnboardingToken(location.search)}/></>}{!(standalone&&emailWeb.signedIn||!!init&&web.enabled)&&<Notice kind="locked" title="Telegram linking is unavailable for this session."/>}</>}
  </section>}
  {tab==="profile"&&profileSection==="install"&&<section className="member-panel task-surface"><h2 id="profile-section-heading" tabIndex={-1}>Install Emorva</h2><p>Open Emorva from your home screen. Installation is optional.</p><InstallEmorva/></section>}
  {tab==="profile"&&profileSection==="media"&&<section className="member-panel member-profile-subview" id="profile-media" aria-labelledby="profile-section-heading">
  <h2 id="profile-section-heading" tabIndex={-1}>Photos &amp; videos</h2>
  {isFirstProfile&&<button type="button" className="member-primary" onClick={()=>navigate("profile","details")}>Save your details to add a profile photo</button>}
  {!isFirstProfile&&<DirectoryPhoto key={member?.id} init={init}/>}
  {needsTelegram?<Notice kind="locked" title="Private album" detail="Link Telegram for album photos and videos." onRetry={()=>openProfileSection("telegram")} retryLabel="Link Telegram"/>:<>
  {standalone&&<DiscoveryPhoto/>}
  {member?.telegramAlbumEnabled&&<section aria-label="Telegram profile album">
   <TelegramAlbum init={init} introExchange={member.introExchangeAvailable} eligible={canMatch} onLink={()=>openProfileSection("telegram")} onAge={()=>openProfileSection("age")}/>
   <button type="button" className="member-secondary" onClick={()=>openProfileSection("notifications")}>Telegram updates</button>
  </section>}
  {standalone&&!member?.telegramAlbumEnabled&&<PrivateProfileMedia/>}
  {!standalone&&!member?.telegramAlbumEnabled&&<Notice kind="info" title="Manage private media in your browser." detail="Sign in on the Emorva website to open your private album."/>}
  </>}
  </section>}
  {tab==="discover"&&<section className="member-panel experience-enter"><h2 className="member-screen-title">Discover</h2>{!canMatch&&<div className="app-centered-task"><div className="app-system-art"><StateGlyph kind="locked"/></div><h3>One step to Discover</h3><p>{reviewState==="pending"?"Your photos are under review.":"Verify your age to search and appear in Discover."}</p><button type="button" className="member-primary" onClick={()=>navigate("profile","age")}>{reviewState==="pending"?"Review status":"Verify your age"}</button><button type="button" className="member-secondary" onClick={()=>navigate("profile","media")}>Continue with photos</button>{reviewOptions}</div>}
   {canMatch&&member?.directConnections&&<details className="member-next-card"><summary>Browse everyone</summary>
   <div className="member-form"><p>Browse visible profiles. Use a connection search below to request an introduction.</p>
   <LocationFields search state={searchStateRegion} lga={searchLga} onState={v=>{setSearchStateRegion(v);setSearchLga("");setBrowseList(null)}} onLga={v=>{setSearchLga(v);setBrowseList(null)}}/>
   <label>Town or city (optional)<input value={searchCity} maxLength={60} onChange={e=>{setSearchCity(e.target.value);setBrowseList(null)}}/></label>
   <button className="member-primary" type="button" disabled={browseBusy} onClick={()=>void browseProfiles()}>{browseBusy?"Searching…":"Show profiles"}</button>
   {browseError&&<p role="alert">{browseError}</p>}
   {browseList&&!browseList.profiles.length&&<p>No visible profiles here yet. Try a wider area.</p>}
   {browseList?.profiles.map((x,i)=><article key={i}><strong>{x.name}, {x.age}</strong> · {x.city}</article>)}
   {browseList&&browseList.offset>0&&<button type="button" disabled={browseBusy} onClick={()=>void browseProfiles(browseList.offset-12)}>Previous</button>}
   {browseList?.more&&<button type="button" disabled={browseBusy} onClick={()=>void browseProfiles(browseList.offset+12)}>Next</button>}</div></details>}
   {canMatch&&member?.agentNetwork&&member.agentNetworkAssignment!=="active"&&<div className="app-centered-task"><div className="app-system-art"><StateGlyph kind="locked"/></div><h3>{member.agentNetworkAssignment==="unassigned"?"Choose your agent":"Your agent network is temporarily unavailable"}</h3><p>{member.agentNetworkAssignment==="unassigned"?"Your chosen approved agent becomes your original network. It cannot be changed by using a different invitation link.":"Your original agent assignment is protected. Contact support to restore access."}</p>{member.agentNetworkAssignment==="unassigned"&&<a className="member-primary" href="/app/credits?from=discover#your-wallet">Choose an agent</a>}</div>}
   {canDiscover&&invite&&searchEditing&&<div className="member-next-card"><h3>It’s mutual</h3>{inviteNote&&<p role="status">{inviteNote}</p>}<button type="button" className="member-primary" disabled={busy} onClick={()=>void openMutual()}>{outside?"Continue across networks":"View introduction"}</button></div>}
   {canDiscover&&searchEditing&&<form className="member-form task-form" onSubmit={search} aria-busy={busy}>
    <TaskProgress current={searchStep+1} total={3} label="Search preferences progress"/>
    <TaskHeading stage={searchStep} id="discover-search-question">{["What are you looking for?","Where would you like to meet?","Choose an age range"][searchStep]}</TaskHeading>
    <div className="task-fields" key={searchStep}>
     {searchStep===0&&<><label>Connection type<select value={targetIntent} onChange={e=>setTargetIntent(e.target.value)}>{GROUPS.map(g=><optgroup key={g.id} label={g.label}>{INTENTS.filter(i=>i.group===g.id).map(i=><option key={i.id} value={i.id}>{i.label}</option>)}</optgroup>)}</select></label><label>Who would you like to meet?<select value={searchGender} onChange={e=>setSearchGender(e.target.value)}><option value="any">Anyone</option><option value="female">Women</option><option value="male">Men</option><option value="nonbinary">Nonbinary people</option></select></label><label><span id="discover-search-pool-label">Where to search</span><select aria-labelledby="discover-search-pool-label" value={searchPool} onChange={e=>{setSearchPool(e.target.value as SearchPool);setCrossNetworkConsent(false);setSearchDraftError("");}}><option value="own_agent">My agent</option>{member?.agentNetwork?<option value="cross_agent">Outside my agent network</option>:<option value="explore">Explore · Wider pool</option>}</select></label><p className="member-note">{searchPool==="own_agent"?"Only people with the same approved agent.":searchPool==="cross_agent"?"Search other approved agent networks. Browsing is free.":"Search a wider pool in your chosen location."}</p>{member?.agentNetwork&&searchPool==="cross_agent"&&<label><input type="checkbox" checked={crossNetworkConsent} onChange={e=>setCrossNetworkConsent(e.target.checked)}/><span>{member.founderFreeConnections?"I understand that other members pay ₦2,000 extra for an outside-network connection; my complimentary entitlement still applies.":"I understand that an outside-network connection costs ₦2,000 extra, only after mutual consent and checkout. Searching is free."}</span></label>}</>}
     {searchStep===1&&<><LocationFields search state={searchStateRegion} lga={searchLga} onState={value=>{setSearchStateRegion(value);setSearchLga("");}} onLga={setSearchLga}/>
   <label>Town or city (optional)<input value={searchCity} onChange={e=>setSearchCity(e.target.value)} maxLength={60}/></label><details className="member-location-options"><summary>Add a neighbourhood or area (optional)</summary><label>Neighborhood or area (optional)<input value={searchArea} onChange={e=>setSearchArea(e.target.value)} maxLength={60}/></label></details></>}
     {searchStep===2&&<><div className="member-two"><label>Age from<input type="number" min={18} max={99} value={minAge} onChange={e=>setMinAge(Number(e.target.value))}/></label><label>Age to<input type="number" min={18} max={99} value={maxAge} onChange={e=>setMaxAge(Number(e.target.value))}/></label></div>{member?.directConnections?<p className="member-note">Browsing is free. A connection is completed only after mutual consent and the fee is confirmed.</p>:<p className="member-note">Search credits: <strong>{founderUnlimited?"Unlimited":credit}</strong>. {founderUnlimited?"You have unlimited searches.":"A search uses 5 free credits only if it finds matches. No payment is due when you search."}</p>}</>}
    </div>
    {searchDraftError&&<Notice kind="validation" title={searchDraftError}/>}
    <div className="task-actions">{searchStep>0&&<button type="button" className="member-secondary" onClick={()=>{setSearchStep(searchStep-1);setSearchDraftError("");}}>Back</button>}<button className="member-primary" disabled={busy||searchStep===2&&!online}>{searchStep<2?"Continue":"Find compatible people"}</button></div>
    {results.length>0&&<button type="button" className="member-secondary" onClick={()=>{setSearchEditing(false);setSearchDraftError("");}}>Return to search results</button>}
   </form>}
   {canDiscover&&!searchEditing&&searchState!=="loading"&&<button className="member-secondary" type="button" onClick={()=>{setSearchEditing(true);setSearchStep(0);setSearchDraftError("");}}>Edit search preferences</button>}

   {canDiscover&&!searchEditing&&searchState==="ready"&&!results.length&&<><Notice kind="no-results" title="No matching profiles yet" detail={resultPool==="own_agent"?(member?.agentNetwork?"You can opt in to search outside your agent network.":"Try Explore to search a wider pool."):"Try a wider age range or leave location open."}/>{member?.profile?.visibility!=="discovery"&&<button type="button" className="member-secondary" onClick={()=>{if(needsTelegram)navigate("profile","telegram");else{navigate("profile","details");setEditStep(2)}}}>{needsTelegram?"Link Telegram to be found":"Edit matching preferences"}</button>}</>}
   {canDiscover&&!searchEditing&&searchState==="error"&&<><FailureNotice error={searchFailure}/>{!(searchFailure instanceof ExperienceError&&searchFailure.kind==="validation")&&<p className="member-note">No search was repeated automatically. {member?.directConnections?"Check your internet connection before trying again.":"Check your connection and credit balance before trying again."}</p>}</>}
   {canDiscover&&!searchEditing&&result&&<section className="member-results member-spotlight" aria-label="Search results">
    <article key={result.id} aria-labelledby="discover-result-title">
     <p className="member-kicker">PROFILE {shownResultIndex+1} OF {results.length}</p>{member?.agentNetwork&&resultPool==="cross_agent"&&<p className="member-note">{member.founderFreeConnections?"Outside your agent network · complimentary connection":"Outside your agent network · ₦2,000 extra on a completed connection"}</p>}
     {result.photoUrl&&result.photoUrl.startsWith("/api/discovery-photo?")&&<img className="member-discovery-photo" src={result.photoUrl} alt={result.name+"’s Discover photo"} referrerPolicy="no-referrer" decoding="async"/>}
     <h3 id="discover-result-title" tabIndex={-1}>{result.name}, {result.age}</h3>
     <p>{[result.city,result.identityStatus==="verified"?"Identity verified":"Identity not verified"].filter(Boolean).join(" · ")}</p>{result.bio&&<p>{result.bio}</p>}
     {needsTelegram?<button type="button" className="member-primary" onClick={()=>navigate("profile","telegram")}>Link Telegram to connect</button>:sentInterest.includes(result.id+"|"+resultIntent)?<p className="member-result-status">Interest sent</p>:member?.introExchangeAvailable?
      <IntroSharingConsent key={member.id+"|"+result.id+"|"+resultIntent} reply={false} allowMedia={member.telegramAlbumEnabled===true} disabled={!canMatch||busy||!online} onShare={permission=>requestIntro(result,permission)}/>:
      <>{member?.telegramAlbumEnabled&&<p className="member-note">Your selected Telegram album can be shared only after you both agree and payment is complete.</p>}<button type="button" className="member-primary" disabled={!canMatch||busy||!online} onClick={()=>void requestIntro(result)}>Show interest</button></>}
     {reportsEnabled&&<ReportProfile memberId={result.id} headers={authHeaders(init)}/>} {blocking.enabled&&<BlockMember target={{memberId:result.id}} headers={authHeaders(init)} onConfirmed={()=>onBlocked(result.id)}/>}
    </article>
    {results.length>1&&<nav className="member-result-pager" aria-label="Search profiles">
     <button type="button" className="member-secondary" disabled={busy||shownResultIndex===0} onClick={()=>goToResult(shownResultIndex-1)}>Previous profile</button>
     <button type="button" className="member-secondary" disabled={busy||shownResultIndex>=results.length-1} onClick={()=>goToResult(shownResultIndex+1)}>Next profile</button>
    </nav>}
   </section>}
  </section>}
  {tab==="requests"&&<section className="member-panel experience-enter"><div className="member-panel-head"><h2>Requests</h2>{canMatch&&<button type="button" className="member-secondary" disabled={busy||!online||requestStateStatus==="loading"} onClick={()=>void loadRequests()}>Refresh requests</button>}</div>
   {!canMatch?<div className="app-centered-task"><div className="app-system-art"><StateGlyph kind="locked"/></div><h3>Age verification</h3><p>Verify your age to exchange requests.</p><button className="member-primary" type="button" onClick={()=>navigate("profile","age")}>Verify your age</button>{reviewOptions}</div>:requestStateStatus==="loading"?<Notice kind={online?"loading":"offline"} title={online?"Loading requests…":"Reconnect to load requests."}/>:requestStateStatus==="error"?<FailureNotice error={requestFailure} onRetry={()=>void loadRequests()} disabled={!online}/>:selectedRequest?<div className="member-request-focus">
    {requests.length>1&&<label className="member-request-picker">Choose a request
     <select value={selectedRequest.id} onChange={event=>chooseRequest(event.target.value)}>
      {requests.map((item,index)=>{
       const isExpired=timedRequestStates.includes(item.state)&&!(requestExpiresAt(item.expires_at)>requestTime);
       const title=INTENTS.find(intent=>intent.id===item.intent_id)?.label||item.intent_id;
       return <option key={item.id} value={item.id}>{index+1}. {title} · {item.direction==="received"?"Received":"Sent"} · {isExpired?"Expired":requestState[item.state]??"In progress"}</option>;
      })}
     </select>
    </label>}
    {[selectedRequest].map(request=>{
    const incoming=request.direction==="received";
    const expired=timedRequestStates.includes(request.state)&&!(requestExpiresAt(request.expires_at)>requestTime);
    const completed=request.state==="completed";
    const accepted=!expired&&["both_accepted","pending_payment"].includes(request.state);
    const checkout=request.websiteCheckout&&standalone&&online&&(request.state==="pending_payment"&&!expired||completed);
    const showBuildWave=!incoming&&standalone&&online&&request.websiteCheckout&&
      request.buildWaveCheckout&&(request.buildWaveReserved||checkout&&!completed);
    const withdraw=!expired&&(accepted||!incoming&&request.state==="requested");
    return <article className="member-request" key={request.id} id={"connection-"+request.id} aria-labelledby={"connection-title-"+request.id} tabIndex={-1}>
     <strong id={"connection-title-"+request.id}>{INTENTS.find(intent=>intent.id===request.intent_id)?.label||request.intent_id}</strong>
     <span>{incoming?"Received":"Sent"} · {expired?"Expired":requestState[request.state]??"In progress"}</span>
     {!expired&&request.introExchange&&["requested","both_accepted","pending_payment"].includes(request.state)&&<IntroExchange id={request.id} init={init} state={request.state} online={online} onConfirmed={()=>loadRequests(false)}/>}
     {!expired&&incoming&&request.state==="requested"&&<div>
      {request.introExchange&&needsTelegram?<button type="button" className="member-primary" onClick={()=>navigate("profile","telegram")}>Link Telegram to accept</button>:request.introExchange?<IntroSharingConsent key={(member?.id||"")+"|"+request.id} reply allowMedia={member?.telegramAlbumEnabled===true} disabled={busy||!online} onShare={permission=>decideIntro(request.id,"accept",permission)}/>:
       <>{request.websiteCheckout&&member?.telegramAlbumEnabled&&<p className="member-note">Accepting won't send any photos or videos. Your selected album can be shared after payment.</p>}<button type="button" className="member-primary" disabled={busy||!online} onClick={()=>void decideIntro(request.id,"accept")}>Accept interest</button></>}{" "}
      <button type="button" disabled={busy||!online} onClick={()=>void decideIntro(request.id,"decline")}>Decline</button>
     </div>}
     {withdraw&&<button type="button" disabled={busy||!online} onClick={()=>void decideIntro(request.id,incoming?"withdraw":"cancel")}>Withdraw interest</button>}
     {!standalone&&accepted&&<p className="member-note">{request.introExchange?"Any payment and contact sharing happens on the Emorva website.":"You both agreed. No charge was made. Your album stays private until the connection is settled."}</p>}
     {(checkout||showBuildWave)&&<div className="member-request-flow">
      {checkout&&request.introExchange&&<><WebsiteIntroductionContacts key={request.state} connectionId={request.id} completed={completed}/>{!completed&&<p className="member-note">Both people must save the contact details they want to share before {request.founderFreeConnection?"completing the connection":"payment"}.</p>}</>}
      {showBuildWave&&<BuildWaveIntroCheckout key={request.id} id={request.id} direct={request.directCheckout} completed={completed} onChanged={()=>loadRequests(false)}/>}
      {checkout&&request.founderFreeConnection&&!incoming&&!completed&&<FounderFreeConnection id={request.id} onCompleted={()=>loadRequests(false)}/>}
      {checkout&&!member?.directConnections&&!request.directCheckout&&!request.founderFreeConnection&&!request.buildWaveReserved&&(!incoming||request.checkoutMode==="two_payer")&&(checkoutAvailable||completed)&&<WebsiteCheckout connectionId={request.id} completed={completed} onSettled={()=>void loadRequests(false)}/>}
      {!checkoutAvailable&&!completed&&!request.buildWaveCheckout&&!request.founderFreeConnection&&<p className="member-note">You both expressed interest. Paid connections aren’t open yet.</p>}
      {!request.introExchange&&<WebsiteContactConsent key={request.state} connectionId={request.id}/>}
     </div>}
     {standalone&&online&&completed&&request.websiteCheckout&&<IntroductionMedia connectionId={request.id}/>}
     {reportsEnabled&&<ReportProfile connectionId={request.id} headers={authHeaders(init)}/>}
     {blocking.enabled&&<BlockMember target={{connectionId:request.id}} headers={authHeaders(init)} onConfirmed={()=>onBlocked(undefined,request.id)}/>}
    </article>;
   })}</div>:<div className="app-centered-task"><div className="app-system-art"><StateGlyph kind="empty"/></div><h3>No introductions yet</h3><p>When someone responds or sends you a request, you’ll see it here.</p><button className="member-primary" type="button" onClick={()=>navigate("discover")}>Open Discover</button></div>}
   </section>}
  </div></>}

  {entryScreen&&!signedIn&&web.checked&&emailWeb.checked&&<div className="member-install-region"><InstallEmorva/></div>}
 </>;
 return <main className={"member-app"+(entryScreen?" app-access-screen":" member-app-signed")+(opening?" app-opening-screen":welcome?" app-welcome-screen":"")}><Ambient/>{entryScreen?<><div className="app-access-stage">{content}</div>{!opening&&<AccessDock/>}</>:content}
 {!entryScreen&&busy&&<PendingMoment title={tab==="discover"&&searchState==="loading"?"Looking for compatible profiles…":tab==="profile"&&profileSection==="details"?"Saving your profile…":"Working on your request…"}/>}
 {!entryScreen&&!busy&&memberCompletion?.view===tab&&<CompletionDialog title={memberCompletion.title} detail={memberCompletion.detail} onDismiss={()=>setMemberCompletion(null)}/>}
 {!entryScreen&&!busy&&tab==="profile"&&profileSection==="age"&&canMatch&&ageConfirmedHere&&<CompletionDialog title="Age verification complete" detail={crownJourney?"Your 18+ check passed. Continue your contest entry.":"Your 18+ check passed. You can discover other verified adults."} primary={crownJourney?{label:"Continue Crown",href:"/crown#join-crown"}:{label:"Continue profile",run:()=>openProfileSection("details")}} secondary={crownJourney?undefined:standalone?{label:agentEntryLabel,href:agentEntryHref}:{label:"Open Discover",run:()=>navigate("discover")}} onDismiss={()=>setAgeConfirmedHere(false)}/>}
 {!entryScreen&&!busy&&tab==="profile"&&profileSection==="details"&&profileSaved&&<CompletionDialog title="Profile saved." detail={member?.profile?.visibility==="discovery"?"Discover is on. You can pause availability at any time.":"Only you and our team can see your profile."} primary={crownJourney?{label:"Continue Crown",href:"/crown#join-crown"}:!canMatch&&reviewState!=="pending"?{label:"Open age review",run:()=>openProfileSection("age")}:standalone&&approvedAgent?{label:"Open agent dashboard",href:agentEntryHref}:canMatch&&member?.profile?.visibility==="discovery"?{label:"Explore matches",run:()=>navigate("discover")}:{label:"Back to Home",run:()=>navigate("home")}} secondary={!canMatch&&reviewState!=="pending"?{label:"Do this later",run:()=>navigate("home")}:standalone&&approvedAgent&&!crownJourney?{label:"Back to Home",run:()=>navigate("home")}:{label:"Edit profile"}} onDismiss={()=>setProfileSaved(false)}/>}
 {!entryScreen&&!busy&&tab==="profile"&&profileSection==="availability"&&availabilityCompletion&&<CompletionDialog title={availabilityCompletion.available?"You’re available":"Availability paused"} detail={availabilityCompletion.available?"You’ll stay available until you pause or hide your profile.":"You won’t appear in availability searches."} onDismiss={()=>setAvailabilityCompletion(null)}/>}
 </main>;
}
