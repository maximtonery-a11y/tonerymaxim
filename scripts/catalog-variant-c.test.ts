import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogVariantC, catalogVariantHint } from '../src/lib/catalog-variant-c.ts';

import { productPrinterNames } from '../src/lib/product-presentation.ts';
import { indexPrinterModels, findPrinterModel } from '../src/scripts/product-printer-check.js';

test('listing and detail count real models once and offer suffixes for a family search',()=>{
  const models=['Brother MFC-L2712DN','Brother MFC-L2712DW'];
  const product={compatible_printers:models, printers:[{name:'brother  mfc-l2712dn'},null], product_type_key:'compatible'};
  const names=productPrinterNames(product);
  assert.deepEqual(names, models);
  assert.deepEqual(productPrinterNames({printer_models: models.join('; ')}),models);
  const index=indexPrinterModels(names,product);
  assert.deepEqual(findPrinterModel(index,'MFC-L2712'),{state:'choose',choices:models});
  assert.equal(findPrinterModel(index,models[1]).state,'listed');
});

const canon=(id:number, code:string, color:string, capacity:string, price:number, patch:Record<string,unknown>={})=>({
  id, sku:'VC-'+id, slug:'variant-c-'+id, name:'Canon CRG-067'+code+' '+color+' kompatibilný toner',
  product_brand:'Canon', product_type_key:'compatible', color, capacity, price,
  compatible_printers:['Canon i-SENSYS LBP631CW','Canon i-SENSYS MF655Cdw'],
  stock_status:'instock', stock_quantity:10, description:'S čipom', ...patch,
});
const pack=(id:number, high:boolean, price:number, stock:boolean)=>canon(id,high?'H':'','CMYK',
  'Čierna: '+(high?3130:1350)+' strán; Azúrová: '+(high?2350:1250)+' strán; Purpurová: '+(high?2350:1250)+' strán; Žltá: '+(high?2350:1250)+' strán',price,
  {name:'Canon CRG-067'+(high?'H':'')+' CMYK kompatibilná sada tonerov (4 ks)',stock_status:stock?'instock':'outofstock'});
