import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import assert from "node:assert/strict";
import {binding} from "./d1-sqlite.js";
import {createWebsitePaidFlow} from "../../functions/_lib/website-paid-flow.js";
import {makeTelegramLinkToken,hashTelegramLinkToken,telegramLinkSql} from "../../functions/_lib/telegram-account-link.js";
import {agentWorkspaceSql,makeAgentReferral} from "../../functions/_lib/agent-workspace.js";
import {extractTelegramProfileMedia} from "../../functions/_lib/telegram-profile-media.js";

const files=[
 "schema.sql","0002_member_features.sql","0003_connection_workflow.sql",
 "staged/telegram-account-link.sql","staged/agent-credit-ledger.sql","staged/agent-applications.sql",
 "staged/web-credit-spending.sql","staged/website-paid-workflow.sql","staged/operations-roles.sql","staged/website-credit-recovery.sql",
 "staged/telegram-media-consent.sql","staged/member-blocking.sql","staged/website-two-payer-checkout.sql"
];
export const person=memberId=>({channel:"website",memberId});
export const valid=(status)=>e=>e?.status===status;
export function boot(){
 const raw=new DatabaseSync(":memory:");
 for(const f of files)raw.exec(readFileSync(new URL("../../database/"+f,import.meta.url),"utf8"));
 const env={DB:binding(raw),WEBSITE_CONNECTION_PRICES:{fwb:5000},CONTACT_ENCRYPTION_KEY:Buffer.alloc(32,25).toString("base64")};
 return {raw,env,flow:createWebsitePaidFlow(env)};
}
export async function prepare(raw,flow){
 const add=raw.prepare("INSERT INTO members(id,status,adult_assurance_status) VALUES (?,'active','passed')");
 for(const m of ["founder","finance","agent","ada","tunde","outsider"])add.run(m);
 // The tests simulate a verified adult from an external verification result, not a browser-provided flag.
 const addProfile=raw.prepare("INSERT INTO member_profiles(member_id,public_name,age_years,city,state_region,visibility,permits_invites) VALUES (?,?,?,'Abeokuta','Ogun State','discovery',1)");
 for(const [id,label] of [["ada","Ada"],["tunde","Tunde"]]){addProfile.run(id,label,27);raw.prepare("INSERT INTO member_intents(member_id,intent_id) VALUES (?,'fwb')").run(id);}
 const rawToken=makeTelegramLinkToken(),h=await hashTelegramLinkToken(rawToken);
 raw.prepare(telegramLinkSql.issue).run("link",h,"tunde");
 assert.equal(raw.prepare(telegramLinkSql.claim).run("10101",h).changes,1);
 assert.equal(raw.prepare(telegramLinkSql.confirm).run("link","outsider","10101").changes,0);
 assert.equal(raw.prepare(telegramLinkSql.confirm).run("link","tunde","10101").changes,1);
 await flow.optInNotifications(person("tunde"),true);
 const media=extractTelegramProfileMedia({chat:{type:"private",id:10101},from:{id:10101},photo:[{file_id:"test_photo",file_unique_id:"unique",file_size:512}]});
 assert.ok(media);
 raw.prepare("INSERT INTO profile_media(id,member_id,telegram_file_id,telegram_unique_id,media_type,audience,moderation_status) VALUES('profile-photo','tunde',?,?,?,?,?)").run(media.fileId,media.uniqueId,media.type,media.audience,media.moderationStatus);
 await assert.rejects(flow.choosePreview(person("tunde"),"profile-photo"),valid(409));
 // A test moderation action mirrors an approved fixture into the simulated private asset namespace.
 raw.exec("UPDATE profile_media SET moderation_status='approved',storage_key='private/test-photo',mime_type='image/jpeg' WHERE id='profile-photo'");
 await flow.choosePreview(person("tunde"),"profile-photo");
 await flow.availability(person("tunde"),"fwb",true);
 raw.exec("INSERT INTO staged_founder_roles(member_id) VALUES('founder')");
 raw.exec("INSERT INTO staged_operations_roles(member_id,role,granted_by,granted_at) VALUES('finance','finance','founder',unixepoch())");
 raw.prepare(agentWorkspaceSql.apply).run("Test Community","agent");
 const referral=makeAgentReferral();
 raw.prepare(agentWorkspaceSql.approve).run(referral,"founder","agent","founder");
 raw.prepare(agentWorkspaceSql.chooseAgent).run("ada",referral);
 raw.exec("INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units) VALUES('lot','agent','founder','TEST-004',1500000,30000)");
}
