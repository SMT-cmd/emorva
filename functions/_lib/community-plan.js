const prompts=[
["Match Me Monday","What makes you want a second date?|What makes a first conversation easy?|What would you love to plan together?|What do you hope your next date notices?|What feels like a thoughtful first move?|What makes you stay on a call a little longer?"],
["Tell Me Tuesday","What tiny gesture have you never forgotten?|When did a stranger make you smile?|Which date went wonderfully wrong?|What compliment stayed with you?|What was the bravest thing you did for love?|Which love song tells your story?"],
["Would You Rather","A handwritten note or a late-night voice message?|A rainy evening indoors or a sunset walk?|Cook together or try a new restaurant?|An old friend or a surprising first date?|A weekend road trip or a cosy staycation?|Dancing in the kitchen or singing in the car?"],
["Thinking of You Thursday","What song reminds you of someone?|Who makes ordinary days feel special?|What would your first note say?|Who would you save the last bite for?|Whose laugh could you pick out in a crowd?|What do you miss most about a favourite person?"],
["Friday Night Chemistry","What makes the sparks fly?|How do you know the flirting is mutual?|What's your favourite excuse to keep talking?|What turns a quick hello into a long evening?|What's your favourite first-date icebreaker?|What makes you forget to check your phone?"],
["Singles Spotlight Saturday","What would a perfect Saturday together look like?|What hobby would you teach a date?|Which hidden gem in your city would you share?|Where would you go for a first walk?|What are you happiest talking about?|What's your idea of a low-key date?"],
["Soulmate Sunday","What does a peaceful relationship feel like?|Which values would you love to share?|What makes you feel understood?|Which tradition would you start together?|What does showing up for someone mean to you?|How do you make time for love?"]
];
export function programme(now){
 const local=new Date(now+3600000),date=local.toISOString().slice(0,10),minute=local.getUTCHours()*60+local.getUTCMinutes(),day=(local.getUTCDay()+6)%7;
 const week=Math.floor((local.getTime()/86400000+3)/7);
 const [title,list]=prompts[day];
 return {date,day,minute,title,prompt:list.split('|')[week%6]};
}
export function schedule(now,c){
 const {date,minute:m,title,prompt,day}=programme(now);
 const item=(type,index=0)=>({type,key:date+':'+type+':'+index,date,title,prompt,day});
 if(c.paused)return null;
 if(m>=600&&m<615||c.launch===date&&m>=660&&m<725)return item('invite');
 if(m>=960&&m<1005)return item('request',Math.floor((m-960)/10));
 if(c.crown&&m>=1080&&m<1095)return item('crown');
 if(c.weekly&&m>=1200&&m<1215)return item('weekly');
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