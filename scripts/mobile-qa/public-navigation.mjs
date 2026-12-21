import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const origin=process.env.EMORVA_QA_URL||"http://127.0.0.1:4187";
const local=/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
assert.ok(local||/^https:\/\/(emorva\.afrinethub\.com\.ng|emorva\.pages\.dev)$/.test(origin));
const {chromium}=process.env.PLAYWRIGHT_ENTRY?await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href):await import("playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1024,height:700},hasTouch:false,reducedMotion:"reduce",serviceWorkers:"block"});
 await page.context().route("**/*",r=>r.request().url().startsWith(origin+"/")&&["GET","HEAD"].includes(r.request().method())?r.continue():r.abort());
 for(const width of [768,1024,1440]){
  await page.setViewportSize({width,height:700});
  for(const path of ["/website","/discover","/how-it-works","/safety","/creators","/about","/privacy","/terms","/early-access"]){
   await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:25000});
   const menu=page.getByRole("button",{name:"Menu",exact:true});
   const quick=page.getByRole("navigation",{name:"Quick navigation",exact:true});
   const footer=page.getByRole("navigation",{name:"Footer navigation",exact:true});
   await footer.waitFor();
   if(width>900)assert.equal(await page.locator(".public-header").getByRole("link",{name:"Member space",exact:true}).count(),1);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${path} overflows at ${width}`);
   assert.equal(await menu.isVisible(),width<=900);
   assert.equal(await quick.isVisible(),path!=="/early-access"&&width<=600);
   for(const name of ["Privacy","Terms","Safety & reporting"]){
    const link=footer.getByRole("link",{name,exact:true});
    await link.scrollIntoViewIfNeeded();
    assert.ok((await link.boundingBox()).height>=44,`${name} tap target at ${width}`);
    await link.focus();
    assert.equal(await link.evaluate(el=>document.elementFromPoint(el.getBoundingClientRect().left+8,el.getBoundingClientRect().top+22)?.closest("a")===el),true,`${name} covered on ${path} at ${width}`);
   }
   if(path!=="/website")continue;
   await page.evaluate(()=>scrollTo(0,0));
   if(width<=900){
    assert.ok((await menu.boundingBox()).height>=44);
    await menu.press("Enter");
    const nav=page.getByRole("navigation",{name:"Primary navigation",exact:true});
    assert.equal(await page.getByRole("button",{name:"Close",exact:true}).getAttribute("aria-expanded"),"true");
    assert.ok(await nav.getByRole("link",{name:"Privacy",exact:true}).isVisible());
    await page.keyboard.press("Tab");
    assert.equal(await page.locator(":focus").getAttribute("href"),"/discover");
    await page.keyboard.press("Escape");
    assert.equal(await menu.getAttribute("aria-expanded"),"false");
    assert.equal(await menu.evaluate(el=>el===document.activeElement),true);
    await menu.click();
    await nav.getByRole("link",{name:"How it works",exact:true}).click();
    await page.waitForURL(url=>/^\/how-it-works\/?$/.test(url.pathname));
    assert.equal(await menu.getAttribute("aria-expanded"),"false");
    await page.goBack({waitUntil:"domcontentloaded"});
   }
   if(width<=600){
    assert.equal(await quick.getByRole("link",{name:"Home",exact:true}).getAttribute("href"),"/");
    await quick.getByRole("link",{name:"Discover",exact:true}).click();
    await page.waitForURL(url=>/^\/discover\/?$/.test(url.pathname));
    assert.equal(await quick.getByRole("link",{name:"Discover",exact:true}).getAttribute("aria-current"),"page");
   }
  }
  console.log(`Public navigation and footer passed at ${width}px`);
 }
}finally{await browser.close();}
