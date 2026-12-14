import test from 'node:test';
import assert from 'node:assert/strict';
import { productFacts } from '../src/lib/ai-grounding/product-facts.ts';
const p={sku:'00123',name:'HP test',price:12.34,type:'compatible',color:'black',capacity:'1000',stock_status:'outofstock',compatible_printers:['HP M110w'],supplierCost:1,customerEmail:'private@example.test'};
test('projects only public facts and preserves SKU and stock',()=>{
 const rows=productFacts([p]);assert.equal(rows.length,1);const row=JSON.parse(rows[0]);
 assert.equal(row.sku,'00123');assert.equal(row.priceEUR,12.34);assert.equal(row.stockStatus,'outofstock');assert.deepEqual(row.compatiblePrinters,['HP M110w']);assert.equal(row.compatibilityListMayBeIncomplete,true);
 assert.equal('supplierCost' in row,false);assert.equal('customerEmail' in row,false);
});
test('rejects invalid price and identity',()=>{assert.deepEqual(productFacts([null,{...p,price:NaN},{...p,price:0},{...p,price:'12'},{...p,sku:''}]),[]);});
test('bounds offers and printer lists without asserting missing compatibility',()=>{const rows=productFacts(Array.from({length:12},()=>({...p,compatible_printers:Array.from({length:50},(_,i)=>'model '+i)})));assert.equal(rows.length,8);assert.equal(JSON.parse(rows[0]).compatiblePrinters.length,30);assert.equal(JSON.parse(rows[0]).compatibilityListMayBeIncomplete,true);});
