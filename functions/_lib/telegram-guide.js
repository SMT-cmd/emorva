const origin="https://emorva.afrinethub.com.ng";
const support="https://t.me/EmorvaSupport";
const whatsapp=support+"?text="+encodeURIComponent("Hello Emorva, please send me the official WhatsApp group invite.");
const buttons={
 crown:{text:"👑 Enter Crown free",url:origin+"/crown#join-crown"},
 vote:{text:"Vote in Crown",url:origin+"/crown#leaderboard"},
 match:{text:"Join matchmaking",url:origin+"/sign-in/email?mode=signup&return=%2Fapp"},
 whatsapp:{text:"Ask support for WhatsApp invite",url:whatsapp},
 login:{text:"Sign in",url:origin+"/sign-in/email?mode=login"},
 help:{text:"Get help",url:support}
};
const instructions={
 crown:"👑 Enter Crown free\nWomen aged 18+ can create an account, enter their age and upload one portrait. Complete the private age check before publication. No matchmaking profile needed.",
 vote:"Vote in Crown\nChoose a published contestant and how many votes you want. Sign in and complete your age check before paying on Emorva. If the list is empty, check back after the first approval.",
 match:"Matchmaking\nConfirm your email, then add your name, age, gender and location. A bio is optional. You can return later for the private age check.",
 whatsapp:"WhatsApp\nTap the invite request below, then send the prepared message to Emorva Support on Telegram. Joining the group is optional."
};
export function guide(input=""){
 const value=input.toLowerCase().trim().replace(/^\/start(?:@emorvabot)?\s+/,"").replace(/^\//,"").replace(/@emorvabot$/,"");
 const key=/^(?:join |enter )?(?:emorva )?crown$/.test(value)?"crown":/^(vote|voting|vote in crown)$/.test(value)?"vote":/^(match|matchmaking|dating|join matchmaking)$/.test(value)?"match":/^(whatsapp|whats app|whatsapp group|wa)$/.test(value)?"whatsapp":null;
 const text=(key?instructions[key]:"Welcome to Emorva · 18+\n\nOne account works for all three.\n\n👑 Enter Crown free\nWomen aged 18+ can add a portrait, then finish a private age check. No dating profile needed.\n\n🗳 Vote in Crown\nPick a contestant and vote count. Confirm your age before paying on Emorva.\n\n💞 Matchmaking\nConfirm your email and add basic details. You can finish verification later.\n\nWhatsApp is optional. Ask support for the group invite below.")+"\n\nUpload verification photos only on Emorva. Send /menu anytime.";
 const rows=key?[[buttons[key]],...(key==="match"?[[{text:"Explore connection types",callback_data:"back"}]]:[]),[{text:"All options",callback_data:"guide"},buttons.help]]:[[buttons.crown,buttons.vote],[buttons.match],[buttons.whatsapp],[buttons.login,buttons.help],[{text:"Explore connection types",callback_data:"back"}]];
 if(key==="match")rows.splice(1,0,[buttons.login]);
 return {text,reply_markup:{inline_keyboard:rows}};
}
export const channelGuide="Welcome to Emorva · 18+\n\n👑 <a href=\""+buttons.crown.url+"\">Enter Crown free</a> — submit one portrait and complete your private age check. No dating profile required.\n\n<a href=\""+buttons.vote.url+"\">Vote in Crown</a> — pick a published contestant and your vote count. Pay only on Emorva.\n\n<a href=\"https://emorva.afrinethub.com.ng/app\">Join matchmaking</a> — choose Create a matchmaking profile, confirm your email and add your details.\n\n<a href=\""+buttons.whatsapp.url+"\">Request the WhatsApp invite</a> · <a href=\"https://t.me/EmorvaBot?start=menu\">Open the bot menu</a>\n\nNever post an ID or selfie in a group.";