const skuOrder=(rows:any[])=>rows.map(p=>p.id);
test('Canon: stocked better set, then grouped black/cyan/magenta/yellow capacity variants',()=>{
  const base=pack(1,false,94.53,false), h=pack(2,true,95.26,true);
  const a=canon(3,'BK','Čierna','1350 strán',26.19), b=canon(4,'HBK','Čierna','3130 strán',26.46);
  const c=canon(5,'C','Azúrová','1250 strán',26.22), d=canon(6,'HC','Azúrová','2350 strán',26.46);
  const e=canon(7,'M','Purpurová','1250 strán',26.01,{stock_quantity:0}), f=canon(8,'HM','Purpurová','2350 strán',26.46);
  const g=canon(9,'Y','Žltá','1250 strán',26.61), j=canon(10,'HY','Žltá','2350 strán',26.46);
  const original={...b,id:11,sku:'ORIG',slug:'original',product_type_key:'original'};
  const rows=[base,h,a,c,g,e,b,d,f,j,original];
  const r=catalogVariantC(rows,false,true);
  assert.deepEqual(skuOrder(r.products),[2,1,4,3,6,5,8,7,10,9,11]);
  assert.match(r.info.get(h)?.badge||'',/NAJVÝHODNEJŠIA SADA/);
  assert.match(r.info.get(h)?.title||'',/0,73/);
  assert.match(r.info.get(h)?.text||'',/1\s780.+1\s100/);
  assert.match(r.info.get(b)?.badge||'',/ODPORÚČAME/);
  assert.equal(r.info.get(original),undefined);
  assert.equal(catalogVariantHint(base,rows,r.info.get(base)),undefined);
  assert.deepEqual(skuOrder(rows),[1,2,3,5,9,7,4,6,8,10,11]);
  assert.deepEqual(catalogVariantC(rows,true).products,rows);
});
test('HP XXL with smaller verified printer range is factual and conditional, not universal',()=>{
  const models=['HP LaserJet Pro M118dw','HP LaserJet Pro MFP M148fdw'];
  const hp=(id:number, suffix:string,pages:number,price:number,patch={})=>({
    ...canon(id,'BK','Čierna',pages+' strán',price),
    name:'HP W1106'+suffix+' (106'+suffix+') čierny kompatibilný toner',
    product_brand:'HP',compatible_printers:models,...patch,
  });
  const a=hp(1,'A',1000,16.32), x=hp(2,'X',3000,17.55), xxl=hp(3,'XXL',5000,18.48,{compatible_printers:[models[0]],description:''});
  const r=catalogVariantC([a,x,xxl],false,true);
  assert.deepEqual(skuOrder(r.products),[3,2,1]);
  assert.equal(r.info.get(xxl)?.badge,'NAJNIŽŠIA CENA TLAČE');
  assert.equal(r.info.get(xxl)?.verifyModel,true);
  assert.match(r.info.get(xxl)?.title||'',/4\s000 strán viac za 2,16\s*€ navyše/);
  assert.equal(r.info.get(xxl)?.text,undefined);
  const unavailable={...xxl,stock_quantity:0};
  const fallback=catalogVariantC([a,x,unavailable]);
  assert.deepEqual(skuOrder(fallback.products),[2,1,3]);
  assert.equal(fallback.info.get(x)?.badge,"VÝHODNÁ VOĽBA SKLADOM");
  assert.equal(fallback.info.get(x)?.title,"Najnižšie náklady zo skladových variantov");
  assert.equal(fallback.info.get(unavailable)?.badge,undefined);
});
test('both sets in stock: better yield economics first; neither stock: no recommendation; explicit stock order remains',()=>{
  const a=pack(1,false,94.53,true), b=pack(2,true,95.26,true);
  const both=catalogVariantC([a,b]);
  assert.deepEqual(skuOrder(both.products),[2,1]);
  assert.match(both.info.get(b)?.badge||'',/NAJVÝHODNEJŠIA SADA/);
  const noA={...a,stock_status:'outofstock'}, noB={...b,stock_status:'outofstock'};
  const none=catalogVariantC([noA,noB]);
  assert.equal(none.info.get(noB)?.badge,undefined);
  const lowStock={...a,stock_status:'instock',stock_quantity:0};
  assert.deepEqual(skuOrder(catalogVariantC([lowStock,b]).products),[2,1]);
});
test('partial/disjoint models, mixed kind and specials cannot gain a misleading recommendation',()=>{
  const a=canon(1,'BK','Čierna','1350 strán',26.19);
  const b=canon(2,'HBK','Čierna','3130 strán',26.46,{compatible_printers:['Canon i-SENSYS MF752Cdw']});
  assert.equal(catalogVariantC([a,b]).info.size,0);
  const chip={...b,compatible_printers:a.compatible_printers,name:b.name+' bez čipu'};
  assert.equal(catalogVariantC([a,chip]).info.size,0);
  const missing={...b,compatible_printers:a.compatible_printers,capacity:'Neuvedené'};
  const r=catalogVariantC([a,missing]);
  assert.equal(r.info.get(a)?.badge,undefined);
  const wrongPack={...pack(3,true,95.26,true),capacity:'Čierna: 3130 strán; Azúrová: 2350 strán; Purpurová: 2350 strán; Žltá: 300 strán'};
  const low=pack(4,false,94.53,true);
  const mixed=catalogVariantC([low,wrongPack]);
  assert.equal(mixed.info.get(wrongPack)?.badge,undefined);
  assert.equal(mixed.info.get(low)?.badge,undefined);
  const partial={...pack(5,true,95.26,true),compatible_printers:[low.compatible_printers[0]]};
  const restricted=catalogVariantC([low,partial]);
  assert.equal(restricted.info.get(partial)?.badge,undefined);
  assert.equal(restricted.info.get(low)?.badge,undefined);
});
test('renovated follows the same rules without changing original product positions or identities',()=>{
  const a=canon(1,'BK','Čierna','1350 strán',28,{product_type_key:'renovated'});
  const b=canon(2,'HBK','Čierna','3130 strán',32,{product_type_key:'renovated'});
  const original={...a,id:3,sku:'orig',slug:'orig',product_type_key:'original'};
  const r=catalogVariantC([original,a,b]);
  assert.deepEqual(r.products,[original,b,a]);
  assert.equal(r.products[1],b);
  assert.equal(r.info.get(original),undefined);
  assert.match(r.info.get(b)?.badge||'',/ODPORÚČAME/);
});


import { catalogDelivery, netCatalogPrice, pageCostFacts } from '../src/lib/catalog-row-facts.ts';
import { catalogTypeCounts, catalogSelectableTypeCounts, refineProducts } from '../src/lib/catalog-choice.ts';
test("gold price and delivery facts: gross unchanged, shared VAT rounding, no invented dates or yields",()=>{
  assert.equal(netCatalogPrice(18.48),15.02);
  assert.equal(netCatalogPrice(95.26),77.45);
  assert.equal(netCatalogPrice(undefined),null);
  assert.match(pageCostFacts(18.48,5000)?.unit||"",/3,70/);
  assert.deepEqual(pageCostFacts(12.39,3000),{unit:"4,13 € / 1 000 strán"});
  assert.equal(pageCostFacts(95.26,0),null);
  const date=new Date("2026-12-30T12:30:00+01:00");
  assert.match(catalogDelivery(true,date).estimate,/5. 1. 2027.*7. 1. 2027/);
  assert.deepEqual(catalogDelivery(false,date),{title:"3–10 pracovných dní",detail:"",estimate:"3–10 pracovných dní"});
});
test("shared type counts are computed before pagination and keep other filters",()=>{
  const a=canon(1,"BK","Čierna","1350 strán",26.19), b={...a,id:2,product_type_key:"original"}, c={...a,id:3,stock_status:"outofstock"};
  const all=[a,b,c];
  assert.deepEqual(catalogTypeCounts(all),{all:3,compatible:2,original:1,renovated:0});
  const params=new URLSearchParams("type=compatible&stock=instock");
  const selected=refineProducts(all,params);
  assert.deepEqual(catalogSelectableTypeCounts(all,selected,params,true),{all:2,compatible:1,original:1,renovated:0});
});

