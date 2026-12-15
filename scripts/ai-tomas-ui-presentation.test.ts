import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {catalogOfferAvailability,storefrontStockText} from '../src/lib/product-availability.ts';
import {customerProductLabel} from '../src/lib/ai-product-label.ts';

function renderer(){
 const names=['renderCommerceResults','renderSafeProducts','productOfferCard','appendAiContent','attachFeedback','webResultsUrl','isInkOffer','escapeHtml','textToHtml','isAiInStock','aiStockLabel'];
 const source=readFileSync(new URL('../src/scripts/ai-sales-assistant.js',import.meta.url),'utf8');
 const ast=ts.createSourceFile('assistant.js',source,ts.ScriptTarget.Latest,true),functions:string[]=[];
 const visit=(node:ts.Node)=>{if(ts.isFunctionDeclaration(node)&&node.name&&names.includes(node.name.text))functions.push(node.getText(ast));ts.forEachChild(node,visit);};visit(ast);assert.equal(functions.length,names.length);
 const messages:any[]=[];
 const element=()=>{
  let html='';const children:any[]=[],attributes=new Set<string>();
  return {children,get innerHTML():string{return html+children.map(child=>child.innerHTML).join('');},set innerHTML(value:string){html=String(value);children.length=0;},
   appendChild:(child:any)=>children.push(child),setAttribute:(name:string)=>attributes.add(name),hasAttribute:(name:string)=>attributes.has(name),
   querySelector:(selector:string)=>selector==='[data-ai-feedback]'?children.find(child=>child.hasAttribute('data-ai-feedback'))||null:null,
   querySelectorAll:()=>[],addEventListener:()=>{},dataset:{}};
 };
 const addMessage=(_role:string,html:string)=>{const node=element();node.innerHTML=html;messages.push(node);return node;};
 const noop=()=>{};
 const scope={document:{createElement:element},state:{lastQuestion:'čo to píšeš?',commerceState:{lastProductQuery:'13264'}},
  addMessage,autoPanelSize:noop,trackEvent:noop,saveCommerceSession:noop,wireAvailability:noop,quantityChooser:noop,
  allowedAiProducts:(products:any[])=>products,catalogOfferAvailability,storefrontStockText,isCalendarProduct:()=>false,
  aiColor:(p:any)=>p.color||'',aiType:(p:any)=>p.type||'compatible',aiTypeLabel:()=> 'Kompatibilný',aiColorLabel:(color:string)=>color,
  aiText:(value:unknown)=>String(value||''),aiImage:()=>'',safeProductUrl:()=>'/produkt/hp-cf259x',
  money:(value:number)=>`${value.toFixed(2)} €`,costPerPageText:()=>'',costPerPage:()=>0,parseCapacity:()=>0,isHighCapacity:()=>false};
 const code=ts.transpileModule(functions.join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const api=vm.runInNewContext(code+';({renderCommerceResults,attachFeedback,textToHtml,aiStockLabel})',scope);
 return {api,messages,addMessage};
}
const product={id:13264,sku:'13264',name:'HP CF259X (59X) čierny kompatibilný toner',price:33.72,type:'compatible',color:'black',stock_status:'instock'};

test('ponuka má jednu odpoveď, jeden úvod a hodnotenie až pod produktmi',()=>{
 const {api,messages,addMessage}=renderer();const target=addMessage('bot','<p><b>V našej ponuke máme tieto produkty:</b></p>');
 api.renderCommerceResults({products:[product],queryLabel:'13264'},{target});api.attachFeedback(target,'Ukáž toner.','V našej ponuke máme tieto produkty:');
 assert.equal(messages.length,1);const html=target.innerHTML;
 assert.equal((html.match(/V našej ponuke máme tieto produkty:/g)||[]).length,1);
 assert.doesNotMatch(html,/Naša ponuka pre|Našiel som tieto možnosti|<b>13264<\/b>|<p><b><\/b><\/p>/);
 assert.match(html,/href="\/produkty\?s=13264"/);assert.match(html,/HP CF259X/);assert.match(html,/33\.72/);assert.equal((html.match(/Pomohla odpoveď/g)||[]).length,1);
 assert.ok(html.indexOf('Pomohla odpoveď')>html.indexOf('Detail produktu'));
});
test('samostatné vyhľadávanie aj farebná sada zostávajú v jednom bloku',()=>{
 const mono=renderer();mono.api.renderCommerceResults({products:[product],queryLabel:'13264'});assert.equal(mono.messages.length,1);assert.match(mono.messages[0].innerHTML,/HP CF259X/);
 const color=renderer(),pack={...product,name:'HP 220A CMYK kompatibilná sada',color:'cmyk',package_shape:'set'};
 color.api.renderCommerceResults({products:[pack],presentation:{isColorPrinter:true,setIntent:true,sets:[{type:'compatible',packageKind:'catalog',products:[pack],totalPrice:116.34}]}});
 assert.equal(color.messages.length,1);assert.match(color.messages[0].innerHTML,/HP 220A CMYK/);assert.doesNotMatch(color.messages[0].innerHTML,/Naša ponuka pre/);
});
test('zákaznícky názov nepoužije uložené interné SKU namiesto názvu tonera',()=>{
 for(const query of ['13264','SKU: 13264'])assert.equal(customerProductLabel(query,'koľko to stojí?','sku',[product]),product.name);
 assert.equal(customerProductLabel('13264','Ukáž SKU: 13264.','sku',[product]),'13264');
});

test('farebná ponuka pomenuje náplne a uvedie, ktorý požadovaný typ chýba',()=>{
 const {api,messages}=renderer();
 const ink={...product,name:'HP 305XL originálna atramentová náplň',color:'cyan',type:'original'};
 const pack={...ink,name:'HP 305XL originálna sada atramentových náplní',color:'cmyk',package_shape:'set'};
 api.renderCommerceResults({products:[ink,pack],presentation:{isColorPrinter:true,setIntent:true,requestedTypes:['original','renovated'],missingRequestedTypes:['renovated'],sets:[{type:'original',packageKind:'catalog',products:[pack],totalPrice:40}]}});
 const html=messages[0].innerHTML;
 assert.match(html,/Renovovaný typ momentálne nemáme v ponuke/);
 assert.match(html,/Zobraziť aj jednotlivé atramentové náplne/);
 assert.match(html,/data-ai-singles-panel hidden/);
});

test('cena sady neznamená skladovú dostupnosť a karta nevymýšľa odporúčanie',()=>{
 const {api,messages}=renderer();
 for(const [stock_status,stock_quantity] of [['onbackorder',null],['onbackorder',4],['outofstock',null],['instock',0],['instock',-1]]){
  const pack={...product,name:'CMYK sada',color:'cmyk',package_shape:'set',stock_status,stock_quantity,price:132.3};
  api.renderCommerceResults({products:[pack],presentation:{isColorPrinter:true,sets:[{type:'compatible',packageKind:'catalog',products:[pack],totalPrice:132.3}]}});
  const html=messages.at(-1).innerHTML;
  assert.doesNotMatch(html,/skladom|odporúčame/i);
  assert.match(html,/Na objednávku · dodanie 3–10 pracovných dní/);
  assert.match(html,/data-ai-set="0"/);
 }
});

test('zobrazenie skladu kopíruje obchod vrátane neznámeho počtu kusov',()=>{
 const {api}=renderer();
 assert.equal(api.aiStockLabel({...product,stock_quantity:null}),'Skladom');
 assert.equal(api.aiStockLabel({...product,stock_quantity:37}),'Skladom 37 ks');
 assert.equal(api.aiStockLabel({...product,stock_status:''}),'Overte dostupnosť');
 assert.equal(api.aiStockLabel({...product,price:0}),'Nie je možné objednať');
});

test('tabuľka cien z modelu zachová odseky, riadky aj zvýraznené sumy',()=>{
 const {api}=renderer();
 const lines=['DPD box:','| Počet | Cena |','|---|---:|','| 1 | **15,29 €** |','| 2 | **25,20 €** |','| 4 | **37,17 €** |','S DPH'];
 const html=api.textToHtml(lines);
 assert.equal(html,api.textToHtml(lines.join('\n')));
 assert.equal((html.match(/<tbody>|<tr>/g)||[]).length,5);
 assert.match(html,/<th scope="col">Cena<\/th>/);
 assert.match(html,/<td><strong>25,20 €<\/strong><\/td>/);
 assert.doesNotMatch(html,/\||\*\*/);
 assert.ok(html.endsWith('<p>S DPH</p>'));
});

test('bunky a hlavičky sú obyčajný text a neúplné tabuľky nestrácajú údaje',()=>{
 const {api}=renderer();
 const html=api.textToHtml(['<img src=x> | Množstvo','--- | ---','**<a>** | 2','Iná | dĺžka | riadku']);
 assert.doesNotMatch(html,/<img|<a>/);
 assert.match(html,/&lt;img src=x&gt;/);
 assert.match(html,/<strong>&lt;a&gt;<\/strong>/);
 assert.match(html,/Iná \| dĺžka \| riadku/);
 assert.equal(api.textToHtml(['A | B','C | D']),'<p>A | B</p><p>C | D</p>');
});
