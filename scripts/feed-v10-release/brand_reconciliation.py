"""Reconcile the approved ToneryMAXIM brand rule with direct Woo data.
Read-only evidence, no API writes. A catalog label is not maker/identifier proof.
The final brand-policy test is intentionally offline and not a publishable feed."""
from __future__ import annotations
import csv, json, re, unicodedata, collections, html
from pathlib import Path
from copy import deepcopy

def key(s):
 return ''.join(c for c in unicodedata.normalize('NFKD',html.unescape(str(s or ''))).casefold() if c.isalnum())
def canonical(s):
 s=str(s or '').strip()
 known={'tonerymaxim':'toneryMAXIM','tonerymaximsk':'toneryMAXIM','hatona':'Hatona','abix':'Abix','orink':'ORINK','hp':'HP','oki':'OKI','ibm':'IBM','utax':'Utax','dell':'Dell','konica minolta':'Konica Minolta','dymo':'Dymo','star':'STAR'}
 return known.get(s.casefold(),s)
def unique(values):
 d={}
 for v in values:
  v=canonical(v)
  if v:d[key(v)]=v
 return list(d.values())
def one(x):return x[0] if len(x)==1 else ''
def store_evidence(x):
 attrs={key(a['name']):unique(t.get('name') for t in a.get('terms',[])) for a in x.get('attributes',[])}
 return {'id':str(x['id']),'sku':str(x.get('sku','')),'name':x.get('name',''),'taxonomy':unique(b['name'] for b in x.get('brands',[])),'cartridge':unique(attrs.get('znackanaplne',[])+attrs.get('cartridgebrand',[])),'meta':[],'printer':attrs.get('vyrobcatlaciarne',[]),'type':attrs.get('typspotrebnehomaterialu',[]),'categories':[c['name'] for c in x.get('categories',[])],'source':'Woo Store API','meta_checked':False,'published':''}
def admin_evidence(path):
 with open(path,encoding='utf-8-sig',newline='') as f:
  r=csv.DictReader(f); cols=r.fieldnames or []
  for x in r:
   if not x.get('ID'):continue
   attrs={}
   for k in cols:
    if k.startswith('Meno vlastnosti ') and x.get(k):
     i=k.rsplit(' ',1)[1]; attrs[key(x[k])]=unique((x.get('Hodnota(y) vlastnosti '+i) or '').split(','))
   tax=unique((x.get('Značky') or '').split(','))
   meta=unique(x.get(k) for k in ['Meta: tm_cartridge_brand','Meta: manufacturer_brand'])
   yield {'id':x['ID'],'sku':x.get('Katalógové číslo',''),'name':x.get('Meno',''),'taxonomy':tax,'cartridge':unique(attrs.get('znackanaplne',[])+attrs.get('cartridgebrand',[])),'meta':meta,'printer':attrs.get('vyrobcatlaciarne',[]),'type':attrs.get('typspotrebnehomaterialu',[]),'categories':(x.get('Kategórie') or '').split(','),'source':'Woo admin CSV','meta_checked':True,'published':x.get('Publikované','')}
def evidence_map(store_dir,admin_files):
 evidence={}
 for f in sorted(Path(store_dir).glob('current-*.json')):
  data=json.loads(f.read_text())
  if not isinstance(data,list):continue
  for x in data:
   e=store_evidence(x)
   if e['id'] in evidence:raise ValueError('duplicate current Woo ID: '+e['id'])
   evidence[e['id']]=e
 for p in admin_files:
  for e in admin_evidence(p):
   old=evidence.get(e['id'])
   if old:
    # Latest Store API verifies identity and current public attributes.
    # Preserve private admin evidence only for identical product identity.
    if e['sku'] and old['sku'] and e['sku']!=old['sku']:continue
    if e['name'] and old['name'] and key(e['name'])!=key(old['name']):continue
    if e['meta_checked']:
     old['meta']=e['meta'];old['meta_checked']=True
    old['cartridge']=unique(old['cartridge']+e['cartridge'])
    old['printer']=unique(old['printer']+e['printer'])
    old['type']=unique(old['type']+e['type'])
    old['source']='Woo Store API + Woo admin CSV'
    old['published']=e['published']
   else:evidence[e['id']]=e
 return evidence
