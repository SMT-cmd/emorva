import test from 'node:test';
import assert from 'node:assert/strict';
import {programme,schedule,screen} from '../functions/_lib/community-plan.js';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const day=Date.parse("2026-12-30T00:00:00+01:00"),at=m=>day+m*60000,config={night:1,weekly:1,crown:1,launch:'2026-12-30'};
test('one invite and five request slots, never crossing the evening',()=>{
 const keys=new Set();
 for(let i=0;i<1440;i++){
  assert.equal(schedule(at(i),{...config,paused:1}),null);
  const s=schedule(at(i),config);if(!s)continue;
  keys.add(s.key);assert.ok(i>=600&&i<1390);
  if(s.type==='request')assert.ok(i>=960&&i<1005);
 }
 assert.equal([...keys].filter(k=>k.includes(':invite:')).length,1);
 assert.equal([...keys].filter(k=>k.includes(':request:')).length,5);
 assert.equal(schedule(at(1290),config).type,'open');
 assert.equal(schedule(at(1380),config).type,'close');
});
test('six weeks of distinct prompts',()=>assert.equal(new Set(Array.from({length:42},(_,i)=>programme(day+i*86400000).prompt)).size,42));
test('complete six-week poll and copy rotation with isolated Crown windows',()=>{
 const days=Array.from({length:42},(_,i)=>programme(day+i*86400000));
 for(const field of ['night','invite'])assert.equal(new Set(days.map(d=>d[field])).size,42);
 for(const d of days){assert.ok(d.options.length>=2);assert.equal(new Set(d.options).size,d.options.length);assert.ok(d.options.every(s=>s.trim()&&s.length<100))}
 assert.equal(schedule(at(840),config).type,'contestant');
 assert.equal(schedule(at(870),config),null);
 assert.equal(schedule(at(1080),config).type,'crown');
 assert.equal(schedule(at(840),{...config,crown:0}).type,'contestant');
 assert.equal(schedule(at(1080),{...config,crown:0}),null);
});
test('reject common personal data',()=>{
 for(const s of ['my number is 12345678','my email is a@b.com','visit example.com','I live on First Street','check www here'])assert.equal(screen(s),null);
 assert.equal(screen('I love   long walks.'),'I love long walks.');
});
test('duplicate slots are impossible and rollout begins paused',()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync('database/staged/community.sql','utf8'));
 assert.equal(db.prepare('select paused from community_controls').get().paused,1);
 const claim=db.prepare("insert or ignore into community_log(slot,at,state) values ('day',1,'sending')");
 assert.equal(claim.run().changes,1);assert.equal(claim.run().changes,0);db.close();
})
test("all six weeks reserve separate windows and respect each switch",()=>{
 for(let n=0;n<42;n++){
 const when=m=>at(n*1440+m),sat=programme(when(0)).day===5;
 assert.equal(schedule(when(1220),config)?.type,sat?"spotlight":undefined);
 for(const [minute,toggle,type] of [[1200,"weekly","weekly"],[1290,"night","open"],[1300,"night","night"],[1080,"crown","crown"]]){
 assert.equal(schedule(when(minute),config).type,type);
 assert.equal(schedule(when(minute),{...config,[toggle]:0}),null);
 }
 assert.equal(schedule(when(1219),config),null);
 assert.equal(schedule(when(1250),config),null);
 assert.equal(schedule(when(1390),config),null);
 }
});
