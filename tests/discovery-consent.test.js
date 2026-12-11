import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {eligibleDiscovery,receiptMemberIds} from "../functions/_lib/discovery-consent.js";

test("discovery receipts rely on fresh availability and current consent",async()=>{
 const raw=new DatabaseSync(":memory:");
 raw.exec(readFileSync(new URL("../database/schema.sql",import.meta.url),"utf8"));
 for(const name of ["0002_member_features.sql","0003_connection_workflow.sql"])raw.exec(readFileSync(new URL("../database/"+name,import.meta.url),"utf8"));
 raw.exec(`INSERT INTO members(id,status,adult_assurance_status) VALUES ('viewer','active','passed'),('adult','active','passed');
 INSERT INTO member_profiles(member_id,public_name,age_years,city,visibility,permits_invites) VALUES ('adult','Current name',27,'Lagos','discovery',1);
 UPDATE member_profiles SET state_region='Lagos State',area='Ikeja';
 INSERT INTO member_intents(member_id,intent_id) VALUES ('adult','fwb');
 INSERT INTO availability_sessions(id,member_id,intent_id,started_at,expires_at,state,reserve_credits)
 VALUES ('test','adult','fwb','2030-07-01T11:00:00Z','2030-07-01T13:00:00Z','reserved',0);`);
 const db=binding(raw),filters={viewer:"viewer",intent:"fwb",city:"Lagos",minAge:18,maxAge:60,now:"2030-07-01T12:00:00Z"};
 const receipt=receiptMemberIds(JSON.stringify([{id:"adult",name:"Historic name",bio:"Historic text"}]));
 assert.deepEqual(receipt,["adult"]);
 assert.equal((await eligibleDiscovery(db,filters,receipt))[0].name,"Current name");
 const [found]=await eligibleDiscovery(db,{...filters,city:"",state:"LAGOS",area:"ikeja"});
 assert.equal(found.name,"Current name");
 assert.equal("area" in found,false);
 assert.equal("state_region" in found,false);
 assert.deepEqual(await eligibleDiscovery(db,{...filters,city:"",state:"Ogun State"}),[]);
 assert.deepEqual(await eligibleDiscovery(db,{...filters,state:"Lagos",area:"Yaba"},receipt),[]);
 for(const mutation of ["UPDATE member_profiles SET permits_invites=0","UPDATE member_intents SET enabled=0","UPDATE members SET adult_assurance_status='failed' WHERE id='adult'","UPDATE availability_sessions SET state='cancelled'"]){
  raw.exec("SAVEPOINT test_consent; "+mutation);
  assert.deepEqual(await eligibleDiscovery(db,filters,receipt),[]);
  raw.exec("ROLLBACK TO test_consent; RELEASE test_consent;");
 }
 assert.deepEqual(await eligibleDiscovery(db,{...filters,now:"2030-07-01T13:01:00Z"},receipt),[]);
 assert.deepEqual(await eligibleDiscovery(db,filters,receiptMemberIds("not-json")),[]);
});
