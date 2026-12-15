import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
assert.match(origin,/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/);
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_ENTRY?pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href:"playwright");
const engine=process.env.EMORVA_QA_ENGINE||"chromium";
assert.ok(["chromium","webkit"].includes(engine));
const browser=await (engine==="webkit"?webkit:chromium).launch(engine==="chromium"?{executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]}:{});
try{
 for(const [width,height] of [[320,568],[375,680],[390,760],[768,650],[1024,768],[1440,850]]){
  const mobile=width<1024;
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:mobile,reducedMotion:"reduce",serviceWorkers:"block"});
  await ctx.route("**/*",r=>{
   const u=new URL(r.request().url());
   if(u.origin!==origin)return r.abort();
   if(!u.pathname.startsWith("/api/"))return r.continue();
   assert.equal(r.request().method(),"GET","navigation must not commit any actions");
   const fixture={
    "/api/email-signin":{enabled:true,signedIn:true},
    "/api/telegram-web-signin":{enabled:false,signedIn:false},
    "/api/me":{id:"nav-fixture",status:"active",ageAssurance:"passed",profile:{public_name:"Test Member",age_years:25,city:"Lagos",visibility:"hidden"},intents:[],wallets:[]},
    "/api/free-availability":{available:false},
    "/api/introductions":{checkoutAvailable:false,requests:[]},
    "/api/credits":{application:null,currentAgent:null,selected:{id:"fixture",name:"Fixture Agent",active:1},agents:[],balance:3750,requests:[],queue:[],canTopUp:true,canFulfil:false},
   };
   return u.pathname in fixture?r.fulfill({json:fixture[u.pathname]}):r.fulfill({status:404,json:{}});
  });
  const page=await ctx.newPage();
  const infoRoutes=width<768?[["/safety","App help and navigation",false]]:[];
  for(const [path,name,rail] of [["/app?view=home","Member space",true],["/app?view=profile","Member space",true],["/app?view=requests","Member space",true],["/app/credits#your-wallet","Wallet sections",true],["/app/missing","App help and navigation",false],["/agents/apply","App help and navigation",false],...infoRoutes]){
   await page.goto(origin+path);
   const dock=page.getByRole("navigation",{name,exact:true});
   await dock.waitFor();
   if(path.includes("/safety")){
    await page.getByRole("button",{name:"More",exact:true}).click();
    assert.equal(await page.locator(".app-info-row svg").count(),0);
    await page.getByRole("button",{name:"Close",exact:true}).click();
   }
   const view=await dock.evaluate(el=>{
    const rect=el.getBoundingClientRect(), links=Array.from(el.querySelectorAll("a,button"));
    return {left:rect.left,right:rect.right,bottom:rect.bottom,top:rect.top,w:innerWidth,h:innerHeight,docWidth:document.scrollingElement.scrollWidth,
     position:getComputedStyle(el).position,clearance:parseFloat(getComputedStyle(document.documentElement).scrollPaddingBlockEnd),
     targets:links.map(link=>{const r=link.getBoundingClientRect();return {h:r.height,hit:link.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};})};
   });
   assert.ok(view.docWidth<=view.w+1,path+" page overflow");
   if(mobile){
    assert.ok(Math.abs(view.bottom-view.h)<=1&&Math.abs(view.left)<=1&&Math.abs(view.right-view.w)<=1,path+" dock is not flush: "+JSON.stringify(view));
    assert.equal(view.position,"fixed");
    assert.ok(view.clearance>=view.h-view.top,path+" root scroll area must reserve the dock");
    assert.ok(view.targets.length>=3&&view.targets.every(t=>t.h>=44&&t.hit),path+" buttons are covered or too small");
    await page.evaluate(()=>window.scrollTo(0,document.scrollingElement.scrollHeight));
    const end=await dock.evaluate(dock=>{
     const pane=dock.parentElement;
     const buttons=[...pane.querySelectorAll("a,button,input,select")].filter(e=>!dock.contains(e)&&e.getBoundingClientRect().height>0);
     return {navTop:dock.getBoundingClientRect().top,last:Math.max(...buttons.map(e=>e.getBoundingClientRect().bottom))};
    });
    assert.ok(end.last<=end.navTop+1,path+" last control sits below dock: "+JSON.stringify(end));
    if(width===320){
     const safe=await dock.evaluate(el=>{document.documentElement.style.setProperty("--app-dock-safe-end","28px");return {bottom:el.getBoundingClientRect().bottom,height:el.getBoundingClientRect().height,padding:parseFloat(getComputedStyle(el).paddingBottom)};});
     assert.ok(Math.abs(safe.bottom-height)<=1&&safe.height>=80&&safe.padding===32,path+" safe area is not reserved inside the dock");
    }
   }else if(rail){
    assert.equal(view.position,"fixed");
    assert.ok(view.left>=0&&view.left<40&&view.top<120&&view.right<view.w/3,path+" changed desktop rail");
   }
  }
  if(mobile){
   await page.goto(origin+"/app/credits#wallet-topup");
   const dock=page.getByRole("navigation",{name:"Wallet sections",exact:true});
   const amount=page.getByRole("spinbutton",{name:"Credit units"});
   await amount.focus();
   await page.evaluate(()=>{
    const viewport=window.visualViewport;
    Object.defineProperties(viewport,{height:{configurable:true,get:()=>innerHeight-240},scale:{configurable:true,value:1},offsetTop:{configurable:true,value:0}});
    viewport.dispatchEvent(new Event("resize"));
   });
   await dock.waitFor({state:"hidden"});
   assert.equal(await page.locator("html").getAttribute("data-app-keyboard-open"),"");
   await amount.blur();
   await dock.waitFor();
   assert.equal(await page.locator("html").getAttribute("data-app-keyboard-open"),null);
   await amount.focus();
   await page.evaluate(()=>{Object.defineProperty(visualViewport,"scale",{configurable:true,value:1.5});visualViewport.dispatchEvent(new Event("resize"));});
   await dock.waitFor();
  }
  await ctx.close();
  console.log(engine+" "+width+"px: bottom navigation fit, unobstructed controls, keyboard behavior and desktop rail passed");
 }
}finally{await browser.close();}
