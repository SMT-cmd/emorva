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
const signup="Create an account and confirm your email. Enter your age when prompted.";
const privateReview="To verify your age, upload a clear selfie and an ID showing your age or date of birth on Emorva. Read the consent statement before submitting. Our review team checks both photos privately. Check your status in Emorva. Never send documents in chat.";
const instructions={
 crown:"👑 Enter Crown free\n"+signup+"\nWomen aged 18+ can add one public portrait and submit their entry. No matchmaking profile or Telegram link needed.\n\n"+privateReview+"\nYour entry stays private until verified and approved.",
 vote:"Vote in Crown\nChoose a contestant and the number of votes. Enter your email for the receipt, confirm you’re 18 or older, accept the rules and pay through Paystack. No signup or ID upload required.",
 match:"💞 Matchmaking\n"+signup+"\nAdd your name, gender, location and interests. You can continue setting up your profile while our team reviews your photos.\n\n"+privateReview,
 whatsapp:"WhatsApp\nTap below to open the current group invite. If there’s no active link, you’ll reach support. Joining is optional."
};
export function guide(input=""){
 const value=input.toLowerCase().trim().replace(/^\/start(?:@emorvabot)?\s+/,"").replace(/^\//,"").replace(/@emorvabot$/,"");
 const key=/^(?:join |enter )?(?:emorva )?crown$/.test(value)?"crown":/^(vote|voting|vote in crown)$/.test(value)?"vote":/^(match|matchmaking|dating|join matchmaking)$/.test(value)?"match":/^(whatsapp|whats app|whatsapp group|wa)$/.test(value)?"whatsapp":null;
 const text=(key?instructions[key]:"Welcome to Emorva · 18+\n\n💞 Matchmaking\n"+signup+" Add your interests and link Telegram.\n\n👑 Emorva Crown\nWomen aged 18+ can enter free with one public portrait. Telegram linking is optional for Crown.\n\n"+privateReview+"\n\n🗳 Voting\nChoose a contestant, confirm 18+ and pay without creating an account.")+"\n\nUse /menu to see all options.";
 const rows=key?[[buttons[key]],...(key==="match"?[[{text:"Explore connection types",callback_data:"back"}]]:[]),[{text:"All options",callback_data:"guide"},buttons.help]]:[[buttons.crown,buttons.vote],[buttons.match],[buttons.whatsapp],[buttons.login,buttons.help],[{text:"Explore connection types",callback_data:"back"}]];
 if(key==="match")rows.splice(1,0,[buttons.login]);
 return {text,reply_markup:{inline_keyboard:rows}};
}
export const channelGuide=`💜 <b>Welcome to Emorva · 18+</b>

💞 <a href="${buttons.match.url}">Join matchmaking</a>
Create your account, confirm your email and add your age, location and interests. Link Telegram and choose when to make your profile discoverable after approval.

👑 <a href="${buttons.crown.url}">Enter Emorva Crown free</a>
Women aged 18+ can enter with one public portrait. Telegram linking is optional for Crown.

<b>Private age verification</b>
Upload a clear selfie and an ID showing your age or date of birth through Emorva’s private form. Our review team checks both photos privately. You can continue setting up your profile during review. Never share documents in chat.

🗳 <a href="${buttons.vote.url}">Vote for a contestant</a>
Choose your votes, confirm 18+ and pay without creating an account or uploading ID.

<a href="${origin}/app">My account</a> · <a href="https://t.me/EmorvaBot?start=menu">Bot menu</a> · <a href="${support}">Support</a> · <a href="${whatsapp}">WhatsApp group</a>`;
export const onboardingUpdate=`💜 <b>Getting started with Emorva</b>

<a href="${buttons.match.url}">Join matchmaking</a> or <a href="${buttons.crown.url}">Enter Emorva Crown free</a>. Submit your age verification privately on Emorva. Our review team will check your photos. You can continue setting up your profile while you wait.

<a href="${buttons.vote.url}">Vote for a contestant</a> without signing up. Confirm you’re 18 or older and pay through Paystack.

<a href="${origin}/app">Continue setup</a> · <a href="${support}">Contact support</a>`;
