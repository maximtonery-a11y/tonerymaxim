import assert from "node:assert/strict";
const {chromium,webkit}=await import(process.env.TM_PLAYWRIGHT_MODULE);
const origin="https://www.tonerymaxim.sk";
function measure(){
 const p=document.querySelector(".tm-list-actions");const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};};
 const count=p.querySelector(".tm-list-count"),stock=p.querySelector(".tm-list-stock"),sort=p.querySelector("select"),filter=p.querySelector(".tm-list-more > button");
 const s=getComputedStyle(sort),ctx=document.createElement("canvas").getContext("2d");ctx.font=s.fontWeight+" "+s.fontSize+" "+s.fontFamily;
 return {outer:rect(p),count:rect(count),stock:rect(stock),sort:rect(sort),filter:filter?rect(filter):null,stockLabel:stock.textContent.trim(),sortValue:sort.value,maxOptionWidth:Math.max(...Array.from(sort.options,o=>ctx.measureText(o.textContent).width)),overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth)};
}
const result=[];
for (const [engine,browserType,width,height] of [["chromium",chromium,1920,900],["chromium",chromium,1440,900],["chromium",chromium,390,844],["chromium",chromium,320,720],["webkit",webkit,390,844],["chromium",chromium,320,720]]){
 const browser=await browserType.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,deviceScaleFactor:1});
 const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(String(e.message).slice(0,200)));
 for(const path of ["/produkty?s=W1106","/tlaciarne/hp/hp-laser-107a"]){
  let step="initial navigation";
  try{
   await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:30000});await page.locator(".tm-list-actions select").waitFor();
   await page.evaluate(()=>document.fonts.ready);
   const m=await page.evaluate(measure);
   const {outer,count,stock,sort,filter,maxOptionWidth}=m;
   assert.equal(m.stockLabel,"Iba skladom");
   assert.equal(m.overflow,0);
   assert.ok(count.w>=80&&stock.w>=80&&sort.w>=115&&sort.h>=44,"collapsed control: "+JSON.stringify(m));
   assert.ok(sort.w>=maxOptionWidth+24,"option width not sufficient");
   const controls=[count,stock,sort,filter].filter(Boolean);
   for(const r of controls)assert.ok(r.x>=outer.x-1&&r.right<=outer.right+1,"outside toolbar");
   for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++){let a=controls[i],b=controls[j];assert.ok(a.right<=b.x+1||b.right<=a.x+1||a.bottom<=b.y+1||b.bottom<=a.y+1,"overlap");}
   if(width>=1024)assert.ok(sort.w>=185&&stock.w<=200&&count.w>=100&&Math.abs(stock.y-sort.y)<=1);
   await page.locator(".tm-variant-c-badge").first().waitFor({state:"visible"});
   assert.equal(await page.locator(".tm-variant-c-badge").first().evaluate(e=>getComputedStyle(e).backgroundColor),"rgb(255, 211, 78)");
   step="filters dialog";
   if(filter){
     await page.locator("[data-more-filters]").click();
     await page.locator("#choice-panel[open]").waitFor({state:"visible"});
     await page.locator("#choice-panel [data-dismiss]").click();
     await page.locator("#choice-panel[open]").waitFor({state:"hidden"});
   }
   for(const value of ["cheap","stock",""]){
     step="sort "+(value||"recommended");
     // Model selects submit real forms and navigate; wait for committed new document,
     // rather than transiently reading the old DOM after its select value updates.
     if(path.startsWith("/tlaciarne/")) await Promise.all([page.waitForNavigation({waitUntil:"domcontentloaded",timeout:25000}),page.locator(".tm-list-actions select").selectOption(value)]);
     else await page.locator(".tm-list-actions select").selectOption(value);
     await page.waitForFunction(v=>(new URL(location.href).searchParams.get("sort")||"")===v && document.querySelector(".tm-list-actions select")?.value===v,value,{timeout:15000});
     if(value==="")await page.locator(".tm-variant-c-badge").first().waitFor({state:"visible",timeout:15000});
   }
   step="enable stock filter";
   if(path.startsWith("/tlaciarne/"))await Promise.all([page.waitForNavigation({waitUntil:"domcontentloaded",timeout:25000}),page.locator(".tm-list-stock").click()]);else await page.locator(".tm-list-stock").click();
   await page.waitForFunction(()=>{const e=document.querySelector(".tm-list-stock");const rs=[...document.querySelectorAll(".catalog-list .tm-product-row")];return e?.classList.contains("is-active")&&rs.length>0&&rs.every(r=>r.querySelector(".tm-stock-dot.is-instock"));},{},{timeout:15000});
   const active=await page.locator(".tm-list-stock").evaluate(e=>getComputedStyle(e,"::before").content);
   assert.match(active,/✓/);
   step="disable stock filter";
   if(path.startsWith("/tlaciarne/"))await Promise.all([page.waitForNavigation({waitUntil:"domcontentloaded",timeout:25000}),page.locator(".tm-list-stock").click()]);else await page.locator(".tm-list-stock").click();
   await page.waitForFunction(()=>!document.querySelector(".tm-list-stock")?.classList.contains("is-active"),{},{timeout:15000});
   result.push({engine,width,path,status:"PASS",countWidth:Math.round(count.w),stockWidth:Math.round(stock.w),sortWidth:Math.round(sort.w),overflow:m.overflow,errors:errors.slice()});
   console.log(JSON.stringify(result.at(-1)));
  }catch(e){result.push({engine,width,path,status:"FAIL",step,message:String(e.message).slice(0,850),state:await page.evaluate(()=>({url:location.href,sort:document.querySelector(".tm-list-actions select")?.value,stock:document.querySelector(".tm-list-stock")?.className,rows:[...document.querySelectorAll(".catalog-list .tm-product-row .tm-stock-dot")].map(e=>e.innerText)})).catch(()=>null)});console.log(JSON.stringify(result.at(-1)));}
 }
 for(const [path,kind] of [["/produkty?s=TN2510&type=renovated","renovated"],["/produkty?s=LC527&type=compatible","compatible"]]){
  try{
   await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:30000});
   const r=page.locator("article.tm-product-row--"+kind).first();
   await r.locator(".tm-variant-c-badge").waitFor({state:"visible"});
   assert.match(await r.locator(".tm-variant-c-badge").innerText(),/VÝHODNÁ VOĽBA SKLADOM/);
   assert.match(await r.locator(".tm-stock-dot").innerText(),/Skladom/);
   assert.equal(await r.locator(".tm-variant-c-badge").evaluate(e=>getComputedStyle(e).backgroundColor),"rgb(255, 211, 78)");
   assert.equal(await page.locator("article.tm-product-row--"+kind+" .is-backorder").locator("..").locator(".tm-variant-c-badge").count(),0);
   result.push({engine,width,path,status:"PASS",verification:"stocked recommendation remains gold"});
   console.log(JSON.stringify(result.at(-1)));
  }catch(e){result.push({engine,width,path,status:"FAIL",message:String(e.message).slice(0,600)});console.log(JSON.stringify(result.at(-1)));}
 }
 await browser.close();
}
console.log(JSON.stringify({scenarios:result.length,pass:result.filter(r=>r.status==="PASS").length,fail:result.filter(r=>r.status==="FAIL").length,realOrders:0,realPayments:0}));
if(result.some(r=>r.status==="FAIL"))process.exitCode=2;