import { desktopCatalogFactsHtml, desktopPageYield, desktopCatalogueNameHtml } from '../src/scripts/catalog-desktop-facts.js';
import { desktopCatalogQuantityModel, desktopCatalogQuantityHtml, catalogQuantityHtml } from '../src/scripts/catalog-quantity.js';
import { lineEstimate } from '../src/scripts/product-estimate.js';
test('approved PC purchase: stock and backorder offer, existing limit, exact discount math and HP+ facts',()=>{
  const p={sku:'HP142',name:'HP W1420XL čierny kompatibilný toner nefunguje v HP+',color:'Čierna',capacity:'2 000 strán',page_yield:'2000',price:20.28,product_type_key:'compatible',stock_status:'outofstock',stock_quantity:0};
  assert.deepEqual(desktopCatalogQuantityModel(p),{price:20.28,max:99,bulk:true});
  assert.match(desktopCatalogQuantityHtml(p),/2–3 ks.*−10 %.*4\+ ks.*−25 %/);
  assert.equal(catalogQuantityHtml(p),'','mobile UI unchanged');
  assert.equal(desktopPageYield(p),2000);
  assert.match(desktopCatalogFactsHtml(p,'#111827'),/Za 1 000 strán.*10,14 €/);
  assert.match(desktopCatalogFactsHtml({...p,capacity:'',page_yield:'2000'},'#111827'),/2\s000 strán/);
  assert.match(desktopCatalogFactsHtml({...p,name:'CMYK sada tonerov',color:'CMYK',capacity:'Čierna: 3500 strán; Azúrová: 2500 strán; Purpurová: 2500 strán; Žltá: 2500 strán'},'#111827'),/Čierna 3500 strán\s+C, M, Y po 2500 strán/);
  assert.match(desktopCatalogFactsHtml({...p,name:'CMYK sada tonerov',color:'CMYK'},'#111827'),/data-pc-wide-capacity/);
  assert.doesNotMatch(desktopCatalogFactsHtml(p,'#111827'),/data-pc-wide-capacity/);
  assert.match(desktopCatalogueNameHtml(p.name),/tm-pc-hp-warning.*nefunguje v HP\+/);
  assert.equal(desktopPageYield({...p,name:'CMYK sada tonerov',color:'CMYK'}),0);
  assert.equal(desktopPageYield({...p,name:'HP náplň',page_yield:'10 ml'}),0);
  assert.deepEqual(desktopCatalogQuantityModel({...p,stock_status:'instock',stock_quantity:3}),{price:20.28,max:3,bulk:true});
  assert.match(desktopCatalogQuantityHtml({...p,stock_status:'instock',stock_quantity:3}),/data-pc-qty="4" aria-pressed="false" disabled/);
  assert.equal(desktopCatalogQuantityModel({...p,product_type_key:'original',name:'HP originál'})?.bulk,false);
  assert.equal(desktopCatalogQuantityModel({...p,sku:''}),null);
  assert.equal(lineEstimate(20.28,4,true).total,6084);
  assert.equal(lineEstimate(20.28,4,true).discount,2028);
  assert.equal(lineEstimate(20.28,5,true).total,7605);
});

import { packContents, unitLabel } from '../src/lib/purchase-units.ts';
test('quantity tiers respect stock and distinguish sale units from toner contents', () => {
  const product = { name:'Brother TN-2421', sku:'T', product_type_key:'compatible', stock_status:'instock', stock_quantity:4, price:12.39 };
  const promo = catalogQuantityHtml(product);
  assert.match(promo, /tm-tier-standard">2–3 ks <b>−10 %/);
  assert.match(promo, /tm-tier-best">4\+ ks <b>−25 %/);
  assert.match(promo, /value="4">4 ks · 37,17/);
  assert.doesNotMatch(catalogQuantityHtml({...product,stock_quantity:2}), /2–3|tm-tier-best/);
  assert.equal(catalogQuantityHtml({...product,stock_quantity:1}), '');
  const pack = {...product, name:'Canon CRG-075H CMYK kompatibilná sada tonerov (4 ks)'};
  assert.match(catalogQuantityHtml(pack), /4\+ sady/);
  assert.match(desktopCatalogQuantityHtml(pack), /1 sada.*2–3 sady.*4\+ sady/);
  assert.equal(packContents(pack,4), '4 sady · 16 tonerov');
  assert.equal(packContents({name:'Sada tonerov'},4), '');
  assert.equal(packContents({name:'Sada náplní (4 ks)'},4), '');
  assert.equal(unitLabel(true,1,true),'sadu');
  assert.equal(unitLabel(true,5),'sád');
});
