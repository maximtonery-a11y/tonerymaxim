import assert from "node:assert/strict";
const {chromium,webkit}=await import(process.env.TM_PLAYWRIGHT_MODULE);
const origin="https://www.tonerymaxim.sk";
const candidates=[];
const issues=[];
const available=p=>p.stock_status==="instock" && (p.stock_quantity==null||p.stock_quantity===""||Number(p.stock_quantity)>0);
const amount=p=> Math.round(Number(p.price)*100);
const yieldOf=p=>{
 if (/cmyk/i.test(p.color||"")) return null;
 const s=String(p.capacity||p.yield||p.page_yield||"").replace(/[\u00a0\u202f]/g," ");
 const m=s.match(/^(\d+(?: \d{3})*)\s*(?:str(?:án|an|any|\.)?|pages?)?$/i);
 return m?Number(m[1].replace(/ /g,"")):null;
};
const ratio=p=>yieldOf(p)>0?amount(p)/yieldOf(p)*10:null;
const short=p=>({id:p.id,name:p.name,slug:p.slug,price:Number(p.price),capacity:p.capacity,stock:p.stock_status,qty:p.stock_quantity,euroPer1000:ratio(p),badge:p.catalog_variant?.badge||null,reason:p.catalog_variant?.title||null,text:p.catalog_variant?.text||null});
const log=(event,data)=>console.log(JSON.stringify({event,...data}));
const api=async(params)=>{
 const u=new URL("/api/products",origin); Object.entries(params).forEach(([k,v])=>u.searchParams.set(k,String(v)));
 const r=await fetch(u,{signal:AbortSignal.timeout(20000),headers:{"accept":"application/json"}});
 if(!r.ok)throw Error("API "+r.status+" "+u.pathname);
 const j=await r.json(); if(!j.ok||!Array.isArray(j.products))throw Error("Invalid public catalogue response");
 return j;
};
const groupsOf=rows=>{
 const groups=new Map();
 for(const p of rows){const key=p.catalog_variant?.groupKey;if(!key)continue;
 if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
 return groups;
};
for(const type of ["renovated","compatible"]){
 const rows=[]; let first;
 for(let page=1;page<=24;page++){
   const j=await api({type,per_page:96,page}); if(!first)first=j;
   rows.push(...j.products);
   if(page>=j.total_pages)break;
   // Low rate, sequential public API reads only.
   await new Promise(r=>setTimeout(r,150));
 }
 const groups=groupsOf(rows);
 const s={type,products:rows.length,total:first.total,pages:first.total_pages,cache:first.cache_generated_at,groups:0,stockedWinners:0,stockFallbacks:0,allOrder:0,independentSingleGroups:0,independentFallbacks:0,unknownOrMixed:0};
 for(const [key,g] of groups){
   if(g.length!==g[0].catalog_variant.count||g.length<2)continue;
   ++s.groups;
   const stocked=g.filter(available),unavailable=g.filter(p=>!available(p)),badges=g.filter(p=>p.catalog_variant?.badge);
   if(!stocked.length)s.allOrder++;
   if(badges.some(p=>!available(p)))issues.push({type,key,error:"badge on unavailable",rows:g.map(short)});
   if(stocked.some(p=>g.indexOf(p)>g.findIndex(q=>!available(q))&&unavailable.length))issues.push({type,key,error:"stock order",rows:g.map(short)});
   if(badges.length)s.stockedWinners++;
   const fallback=badges.find(p=>p.catalog_variant.badge==="VÝHODNÁ VOĽBA SKLADOM");
   if(fallback){s.stockFallbacks++;candidates.push({type,scenario:"fallback",key,group:g,winner:fallback});}
   if(!fallback&&badges.length)candidates.push({type,scenario:"normal",key,group:g,winner:badges[0]});
   if(!stocked.length)candidates.push({type,scenario:"all-order",key,group:g,winner:null});
   if(g.every(p=>ratio(p)!=null)){
    ++s.independentSingleGroups;
    const min=(xs)=>Math.min(...xs.map(ratio));
    if(stocked.length){
     const best=min(stocked);
     if(Math.abs(ratio(stocked[0])-best)>1e-8)issues.push({type,key,error:"wrong available cost/page ordering",rows:g.map(short)});
     if(unavailable.length&&min(unavailable)<best-1e-8){
       s.independentFallbacks++;
       if(!fallback)issues.push({type,key,error:"cheaper unavailable, no available fallback badge",rows:g.map(short)});
     }
    }
   } else ++s.unknownOrMixed;
 }
 log("scan",s);
 log("examples",{type,examples:candidates.filter(c=>c.type===type&&(c.scenario==="fallback"||c.scenario==="normal")).slice(0,7).map(c=>({scenario:c.scenario,key:c.key,rows:c.group.map(short)}))});
}
log("audit-issues",{count:issues.length,examples:issues.slice(0,16)});
const chosen=[];
for(const type of ["renovated","compatible"]){
 for(const scenario of ["fallback","normal","all-order"]){
   for(const c of candidates.filter(c=>c.type===type&&c.scenario===scenario)){
    // Search with actual group family; only select when the same SKU group is present within first 12 rows, exactly as UI.
    const family=c.key.split("|")[2];
    if(!family||family.includes("/"))continue;
    const q=family.toUpperCase();
    const res=await api({s:q,type,per_page:96});
    const ids=new Set(c.group.map(p=>p.id));
    const hits=res.products.filter(p=>ids.has(p.id));
    if(hits.length!==c.group.length||hits.some(p=>res.products.indexOf(p)>=12))continue;
    const actualBadges=hits.filter(p=>p.catalog_variant?.badge);
    if(c.winner&& !actualBadges.some(p=>p.id===c.winner.id))continue;
    if(!c.winner&&actualBadges.length)continue;
    chosen.push({...c,query:q,apiGroup:hits,path:"/produkty?"+new URLSearchParams({s:q,type})});break;
   }
 }
}
log("selected-cases",{cases:chosen.map(c=>({type:c.type,scenario:c.scenario,path:c.path,rows:c.apiGroup.map(short)}))});
function toolbarCheck(){
 const el=document.querySelector(".tm-list-actions");
 if(!el)return null;
 const field=(s)=>{const a=el.querySelector(s);if(!a)return null;const r=a.getBoundingClientRect();const style=getComputedStyle(a);return {text:a.innerText||a.options?.[a.selectedIndex]?.text||"",width:Math.round(r.width),height:Math.round(r.height),x:Math.round(r.x),y:Math.round(r.y),scroll:a.scrollWidth,client:a.clientWidth,display:style.display,widthStyle:style.width,flex:style.flex,whiteSpace:style.whiteSpace}};
 return {width:Math.round(el.getBoundingClientRect().width),count:field(".tm-list-count"),stock:field(".tm-list-stock"),filter:field(".tm-list-more > button"),sort:field("select"),overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth)};
}
const browserChecks=[];
for(const [engine,browserType,width,height] of [["chromium",chromium,1920,900],["chromium",chromium,1440,900],["chromium",chromium,390,844],["chromium",chromium,320,720],["webkit",webkit,390,844]]){
 const browser=await browserType.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,deviceScaleFactor:1});
 const page=await ctx.newPage();const errors=[]; page.on("pageerror",e=>errors.push(String(e.message).slice(0,200)));
 for(const c of chosen){
   try{
    await page.goto(origin+c.path,{waitUntil:"domcontentloaded",timeout:30000});
    const first=c.apiGroup[0]; const row=page.locator("article.tm-product-row").filter({has:page.locator('a[href="/produkt/'+first.slug+'"]')});
    await row.first().waitFor({state:"visible",timeout:12000});
    if(c.winner)await row.first().locator(".tm-variant-c-badge").waitFor({state:"visible",timeout:12000});
    const real=await page.locator("article.tm-product-row").evaluateAll((rs,slugs)=>rs.map((r,i)=>{
      const a=[...r.querySelectorAll("a[href]")].find(a=>slugs.includes(a.getAttribute("href")?.split("/").pop()));
      if(!a)return null;const b=r.querySelector(".tm-variant-c-badge");return {slug:a.getAttribute("href").split("/").pop(),index:i,stock:r.querySelector(".tm-stock-dot")?.innerText,badge:b?.innerText||null,color:b?getComputedStyle(b).backgroundColor:null,reason:r.querySelector(".tm-variant-c-reason")?.innerText||null,eta:r.querySelector(".tm-catalog-eta")?.innerText||null,net:r.querySelector(".tm-net-price")?.innerText||null,unit:r.querySelector(".tm-cost-per-page")?.innerText||null};
    }).filter(Boolean),c.apiGroup.map(p=>p.slug));
    const over=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth));
    assert.deepEqual(real.map(x=>x.slug),c.apiGroup.map(p=>p.slug));
    assert.equal(over,0);
    for(let i=0;i<real.length;i++){
     const x=real[i],p=c.apiGroup[i]; assert.equal(x.stock?.startsWith("Skladom"),available(p));
     if(p.catalog_variant?.badge){assert.match(x.badge,/ODPORÚČAME/);assert.equal(x.color,"rgb(255, 211, 78)");}
     else assert.equal(x.badge,null);
     if(!available(p))assert.match(x.eta,/3–10 pracovných dní/);
    }
    const bar=await page.evaluate(toolbarCheck);
    browserChecks.push({type:c.type,scenario:c.scenario,engine,width,status:"PASS"});
    log("browser-case",{type:c.type,scenario:c.scenario,path:c.path,engine,width,rows:real,toolbar:bar,overflow:over});
   }catch(e){browserChecks.push({type:c.type,scenario:c.scenario,engine,width,status:"FAIL",message:String(e.message).slice(0,500)});log("browser-case-failure",browserChecks.at(-1));}
 }
 // Reproduce header defect on both known routes, inspect actual rendered geometry and actual sorting.
 for(const path of ["/produkty?s=W1106","/tlaciarne/hp/hp-laser-107a"]){
  try{
   await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:30000});
   await page.locator(".tm-list-actions select").waitFor({state:"visible"});
   const before=await page.evaluate(toolbarCheck);
   log("toolbar",{path,engine,width,before,quality:before?.sort?.width>=135&&before?.count?.width>=80&&before?.stock?.width>=75&&before?.overflow===0?"PASS":"LAYOUT FAIL"});
   // Read-only UI sorting; no order/cart requests.
   const sel=page.locator(".tm-list-actions select");
   await sel.selectOption("cheap");
   await page.waitForFunction(()=>document.querySelector(".tm-list-actions select")?.value==="cheap"&&new URL(location.href).searchParams.get("sort")==="cheap",{},{timeout:12000});
   log("sort",{path,engine,width,selection:"cheap",status:"PASS",url:new URL(page.url()).search});
  }catch(e){log("toolbar-error",{path,engine,width,message:String(e.message).slice(0,500)});}
 }
 log("page-errors",{engine,width,errors});await browser.close();
}
log("summary",{chosen:chosen.map(c=>[c.type,c.scenario,c.query]),issues:issues.length,browserChecks});
if(browserChecks.some(c=>c.status==="FAIL"))process.exitCode=2;
