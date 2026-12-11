import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {binding} from "./helpers/d1-sqlite.js";
import {eligibleDiscovery,receiptMemberIds} from "../functions/_lib/discovery-consent.js";

test("discovery receipts rely on fresh availability and current consent",async()=>{
 const raw=new DatabaseSync(":memory:");
 raw.exec(readFileSync(new URL("../database/schema.sql",import.meta.url),"utf8"));
 for(const name of ["0002_member_features.sql","0003_connection_workflow.sql","staged/member-location.sql"])raw.exec(readFileSync(new URL("../database/"+name,import.meta.url),"utf8"));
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

test("area search matches shorter and fuller text without leaking private location or crossing state",async t=>{
 const dbFile=new DatabaseSync(":memory:");
 t.after(()=>dbFile.close());
 for(const name of ["schema.sql","0002_member_features.sql","0003_connection_workflow.sql","staged/member-location.sql"])
  dbFile.exec(readFileSync(new URL("../database/"+name,import.meta.url),"utf8"));
 dbFile.exec(`INSERT INTO members(id,status,adult_assurance_status) VALUES
  ('viewer','active','passed'),('owode','active','passed'),('legacy','active','passed'),('other','active','passed'),('similar','active','passed');
 INSERT INTO member_profiles(member_id,public_name,age_years,city,state_region,area,local_government,visibility,permits_invites) VALUES
 ('owode','Adult A',29,'Abeokuta','Ogun State','Obafemi-Owode','Obafemi Owode','discovery',1),
 ('legacy','Adult B',27,'Abeokuta','Ogun','Owode',NULL,'discovery',1),
 ('other','Adult C',26,'Agege','Lagos','Owode','Agege','discovery',1),
 ('similar','Adult D',23,'Ifo','Ogun','New Owodetown','Ifo','discovery',1);
 INSERT INTO member_intents(member_id,intent_id) SELECT id,'fwb' FROM members WHERE id<>'viewer';
 INSERT INTO availability_sessions(id,member_id,intent_id,started_at,expires_at,state,reserve_credits)
 SELECT 'available-'||id,id,'fwb','2030-07-01T11:00:00Z','2030-07-01T13:00:00Z','reserved',0 FROM members WHERE id<>'viewer';`);
 const db=binding(dbFile),filters={viewer:"viewer",intent:"fwb",state:"Ogun",city:"",minAge:18,maxAge:60,now:"2030-07-01T12:00:00Z"};
 for(const area of ["Owode","obafemi owode","OBAFEMI – OWODE"]){
  const results=await eligibleDiscovery(db,{...filters,area});
  assert.deepEqual(results.map(r=>r.id).sort(),["legacy","owode"]);
  for(const profile of results)for(const key of ["state_region","area","local_government"])assert.equal(key in profile,false);
 }
 assert.deepEqual((await eligibleDiscovery(db,{...filters,lga:"Obafemi Owode"})).map(r=>r.id),["owode"]);
 assert.deepEqual((await eligibleDiscovery(db,{...filters,area:"Owode",state:"Lagos"})).map(r=>r.id),["other"]);
});
