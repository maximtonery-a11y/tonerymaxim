import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPrinterIndex } from '../src/pages/api/printers.ts';
import { isPrinterDevice, isPrinterSupply } from '../src/lib/printer-offers.ts';
import { findPrinterEntity, printerEntities } from '../src/lib/seo-catalog.ts';
import { purchaseHint } from '../src/lib/purchase-options.ts';
import { candidateProfile } from '../src/lib/product-alternatives.ts';
import { catalogThumbnail, smallProductPhoto } from '../src/lib/catalog-thumbnail.ts';
import { drumNotice } from '../src/lib/product-presentation.ts';

const toner = (id:number, name:string, patch:Record<string,unknown> = {}):any => ({
  id, name, sku:String(id), slug:"test-"+id, product_type_key:"compatible", price:14.34, stock_status:"instock",
  compatible_printers:["Brother DCP-L2512D"], product_brand:"Brother", color:"Čierna", capacity:"3 000 strán", ...patch,
});

test("model counts exclude hardware and special variants, independent of cache warmup", () => {
  const samsung = (id:number,model:string,patch={})=>toner(id,"Samsung MLT-D101S čierny kompatibilný toner",{
    product_brand:"Samsung",compatible_printers:["Samsung ML-"+model],...patch});
  const data = [samsung(1,"2165"),samsung(2,"2165W"),samsung(3,"2165",{description:"bez čipu"}),
    samsung(4,"2165",{product_type_key:"product",name:"Samsung ML-2165 laserová tlačiareň"})];
  const count = ()=>findPrinterEntity(data,"samsung","samsung-ml-2165")?.products.filter(isPrinterSupply).length;
  assert.equal(count(),2);
  assert.equal(buildPrinterIndex(data)[0].product_count,2);
  assert.ok(printerEntities(data).every(p=>p.products.filter(isPrinterSupply).length===2));
  assert.equal(count(),2);
  assert.ok(isPrinterDevice({product_type_key:"product",name:"HP LaserJet M110w (7MD66F). Čiernobiela laserová tlačiareň"}));
  assert.equal(isPrinterDevice({product_type_key:"original",name:"HP toner pre tlačiareň"}),false);
});

test("stock hint never substitutes a drum, wrong model, zero price or lower yield", () => {
  const a=toner(10,"Brother TN-2421 čierny kompatibilný toner",{stock_status:"outofstock"});
  const b=toner(11,"Brother TN-2421 čierny renovovaný toner Patent Free",{price:41.27,product_type_key:"renovated"});
  const drum=toner(12,"Brother DR-2401 čierny kompatibilný optický valec");
  assert.match(drumNotice(drum),/Neobsahuje toner/);
  assert.equal(drumNotice(a),"");
  const hint=purchaseHint(a,[drum,b]);
  assert.equal(hint?.slug,b.slug);
  assert.equal(hint?.stockAlternative,true);
  assert.equal(hint?.title,"Potrebujete toner skôr?");
  assert.match(hint!.text,/Renovovaný variant skladom za 41,27\s€$/);
  for(const bad of [drum,{...b,price:0},{...b,stock_quantity:0},{...b,capacity:"1 000 strán"},{...b,compatible_printers:["Brother HL-L2312D"]}])
    assert.equal(purchaseHint(a,[bad]),undefined);
});

test("the Canon upgrade checks every colour, pack, model, price, chip and stock", () => {
  const pack=(id:number,suffix:string,price:number,k:number,c:number)=>toner(id,"Canon CRG-067"+suffix+" CMYK kompatibilná sada tonerov (4 ks)",{
    color:"CMYK",price,product_brand:"Canon",description:"S čipom",compatible_printers:["Canon i-SENSYS LBP631CW"],
    capacity:"Čierna: "+k+" strán; Azúrová: "+c+" strán; Purpurová: "+c+" strán; Žltá: "+c+" strán"});
  const a=pack(20,"",94.69,1350,1250), b=pack(21,"H",95.26,3130,2350);
  const hint=purchaseHint(a,[a,b]);
  assert.match(hint?.title||"",/0,57/);
  assert.match(hint?.text||"",/1\s780.+1\s100/);
  for(const patch of [{description:""},{description:"Bez čipu"},{price:200},{stock_status:"outofstock"},{capacity:b.capacity.replace("Žltá: 2350","Žltá: 1200")},{compatible_printers:[]}])
    assert.equal(purchaseHint(a,[{...b,...patch}]),undefined);
});

test("spaced volumes stay in ml, unknown images use the existing fallback", () => {
  assert.equal(candidateProfile(toner(30,"HP Universal Ink žltý 1 000 ml",{capacity:"1 000 ml"})).ml,1000);
  assert.equal(catalogThumbnail("https://example.invalid/other.jpg"),undefined);
  const src=readFileSync("src/lib/catalog-thumbnail.ts","utf8");
  for (const [url] of src.matchAll(/https:\/\/[^"]+/g)) {
    const file=catalogThumbnail(url)!;
    assert.equal(smallProductPhoto(url),file);
    assert.equal(readFileSync("public"+file).toString("ascii",8,12),"WEBP");
  }
});

test("only known square Woo exports use the 300px fallback", () => {
  const url="https://www.coloriq.store/wp-content/uploads/2026/04/123-v7-"+"a".repeat(32)+".jpg";
  assert.equal(smallProductPhoto(url),url.slice(0,-4)+"-300x300.jpg");
  for (const other of [url+"?new",url.replace("v7","v8"),url.replace(".store",".store.invalid"),url.replace(".jpg",".png"),"/images/logo.svg"])
    assert.equal(smallProductPhoto(other),undefined);
});

// Variant C shares the same release search test gate.
import "./catalog-variant-c.test.ts";
