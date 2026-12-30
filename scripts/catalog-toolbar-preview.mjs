import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const {chromium,webkit}=await import(process.env.TM_PLAYWRIGHT_MODULE);
const css=await readFile("src/styles/products-catalog.css","utf8");
const candidate=css.slice(css.indexOf("/* Shared catalogue header:"),css.indexOf("/* Gold listing: factual delivery"));
const origin="https://www.tonerymaxim.sk";
let failures=0;
function measure(){
 const p=document.querySelector(".tm-list-actions");const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};};
 const count=p.querySelector(".tm-list-count"),stock=p.querySelector(".tm-list-stock"),sort=p.querySelector("select"),filter=p.querySelector(".tm-list-more > button");
 const s=getComputedStyle(sort),ctx=document.createElement("canvas").getContext("2d");ctx.font=s.fontWeight+" "+s.fontSize+" "+s.fontFamily;
 return {outer:rect(p),count:rect(count),stock:rect(stock),sort:rect(sort),filter:filter?rect(filter):null,sortFont:s.fontSize,maxOptionWidth:Math.max(...Array.from(sort.options,o=>ctx.measureText(o.textContent).width)),overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth)};
}
for (const [engine,browserType,width,height] of [["chromium",chromium,1920,900],["chromium",chromium,1440,900],["chromium",chromium,390,844],["chromium",chromium,320,720],["webkit",webkit,390,844]]){
 const browser=await browserType.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,deviceScaleFactor:1});
 const page=await ctx.newPage();
 for(const path of ["/produkty?s=W1106","/tlaciarne/hp/hp-laser-107a"]){
  try{
   await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:25000});await page.locator(".tm-list-actions select").waitFor();
   const before=await page.evaluate(measure);
   // Dev-only replacement of affected style declarations inside this disposable
   // page. This is not a request to modify the live server or any customer data.
   const removed=await page.evaluate(()=>{
    let n=0;
    function strip(sheet){let rules;try{rules=sheet.cssRules;}catch{return;}
      if(!rules)return;
      for(let i=rules.length-1;i>=0;i--){const r=rules[i];if(r.selectorText?.includes(".tm-list-actions")){sheet.deleteRule(i);n++;}else if(r.cssRules)strip(r);}
    }
    for(const sheet of document.styleSheets)strip(sheet);
    document.querySelector(".tm-list-stock").textContent="Iba skladom";return n;
   });
   await page.addStyleTag({content:candidate});await page.evaluate(()=>document.fonts.ready);
   const after=await page.evaluate(measure);
   const {outer,count,stock,sort,filter,maxOptionWidth}=after;
   const controlBoxes=[count,stock,sort,filter].filter(Boolean);
   assert.ok(removed>=1,"production declarations were replaced");
   assert.ok(count.w>=80&&stock.w>=80&&sort.w>=115&&sort.h>=44,"collapsed control");
   assert.ok(sort.w>=maxOptionWidth+24,"option width not sufficient");
   for(const r of controlBoxes)assert.ok(r.x>=outer.x-1&&r.right<=outer.right+1,"outside toolbar");
   for(let i=0;i<controlBoxes.length;i++)for(let j=i+1;j<controlBoxes.length;j++){let a=controlBoxes[i],b=controlBoxes[j];assert.ok(a.right<=b.x+1||b.right<=a.x+1||a.bottom<=b.y+1||b.bottom<=a.y+1,"overlap");}
   if(width>=1024)assert.ok(sort.w>=185&&stock.w<=200&&count.w>=100&&Math.abs(stock.y-sort.y)<=1);
   console.log(JSON.stringify({engine,width,path,removed,before,after,status:"PASS"}));
  }catch(e){failures++;console.log(JSON.stringify({engine,width,path,status:"FAIL",message:String(e.message)}));}
 }
 await browser.close();
}
if(failures)process.exitCode=2;
