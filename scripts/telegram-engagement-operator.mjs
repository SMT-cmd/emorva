import {createPrivateKey,sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const [action,file]=process.argv.slice(2);
if(!['status','recovery','guide','daily','edit-recovery','crown-first-gallery-replacement','edit-crown-first-gallery-preview-v2','onboarding-update-v1','edit-pinned-welcome-v1','edit-onboarding-concise-v1','member-reminders','agent-checkins','historical-guide-invites','historical-guide-recovery-v1'].includes(action)||!file)throw Error('Use: status|recovery|guide|daily|edit-recovery|crown-first-gallery-replacement|edit-crown-first-gallery-preview-v2|onboarding-update-v1|edit-pinned-welcome-v1|edit-onboarding-concise-v1|member-reminders|agent-checkins|historical-guide-invites|historical-guide-recovery-v1 <private-key-file>');
const url='https://emorva.pages.dev/api/telegram/engagement-post',ts=String(Math.floor(Date.now()/1000));
const proof=sign(null,Buffer.from(['emorva-engagement-v1','POST',url,action,ts].join('\n')),createPrivateKey(await readFile(file))).toString('hex');
const r=await fetch(url,{method:'POST',headers:{'x-emorva-engagement-action':action,'x-emorva-engagement-time':ts,'x-emorva-engagement-proof':proof},redirect:'error',signal:AbortSignal.timeout(65000)});
console.log(JSON.stringify({status:r.status,...await r.json().catch(()=>({error:'Non-JSON response'}))}));if(!r.ok)process.exitCode=1;
