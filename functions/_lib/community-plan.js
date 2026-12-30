const prompts=[
["Match Me Monday","What makes you want a second date?|What makes a first conversation easy?|What would you love to plan together?|What do you hope your next date notices?|What feels like a thoughtful first move?|What makes you stay on a call a little longer?"],
["Tell Me Tuesday","What tiny gesture have you never forgotten?|When did a stranger make you smile?|Which date went wonderfully wrong?|What compliment stayed with you?|What was the bravest thing you did for love?|Which love song tells your story?"],
["Would You Rather","A handwritten note or a late-night voice message?|A rainy evening indoors or a sunset walk?|Cook together or try a new restaurant?|An old friend or a surprising first date?|A weekend road trip or a cosy staycation?|Dancing in the kitchen or singing in the car?"],
["Think of You Thursday","What song reminds you of someone?|Who makes ordinary days feel special?|What would your first note say?|Who would you save the last bite for?|Whose laugh could you pick out in a crowd?|What do you miss most about a favourite person?"],
["Friday Night Chemistry","What makes the sparks fly?|How do you know the flirting is mutual?|What's your favourite excuse to keep talking?|What turns a quick hello into a long evening?|What's your favourite first-date icebreaker?|What makes you forget to check your phone?"],
["Singles Spotlight Saturday","What would a perfect Saturday together look like?|What hobby would you teach a date?|Which hidden gem in your city would you share?|Where would you go for a first walk?|What are you happiest talking about?|What's your idea of a low-key date?"],
["Soulmate Sunday","What does a peaceful relationship feel like?|Which values would you love to share?|What makes you feel understood?|Which tradition would you start together?|What does showing up for someone mean to you?|How do you make time for love?"]
];
const choices=[
"Easy laughter/Feeling heard/That spark|An unexpected question/A shared hobby/A warm smile|A picnic/A road trip/A quiet dinner|My sense of humour/My style/My kindness|A thoughtful message/A simple invitation/Remembering a detail|Their voice/The stories/The comfortable silences",
"A surprise call/A favourite snack/A helping hand|On the way to work/While out shopping/At an event|We got lost/It rained/The food was terrible|About my smile/About my character/About my talent|Made the first move/Gave love another chance/Moved cities|A slow jam/Afrobeats/An old classic",
"",
"A song we danced to/A song they sent/A song from a journey|A close friend/My partner/Someone new|I miss you/Thank you/Can we meet again?|My favourite person/My best friend/Depends on the food|A childhood friend/My crush/My partner|Their humour/Their hugs/Our conversations",
"Eye contact/Playful teasing/Great conversation|They flirt back/They make plans/They tell me|One more story/Send me that song/Did you get home?|Shared interests/Easy laughter/Neither wants to leave|A playful question/A genuine compliment/A funny story|Good music/A deep conversation/Being close",
"Brunch and a walk/A day trip/A film at home|Cooking/Dancing/A sport|A quiet café/A live music spot/A scenic view|A garden/By the water/A lively street|My dreams/My hobbies/My favourite memories|Street food/A board game/A bookshop",
"Trust/Respectful disagreements/Comfortable silence|Faith/Family/Ambition|They listen/They remember/They ask first|Sunday breakfast/An annual trip/A weekly date|Being present/Keeping promises/Helping without asking|Plan our dates/Small daily moments/Weekend adventures"
];
const invitations=["Who would you love to meet?","What would make you say yes to a first date?","Maybe someone here wants the same thing you do.","What would you love to share with someone?","Who would you like to spend the weekend with?","A little honesty can start something lovely.","What does a good match feel like to you?"];
const hints=["Tell us what you’re looking for.","Start with a moment you’d love to share.","Describe your idea of a lovely first date.","Tell us what makes you feel at ease.","Write about something you’d love to do together.","Share one thing you hope to find in someone."];
const nights=["What did you nearly say out loud?","What’s one memory you’d love to relive?","What makes you feel wanted?","What have you learnt about letting go?","When did love surprise you?","What did your first crush teach you?","What would you tell your younger self about love?"];
const beginnings=["A quiet question for tonight.","Before we say goodnight…","A little room for honesty.","Let’s talk about the heart.","Tonight, in your own words.","Between us, Emorva…"];
export function programme(now){
 const local=new Date(now+3600000),date=local.toISOString().slice(0,10),minute=local.getUTCHours()*60+local.getUTCMinutes(),day=(local.getUTCDay()+6)%7;
 const week=Math.floor((local.getTime()/86400000+3)/7);
 const [title,list]=prompts[day];
 const index=week%6,prompt=list.split('|')[index];
 const options=day===2?prompt.replace(/\?$/,"").split(" or "):choices[day].split("|")[index].split("/");
 return {date,day,minute,title,prompt,options,invite:invitations[(day+index)%7]+" "+hints[index],night:beginnings[index]+" "+nights[(day+index)%7]};
}
export function schedule(now,c){
 const {date,minute:m,title,prompt,day}=programme(now);
 const item=(type,index=0)=>({type,key:date+':'+type+':'+index,date,title,prompt,day});
 if(c.paused)return null;
 if(m>=600&&m<615||c.launch===date&&m>=660&&m<725)return item('invite');
 if(m>=840&&m<870)return item("contestant",Math.floor((m-840)/10));
 if(m>=960&&m<1005)return item('request',Math.floor((m-960)/10));
 if(c.crown&&m>=1080&&m<1095)return item('crown');
 if(c.weekly&&m>=1200&&m<1215)return item('weekly');
 if(c.weekly&&day===5&&m>=1220&&m<1250)return item('spotlight',Math.floor((m-1220)/10));
 if(c.night&&m>=1290&&m<1300)return item('open');
 if(c.night&&m>=1300&&m<1370)return item('night',Math.floor((m-1300)/10));
 if(c.night&&m>=1380&&m<1390)return item('close');
 return null;
}
export function screen(raw){
 const s=String(raw||'').normalize('NFKC').replace(/\s+/gu,' ').trim();
 if(s.length<12||s.length>280||/[^\p{L}\p{M} ,.!?’'"-]|\w\.\w|\b(?:https?|www|telegram|whats?app|instagram|snapchat|tiktok|gmail|call me|dm me|underage|schoolgirl|teen|minor|cash|payment|escort|naira|hotel|onlyfans|address|street|road|avenue|nudes?|sugar daddy|sugar mummy|zero|one two)\b/iu.test(s))return null;
 return s;
}
