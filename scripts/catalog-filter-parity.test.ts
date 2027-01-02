import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogCategory } from '../src/lib/catalog-category.ts';
import { catalogListQuery, catalogListSelection, catalogListFacets } from '../src/lib/catalog-list-query.ts';
import { groups, matchesChoice, parsePicks } from '../src/lib/catalog-choice.ts';
import { normalize } from '../src/lib/tm-products-cache.ts';
import { storefrontLandingProducts } from '../src/lib/seo-catalog.ts';
import { GET } from '../src/pages/api/products.ts';

const raw = [
  {"name":"HP 3YM60AE (305) trojfarebná originálna atramentová náplň","sku":"047443","slug":"hp-3ym60ae-no-305-tri-color-originalna-atramentova-napln","oem_codes":"3YM60AE","product_type_key":"original","color":"Trojfarebná","product_brand":"HP","id":1,"stock_quantity":128,"stock_status":"instock","price":20,"compatible_printers":["HP DeskJet 2710"]},
  {"name":"HP 3YM61AE (305) čierna originálna atramentová náplň","sku":"047441","slug":"hp-3ym61ae-no-305-black-originalna-atramentova-napln","oem_codes":"3YM61AE","product_type_key":"original","color":"Čierna","product_brand":"HP","id":2,"stock_quantity":12,"stock_status":"instock","price":21,"compatible_printers":["HP DeskJet 2710"]},
  {"name":"HP 3YM62AE (305XL) čierna originálna atramentová náplň","sku":"047442","slug":"hp-3ym62ae-no-305xl-black-originalna-atramentova-napln","oem_codes":"3YM62AE","product_type_key":"original","color":"Čierna","product_brand":"HP","id":3,"stock_quantity":8,"stock_status":"instock","price":22,"compatible_printers":["HP DeskJet 2710"]},
  {"name":"HP 3YM63AE (305XL) trojfarebná originálna atramentová náplň","sku":"047444","slug":"hp-3ym63ae-no-305xl-tri-color-originalna-atramentova-napln","oem_codes":"3YM63AE","product_type_key":"original","color":"Trojfarebná","product_brand":"HP","id":4,"stock_quantity":0,"stock_status":"instock","price":23,"compatible_printers":["HP DeskJet 2710"]},
  {"name":"HP 3YM62AE (305XXL) čierna renovovaná atramentová náplň","sku":"10000212","slug":"hp-3ym62ae-no-305xxl-renovovana-atramentova-napln","oem_codes":"3YM62AE","product_type_key":"renovated","color":"Čierna","product_brand":"HP","id":5,"stock_quantity":null,"stock_status":"instock","price":24,"compatible_printers":["HP DeskJet 2710"]},
  {"name":"HP 3YM63AE (305XXL) trojfarebná renovovaná atramentová náplň","sku":"10000213","slug":"hp-3ym63ae-no-305xxl-renovovana-atramentova-napln","oem_codes":"3YM63AE","product_type_key":"renovated","color":"Trojfarebná","product_brand":"HP","id":6,"stock_quantity":14,"stock_status":"instock","price":25,"compatible_printers":["HP DeskJet 2710"]},
  {"name":"HP 305X/305A / CE410X, CE411-2-3A CMYK – kompatibilná sada (4 ks)","sku":"SET-HP-305X-KOM","slug":"hp-ce410x-ce411a-ce412a-ce413a-kompatibilna-sada-4-ks","oem_codes":"CE410X, CE411A, CE412A, CE413A","product_type_key":"compatible","color":"CMYK","product_brand":"HP","id":7,"stock_quantity":15,"stock_status":"instock","price":26,"compatible_printers":["HP LaserJet Pro M451nw"]},
  {"name":"HP 305X / CE410XD – originálne čierne tonery (2 ks)","sku":"030350","slug":"hp-ce410xd-dualpack-bk-originalne-tonery","oem_codes":"CE410XD","product_type_key":"original","color":"Čierna","product_brand":"HP","id":8,"stock_quantity":2,"stock_status":"instock","price":27,"compatible_printers":["HP LaserJet Pro M451nw"]},
  {"name":"HP 305X/305A / CE410X, CE411-2-3A CMYK – renovovaná sada Patent Free (4 ks)","sku":"SET-HP-CE410X-CE411A-CE412A-CE413A-REN","slug":"hp-305x-305a-ce410x-ce411-2-3a-cmyk-renovovana-sada-patent-free-4-ks","oem_codes":"CE410X, CE411A, CE412A, CE413A","product_type_key":"renovated","color":"CMYK","product_brand":"HP","id":9,"stock_quantity":0,"stock_status":"instock","price":28,"compatible_printers":["HP LaserJet Pro M451nw"]}
];
const rows=raw.map(x=>({...x,search_text:normalize([x.name,x.sku,x.oem_codes,x.slug,x.product_brand,...x.compatible_printers].join(" "))}));
const select=(params:URLSearchParams)=>catalogListSelection(catalogListQuery(rows,params));
const ids=(products:any[])=>products.map(p=>p.id).sort((a,b)=>a-b);
const scoped=new URLSearchParams({s:'HP 305',category:'atramentove-naplne'});
async function api(params:URLSearchParams) {
  return (await GET({url:new URL('http://localhost/api/products?'+params)} as any)).json() as Promise<any>;
}