OEM_BRANDS={'hp','canon','brother','epson','konica','konica minolta','xerox','oki','lexmark','kyocera','samsung','ricoh','sharp','develop','dymo','toshiba','utax','pantum','star','star micronics','dell','ibm','panasonic','philips','casio'}
def source_brand(r,e):
 typ=r['type']; previous=canonical(r['brand']); printer=canonical(r['printer_brand']); title=r['title']
 cc=unique(e.get('cartridge',[])+e.get('meta',[])); tax=e.get('taxonomy',[])
 if len(cc)>1:return previous,'conflict_explicit_woo_brand',False
 if cc:
  if typ in {'compatible','renovated'} and key(cc[0])==key(printer):return previous,'conflict_oem_as_alternative_brand',False
  return cc[0],'woo_explicit_cartridge_brand',True
 if typ=='original':
  candidates=unique([v for v in tax+e.get('printer',[]) if v.casefold() in OEM_BRANDS]+([printer] if printer.casefold() in OEM_BRANDS else []))
  # OEM maker must match the explicit product brand or named identity.
  if len(candidates)>1:return previous,'conflict_original_woo_brand',False
  if candidates:
   v=candidates[0]
   if key(v) in key(title) or key(v)==key(previous):return v,'woo_original_manufacturer' if e else 'original_catalogue_manufacturer',True
  if previous and previous.casefold() in OEM_BRANDS and key(previous) in key(title):return previous,'original_catalogue_manufacturer',True
  return previous,'original_brand_unresolved',False
 if typ in {'compatible','renovated'}:
  # Non-OEM product taxonomy is explicit when distinct from printer make.
  genuine=unique(v for v in tax if key(v)!=key(printer) and v.casefold() not in OEM_BRANDS)
  if len(genuine)==1:return genuine[0],'woo_explicit_product_taxonomy',True
  if len(genuine)>1:return previous,'conflict_multiple_woo_brands',False
  if re.search(r'\bHATONA\b',title,re.I):return 'Hatona','named_hatona_product',True
  if re.search(r'\bORINK\b',title+' '+r.get('source_description',''),re.I) and key(previous)=='orink':return 'ORINK','named_orink_product',True
  # The agreed fallback is a shop catalog label, NOT evidence of a physical brand.
  proposed='toneryMAXIM' if typ=='compatible' else 'Abix'
  if previous and key(previous)!=key(proposed):
   return previous,'catalog_brand_needs_evidence',False
  return proposed,'approved_catalogue_rule_not_explicit_woo_brand',False
 # Non-cartridge printers with exact named product model and genuine maker.
 if re.search(r'\btlačiareň\b|\btlačové zariadenie\b',title,re.I) and not re.search(r'\b(?:atrament|toner|náplň|kazeta)\b',title,re.I):
  if printer.casefold() in OEM_BRANDS and key(printer) in key(title):
   return printer,'named_printer_manufacturer',True
 # Other goods: an actual explicit taxonomy distinct from compatibility.
 if len(tax)==1 and (not printer or key(tax[0])!=key(printer)):return tax[0],'woo_explicit_product_taxonomy',True
 if re.search(r'\bcomp\.|\bkompatibiln',title,re.I) or any(key(s)=='kompatibilne' for s in e.get('type',[])):
  return 'toneryMAXIM','approved_catalogue_rule_not_explicit_woo_brand',False
 return previous,'unclassified_product_brand_unresolved',False
def apply(rows,evidence):
 review=[]
 for r in rows:
  old=deepcopy(r); e=evidence.get(r['id'],{})
  matched=bool(e) and (not e['sku'] or not r['sku'] or e['sku']==r['sku'])
  if not matched:e={}
  b,why,verified=source_brand(r,e)
  r['brand']=canonical(b)
  r['verified_brand']=r['brand'] if verified else ''
  r['brand_evidence']=why
  r['brand_source']={'woo_matched':matched,'source':e.get('source',''),'meta_checked':e.get('meta_checked',False),'taxonomy':e.get('taxonomy',[]),'cartridge':e.get('cartridge',[]),'meta':e.get('meta',[]),'printer':e.get('printer',[]),'type':e.get('type',[])}
  # Test only: propagate the explicitly agreed catalog label to channel mappings,
  # no new GTIN, MPN, identifier_exists, eligibility or ad destinations.
  # Production release requires brand evidence where the channel requires it.
  if r['google'] is not None:r['google']['brand']=r['brand']
  if r['heureka'] is not None:
   q=r['heureka'];q['manufacturer']=r['brand']
   q['parameters']=[p for p in q['parameters'] if key(p['name'])!='znacka']
   if r['brand']:q['parameters'].append({'name':'Značka','value':r['brand']})
  review.append({'ID':r['id'],'SKU':r['sku'],'Názov':r['title'],'Typ':r['type'],'Výrobca tlačiarne':r['printer_brand'],'Woo Značky':' | '.join(e.get('taxonomy',[])),'Woo Značka náplne':' | '.join(e.get('cartridge',[])),'Woo meta značka':' | '.join(e.get('meta',[])),'Woo zdroj':e.get('source','NEOVERENÉ'),'Privátne meta overené':'áno' if e.get('meta_checked') else 'nie','Značka pred':old['brand'],'Značka po':r['brand'],'Pôvod značky':why,'Skutočná značka doložená':'áno' if verified else 'nie','Google pred':(old['google'] or {}).get('brand',''),'Google po':(r['google'] or {}).get('brand',''),'Heureka pred':(old['heureka'] or {}).get('manufacturer',''),'Heureka po':(r['heureka'] or {}).get('manufacturer',''),'Woo zhoda ID/SKU':'áno' if matched else 'nie','Blokované':r['blocked'],'URL':r['url']})
 return review
