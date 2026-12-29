import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_ENTRY);
const base=process.env.EMORVA_QA_URL || 'http://127.0.0.1:4187';
const browser=await chromium.launch({headless:true});
try {
 for (const viewport of [{width:390,height:844},{width:1366,height:900}]) {
  const page=await browser.newPage({viewport,acceptDownloads:true});
  const fixtures=[];
  for(const [width,height] of [[800,1200],[900,900],[1400,700]]){
   const data=await page.evaluate(([width,height])=>{
    const c=document.createElement('canvas');c.width=width;c.height=height;
    const ctx=c.getContext('2d');ctx.fillStyle='#43867f';ctx.fillRect(0,0,width,height);
    ctx.fillStyle='#f4ded0';ctx.beginPath();ctx.arc(width*.5,height*.36,Math.min(width,height)*.18,0,Math.PI*2);ctx.fill();
    return c.toDataURL('image/jpeg',.88).split(',')[1];
   },[width,height]);
   fixtures.push({width,height,buffer:Buffer.from(data,'base64')});
  }
  const entries=fixtures.map((f,i)=>({slug:'fixture-'+i,photo_key:'fixture-'+i,display_name:['Portrait fixture','Square fixture','Landscape fixture'][i],votes:i+1,focus:{x:50,y:30}}));
  let state={round:'fixture',phase:'open',end:Date.now()+3600000,signedIn:true,entries,liveCheckout:true,checkoutProvider:'paystack',liveRules:{content:'Synthetic rules',digest:'fixture'}};
  await page.route('**/api/**',async route=>{
   const url=new URL(route.request().url());const key=url.searchParams.get('photo');
   if(url.pathname==='/api/crown'&&key){const f=fixtures[entries.findIndex(e=>e.photo_key===key)];return route.fulfill({contentType:'image/jpeg',body:f.buffer});}
   if(url.pathname==='/api/crown'&&route.request().method()==='GET')return route.fulfill({json:state});
   return route.fulfill({status:400,json:{error:'Synthetic test: no writes'}});
  });
  await page.goto(base+'/crown#join-crown');
  await page.locator('input[type=file]').waitFor();
  async function checkFrame(el,expectedRatio){
   await el.scrollIntoViewIfNeeded();
   await el.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode())));
   const m=await el.evaluate(el=>{const r=el.getBoundingClientRect(),p=el.querySelector('.crown-photo'),w=el.querySelector('.crown-photo-window'),f=el.querySelector('.crown-frame'),b=w.getBoundingClientRect(),c=f.getBoundingClientRect();return {ratio:r.width/r.height,photo:p.naturalWidth/p.naturalHeight,fit:getComputedStyle(p).objectFit,overflow:getComputedStyle(w).overflow,complete:p.complete&&f.complete&&p.naturalWidth>0&&f.naturalWidth===1080,windowWithin:b.left>=r.left&&b.right<=r.right&&b.top>=r.top&&b.bottom<=r.bottom,frameMatches:Math.abs(c.width-r.width)<1&&Math.abs(c.height-r.height)<1,scroll:document.documentElement.scrollWidth}});
   assert.ok(m.complete);assert.ok(Math.abs(m.ratio-.8)<.005);assert.ok(Math.abs(m.photo-expectedRatio)<.005);assert.equal(m.fit,'cover');assert.equal(m.overflow,'hidden');assert.ok(m.windowWithin&&m.frameMatches);assert.ok(m.scroll<=viewport.width+1);
  }
  for(const [i,f] of fixtures.entries()){
   await checkFrame(page.locator('.cr-contestant .crown-portrait').nth(i),f.width/f.height);
   await page.locator('input[type=file]').setInputFiles({name:'fixture-'+i+'.jpg',mimeType:'image/jpeg',buffer:f.buffer});
   const preview=page.locator('.cr-focus-editor .crown-portrait');
   await preview.waitFor();
   await checkFrame(preview,f.width/f.height);
   const editor=page.locator('.cr-focus-editor');
   await editor.locator('summary').click();
   await editor.locator('input[type=range]').first().fill('90');
   assert.equal(await preview.locator('.crown-photo').evaluate(el=>getComputedStyle(el).objectPosition),'90% 30%');
   await editor.getByRole('button',{name:'Reset framing'}).click();
   assert.equal(await preview.locator('.crown-photo').evaluate(el=>getComputedStyle(el).objectPosition),'50% 30%');
  }
  state.signedIn=false;
  await page.goto(base+'/crown?round=fixture&entry=fixture-2&votes=2#votes');
  await page.getByRole('heading',{name:'Vote for Landscape fixture'}).waitFor();
  await checkFrame(page.locator('#votes .crown-portrait'),2);
  const submit=page.getByRole('button',{name:'Continue to Paystack'});
  assert.ok(await submit.isDisabled());
  await page.getByLabel('Receipt email').fill('guest@example.test');
  await page.locator('#votes input[type=checkbox]').check();
  assert.ok(await submit.isEnabled());
  assert.equal(await page.getByText('Create voter account').count(),0);
  state.receipt={votes:2,amount:100,status:'Votes confirmed',confirmed:true,slug:'fixture-2',round:'fixture'};
  await page.goto(base+'/crown?reference=fixture');
  await page.getByText('Join Emorva matchmaking (optional)').waitFor();
  console.log(viewport.width+'px: portrait, square and landscape uploads, gallery, crop controls and voting passed');
  await page.close();
 }
} finally {await browser.close();}