test('HP 305 catalogue has six ink offers; opening/applying filters must not add three laser offers',()=>{
  assert.deepEqual(ids(select(scoped).selected),[1,2,3,4,5,6]);
  const refined=new URLSearchParams(scoped); refined.set('refine','1');
  assert.deepEqual(ids(select(refined).selected),[1,2,3,4,5,6]);
  assert.deepEqual(select(scoped).typeCounts,{all:6,compatible:0,original:4,renovated:2});
  assert.equal(select(new URLSearchParams({s:'HP 305'})).selected.length,9);
});
test('material classification distinguishes packs, printer technologies and components',()=>{
  for (const [product,category] of [
    [{name:'HP 912 / 6ZC74AE CMYK – originálna sada (4 ks)',compatible_printers:['HP OfficeJet 8010']},'atramentove-naplne'],
    [{name:'HP 364XL / CB321EE CMYK – kompatibilná sada (4 ks)',compatible_printers:['HP DeskJet 3070A']},'atramentove-naplne'],
    [{name:'HP 711 / CZ130-1-2-3A CMYK – kompatibilná sada (4 ks)',compatible_printers:['HP DesignJet T120']},'atramentove-naplne'],
    [{name:'HP 305A / CF370AM CMY – originálna sada (3 ks)'},'tonery'],
    [{name:'Canon CRG-067 CMYK kompatibilná sada (4 ks)'},'tonery'],
    [{name:'Xerox B205 optický valec',search_text:'toner xerox b205'},'opticke-valce'],
    [{name:'HP nádoba na odpadový toner'},'ostatne-komponenty'],
    [{name:'Canon originálna sada',categories:[{name:'Atramentové náplne'}]},'atramentove-naplne'],
    [{name:'Canon PGI-29CO číry Chroma Optimizer'},'atramentove-naplne'],
  ] as const) assert.equal(catalogCategory(product),category,product.name);
});
test('shared SSR, API and facet draft agree for every meaningful combined filter, sort and page',async()=>{
  (globalThis as any).__TM_PRODUCTS_FILE_CACHE__={ok:true,version:4,generated_at:'parity-2027-01-02',total:rows.length,products:rows};
  const facetData=await api(new URLSearchParams({search:'HP 305',facets:'1'}));
  const expectedRows=catalogListFacets(catalogListQuery(rows,scoped));
  assert.deepEqual(facetData.facets,expectedRows);
  for(const category of ['','atramentove-naplne','tonery']) for(const type of ['','original','renovated','compatible','original|renovated'])
    for(const stock of ['','instock','10plus','order','expedujeme-dnes']) for(const sort of ['','cheap','stock']) {
      const params=new URLSearchParams({s:'HP 305',category,type,stock,sort,brand:'hp'});
      const selected=select(params);
      const picks=parsePicks(params);
      const count=facetData.facets.reduce((n:number,f:any)=>n+(matchesChoice(f.row,picks)?f.count:0),0);
      assert.equal(count,selected.selected.length,params.toString());
      const apiResult=await api(params);
      assert.equal(apiResult.total,count,params.toString());
      assert.deepEqual(ids(apiResult.products),ids(selected.selected),params.toString());
      const secondPage=await api(new URLSearchParams(params.toString()+'&page=2&per_page=2'));
      assert.equal(secondPage.total,count);
      assert.equal(secondPage.products.length,Math.min(2,Math.max(0,count-2)));
      for(const [key,values] of Object.entries(groups)) {
        const val=facetData.facets.find((f:any)=>f.row[key])?.row[key];
        if(!val) continue;
        const predicted=facetData.facets.reduce((n:number,f:any)=>n+(matchesChoice(f.row,picks,key)&&matchesChoice(f.row,{[key]:[val]})?f.count:0),0);
        const changed=new URLSearchParams(params); changed.set(key,val);
        assert.equal(select(changed).selected.length,predicted,values+' '+params.toString());
      }
    }
  for(const [kind,category,type] of [['toners','tonery',''],['ink','atramentove-naplne',''],['original','tonery','original'],['renovated','tonery','renovated'],['compatible','tonery','compatible']] as const){
    const params=new URLSearchParams({category,type});
    assert.deepEqual(ids(storefrontLandingProducts(rows,kind)),ids((await api(params)).products));
  }
  const printer=new URLSearchParams({printer:'HP DeskJet 2710',type:'original',stock:'instock'});
  assert.deepEqual(ids((await api(printer)).products),[1,2,3]);
});
