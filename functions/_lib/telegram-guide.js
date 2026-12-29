const origin="https://emorva.afrinethub.com.ng";
const support="https://t.me/EmorvaSupport";
const whatsapp=origin+"/api/whatsapp";
const buttons={
 crown:{text:"👑 Enter Crown free",url:origin+"/crown#join-crown"},
 vote:{text:"Vote in Crown",url:origin+"/crown#leaderboard"},
 match:{text:"Join matchmaking",url:origin+"/sign-in/email?mode=signup&return=%2Fapp"},
 whatsapp:{text:"Join WhatsApp group",url:whatsapp},
 login:{text:"Sign in",url:origin+"/sign-in/email?mode=login"},
 help:{text:"Get help",url:support}
};
const signup="1. Create an account and confirm your email.\n2. Choose Crown or matchmaking.\n3. Save your basic details, including your age.";
const privateReview="For age verification, open the private age-check form on Emorva, upload a clear selfie and an ID showing your age or date of birth, accept the consent and submit for review. The founder checks both photos privately; return to check your status. Never send documents to a group or bot.";
const instructions={
 crown:"👑 Enter Crown free\n"+signup+"\nWomen aged 18+ can add one public portrait and submit their entry. No matchmaking profile or Telegram link needed.\n\n"+privateReview+"\nYour entry stays private until verified and approved.",
 vote:"Vote in Crown\nChoose a contestant and quantity, enter your receipt email, confirm 18+ and accept the rules. Pay through Paystack. No signup or ID upload required. You can join Emorva after the votes count.",
 match:"💞 Matchmaking\n"+signup+"\nAdd your name, gender, location and interests. You can finish age verification later.\n\n"+privateReview,
 whatsapp:"WhatsApp\nTap below to open the current group invite. If there’s no active link, you’ll reach support. Joining is optional."
};
export function guide(input=""){
 const value=input.toLowerCase().trim().replace(/^\/start(?:@emorvabot)?\s+/,"").replace(/^\//,"").replace(/@emorvabot$/,"");
 const key=/^(?:join |enter )?(?:emorva )?crown$/.test(value)?"crown":/^(vote|voting|vote in crown)$/.test(value)?"vote":/^(match|matchmaking|dating|join matchmaking)$/.test(value)?"match":/^(whatsapp|whats app|whatsapp group|wa)$/.test(value)?"whatsapp":null;
 const text=(key?instructions[key]:"Welcome to Emorva · 18+\n\n"+signup+"\n\n👑 Crown: free entry for women aged 18+, one public portrait. Telegram linking is optional for Crown.\n🗳 Voting: pick a contestant; confirm 18+ and pay without signing in.\n💞 Matchmaking: add your details and interests.\n\n"+privateReview)+"\n\nUse /menu anytime.";
 const rows=key?[[buttons[key]],...(key==="match"?[[{text:"Explore connection types",callback_data:"back"}]]:[]),[{text:"All options",callback_data:"guide"},buttons.help]]:[[buttons.crown,buttons.vote],[buttons.match],[buttons.whatsapp],[buttons.login,buttons.help],[{text:"Explore connection types",callback_data:"back"}]];
 if(key==="match")rows.splice(1,0,[buttons.login]);
 return {text,reply_markup:{inline_keyboard:rows}};
}
export const channelGuide=`💜 Welcome to Emorva · 18+
New here? Here’s how to get started:

1. <a href="${buttons.match.url}">Create your account</a> and confirm your email.
2. Choose <a href="${buttons.crown.url}">Crown (free entry for ladies)</a> or <a href="${origin}/app">matchmaking</a>. Save your basic details and age.
3. Open age verification on Emorva. Upload a clear selfie and an ID showing your age or date of birth, accept the consent, and submit. The founder reviews both photos privately; check your status afterwards.

👑 Crown needs one public portrait. Telegram linking is optional for Crown. To <a href="${buttons.vote.url}">vote for a contestant</a>, confirm 18+ and pay without an account.

Already registered? <a href="${origin}/app">Continue where you stopped</a>. <a href="https://t.me/EmorvaBot?start=menu">Bot menu</a> · <a href="${support}">Support</a> · <a href="${whatsapp}">WhatsApp group</a>
Never post your ID or selfie in a group or chat.`;
export const onboardingUpdate=`Hey everyone 💜 If you had trouble signing up yesterday, please give Emorva another try. We’ve improved sign-in, Telegram linking and age verification. You can submit your verification privately and check your status.

💞 Looking to meet someone? <a href="${buttons.match.url}">Join matchmaking</a>.
👑 Ladies 18+: <a href="${buttons.crown.url}">Enter Emorva Crown free</a>. Want to support a contestant? <a href="${buttons.vote.url}">Vote here</a> with an 18+ declaration, no signup needed.

Already registered? <a href="${origin}/app">Continue where you stopped</a>.`;
