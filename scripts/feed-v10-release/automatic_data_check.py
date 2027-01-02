"""Independent, fail-closed read-only reconciliation of serialized channel feeds.
Never fetch, publish, or repair external accounts. All candidate feeds are private.
"""
from pathlib import Path
from collections import Counter
import csv, hashlib, json
from decimal import Decimal
import xml.etree.ElementTree as ET
import render_channels as p

FILES={'google':'google-test.xml','heureka':'heureka-test.xml','ai':'ai-test.xml','gpt_direct':'chatgpt-test.csv','gpt_full':'ai-katalog-test.csv','meta':'meta-test.csv','microsoft':'microsoft-test.csv','dsa':'dsa-test.csv'}
G=p.G;T=p.T
def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def t(x,k):return x.findtext(k,default='') or ''
def number(s):
 d=Decimal(str(s).replace(' EUR','').strip())
 if not d.is_finite() or d<0:raise ValueError('invalid money')
 return d
def projected(r,ch):
 sc=r['source_control'];g=r.get('google') or {};h=r.get('heureka') or {}
 # Explicit policy state, not equality to another generated feed.
 id_status='no' if sc.get('identifier_absence_confirmed') and not (r['gtin'] or r['mpn']) else 'yes' if sc.get('identifier_verified') and (r['gtin'] or (r['mpn'] and r['verified_brand'])) else ''
 base={'price':number(r['price']),'url':r['url'],'image':g.get('image_override') or r['image'] if ch=='google' else r['image'],'availability':r['availability'],'condition':r['condition'],'gtin':r['gtin'],'mpn':r['mpn'],'brand':r['brand'] if ch in ('ai','gpt_full') else p.channel_brand(r)}
 if ch=='google':base.update(availability_date=p.google_backorder_date(r),title=g.get('structured_title') or g.get('title'),description=p.description(r),identifier_exists=id_status,category=g.get('category'),product_type=g.get('product_type'),excluded=tuple(sorted(g.get('destinations',[]))),labels=tuple(g.get('labels',[])[:4]+['free-shipping' if number(r['price'])>=29 else 'paid-shipping']),shipping=tuple('0.00 EUR' if number(r['price'])>=29 else '3.90 EUR' for _ in g.get('shipping',[])))
 elif ch=='heureka':
  base={k:base[k] for k in ('price','url','image')};base.update(title=h.get('name'),description=p.description(r,10000),brand=sc.get('manufacturer',''),ean=p.heureka_ean(r['gtin']),category=h.get('category'),delivery='0' if r['availability']=='in_stock' else '',vat='23%',parambrand=p.channel_brand(r))
 elif ch=='ai':base.update(title=r['title'],description=p.discovery_description(r,10000),sku=r['sku'],models=tuple(r['models']),restriction=r['restriction'],capacity=r['capacity'],color=r['color'],chip=r['chip'],warranty=r['warranty'],oem=r['oem_references'])
 elif ch in ('gpt_direct','gpt_full','meta','microsoft'):
  title=r['title'] if ch=='gpt_full' else r['title'][:150]
  patch=r.get('listing_overrides',{}).get(ch,{})
  if ch in ('meta','microsoft'):
   listing=r.get('listing') or p.default_listing(r)
   title=listing['title']
   for key in ('category','product_type'):base[key]=patch.get(key,listing[key])
  if ch!='gpt_full':title=patch.get('title',title)
  base.update(title=title,description=p.gpt_description(r,ch=='gpt_full') if ch.startswith('gpt') else p.description(r),regular=number(r['regular_price']),sale=number(r['sale_price']) if r['sale_price'] else None)
  if ch=='microsoft':base.update(identifier_exists=id_status)
  if ch=='gpt_full':base.update(sku=r['sku'],models=tuple(r['models']),printer_count=len(r['models']),restriction=r['restriction'],capacity=r['capacity'],color=r['color'],chip=r['chip'],warranty=r['warranty'])
 if ch in ('ai','gpt_full') and r.get('discovery_benefits'):
  tiers=r['discovery_benefits']['compatible_quantity_tiers'] if r['type']=='compatible' else []
  base.update(discovery_tiers=tuple((str(t['min']),'' if t['max'] is None else str(t['max']),str(t['discount_percent'])) for t in tiers),
   maxim_version=r.get('maxim_guarantee_version',''))
 elif ch=='dsa':base={'url':r['url'],'label':r['dsa']}
 return base
def actual(path,ch):
 if path.suffix=='.xml':
  for x in ET.parse(path).findall('.//SHOPITEM' if ch=='heureka' else './/item'):
   if ch=='heureka':
    vals=[t(y,'VAL') for y in x.findall('PARAM') if t(y,'PARAM_NAME')=='Značka']
    if len(vals)>1:raise ValueError('duplicate Heureka brand')
    yield t(x,'ITEM_ID'),dict(title=t(x,'PRODUCTNAME'),description=t(x,'DESCRIPTION'),price=number(t(x,'PRICE_VAT')),url=t(x,'URL'),image=t(x,'IMGURL'),brand=t(x,'MANUFACTURER'),ean=t(x,'EAN'),category=t(x,'CATEGORYTEXT'),delivery=t(x,'DELIVERY_DATE'),vat=t(x,'VAT'),parambrand=vals[0] if vals else '')
   else:
    base={k:t(x,G+v) for k,v in [('url','link'),('image','image_link'),('availability','availability'),('condition','condition'),('gtin','gtin'),('mpn','mpn')]};base.update(title=t(x,G+'title') or t(x,G+'structured_title/'+G+'content'),description=t(x,G+'description') or t(x,G+'structured_description/'+G+'content'),price=number(t(x,G+'price')),brand=t(x,(G if ch=='google' else T)+'brand'))
    if ch=='google':
     base.update(availability_date=t(x,G+'availability_date'),identifier_exists=t(x,G+'identifier_exists'),category=t(x,G+'google_product_category'),product_type=t(x,G+'product_type'),excluded=tuple(sorted(y.text or '' for y in x.findall(G+'excluded_destination'))),labels=tuple(t(x,G+'custom_label_'+str(i)) for i in range(5)),shipping=tuple(t(y,G+'price') for y in x.findall(G+'shipping')))
    else:base.update(sku=t(x,T+'sku'),models=tuple(y.text or '' for y in x.findall(T+'compatible_printer')),restriction=t(x,T+'compatibility_restriction'),capacity=t(x,T+'capacity'),color=t(x,T+'color'),chip=t(x,T+'chip'),warranty=t(x,T+'warranty'),oem=t(x,T+'oem_codes'))
    if ch=='ai':base.update(discovery_tiers=tuple((t(q,T+'min_quantity'),t(q,T+'max_quantity'),t(q,T+'percent')) for q in x.findall(T+'quantity_discount')),maxim_version=t(x,T+'maxim_guarantee_version'))
    yield t(x,G+'id'),base
 else:
  with path.open(encoding='utf-8-sig',newline='') as f:
   reader=csv.DictReader(f,delimiter='\t' if path.suffix=='.txt' else ',')
   if not reader.fieldnames or len(reader.fieldnames)!=len(set(reader.fieldnames)):raise ValueError('invalid headers')
   for x in reader:
    if None in x or any(v is None for v in x.values()):raise ValueError('uneven CSV columns')
    if ch=='dsa':yield x['Page URL'],dict(url=x['Page URL'],label=x['Custom label']);continue
    ai=ch.startswith('gpt')
    base=dict(title=x['title'],description=x['description'],url=x['url' if ai else 'link'],image=x['image_url' if ai else 'image_link'],availability=x['availability'].replace(' ','_'),condition=x['condition'],gtin=x['gtin'],mpn=x['mpn'],brand=x['brand'])
    # full internal catalog uses price_eur rather than regular/sale.
    if ch=='gpt_full':
     base.update(price=number(x['price_eur']),sku=x['sku'],models=tuple(x['compatible_printers'].split(' | ')) if x['compatible_printers'] else (),printer_count=int(x['printer_count']),restriction=x['compatibility_restriction'],capacity=x['capacity'],color=x['color'],chip=x['chip'],warranty=x['warranty'])
     tiers=json.loads(x['quantity_discount']) if x.get('quantity_discount') else []
     base.update(discovery_tiers=tuple((str(q['min']),'' if q['max'] is None else str(q['max']),str(q['discount_percent'])) for q in tiers),maxim_version=x.get('maxim_guarantee_version',''))
    else:
     regular=number(x['price']);sale=number(x['sale_price']) if x['sale_price'] else None;base.update(price=sale if sale is not None else regular,regular=regular,sale=sale)
    if ch in ('meta','microsoft'):base.update(category=x['google_product_category'],product_type=x['product_type'])
    if ch=='microsoft':base['identifier_exists']={'TRUE':'yes','FALSE':'no','':''}[x['identifier_exists']]
    yield x['item_id' if ai else 'id'],base
def unique(records):
 result={}
 for i,x in records:
  if not i or i in result:raise ValueError('blank or duplicate item ID: '+i)
  result[i]=x
 return result
def by_id(r,ch):return r['google']['id'] if ch=='google' else r['heureka']['id'] if ch=='heureka' else r['url'] if ch=='dsa' else r['id']

def check_local(rows,folder,report):
 """All files compared against current master and actual per-card decision records.
 Check candidates + hard-filtered and strict variants, including native Microsoft TXT.
 A discrepancy prevents even the private preview pointer from changing.
 """
 folder=Path(folder);errors=[];summary={};by_master={r['id']:r for r in rows}
 with (folder/'channel-decisions.csv').open(encoding='utf-8-sig') as f:
  decision={}
  for d in csv.DictReader(f):
   k=(d['channel'],d['id'])
   if k in decision or d['id'] not in by_master or d['channel'] not in FILES:raise ValueError('unexpected decision ID')
   decision[k]=d
 if len(decision)!=len(rows)*len(FILES):raise ValueError('incomplete channel decision ledger')
 for ch,name in FILES.items():
  expected={by_id(r,ch):projected(r,ch) for r in rows if p.candidate(r,ch)}
  candidates={by_id(r,ch):r for r in rows if p.candidate(r,ch)}
  for i,r in candidates.items():
   d=decision[ch,r['id']]
   if d['exported']!='yes':errors.append([ch,i,'candidate_missing_from_decision'])
   if r['blocked']:errors.append([ch,i,'blocked_product'])
  subsets={'candidate':set(expected),'technical':{i for i,r in candidates.items() if decision[ch,r['id']]['status'] in ('technical_pass','evidence_review')},'strict':{i for i,r in candidates.items() if decision[ch,r['id']]['status']=='technical_pass'}}
  summary[ch]={}
  for label,subset in subsets.items():
   fn=name if label=='candidate' else ch+('-technical-NOT-FOR-IMPORT' if label=='technical' else '-ready-NOT-FOR-IMPORT')+Path(name).suffix
   files=[fn]+([fn.replace('.csv','.txt')] if ch=='microsoft' else [])
   for file in files:
    pp=folder/file
    try:
     if report.get('feed_sha256',{}).get(file)!=digest(pp):errors.append([ch,file,'content_hash_mismatch'])
     a=unique(actual(pp,ch))
     for i in set(a)-subset:errors.append([ch,i,'unexpected_id',file])
     for i in subset-set(a):errors.append([ch,i,'missing_id',file])
     for i in set(a)&subset:
      exp=expected[i];obs=a[i]
      for field,value in exp.items():
       if field in ('regular','sale') and ch=='gpt_full':continue
       if obs.get(field)!=value:errors.append([ch,i,field,file])
      if ch=='gpt_direct' and label!='candidate' and not obs['brand']:errors.append([ch,i,'missing_required_real_brand',file])
     summary[ch][file]={'count':len(a),'expected':len(subset),'fields_per_item':len(next(iter(expected.values()),{}))}
    except (ValueError,KeyError,OSError,ET.ParseError,ArithmeticError) as e:errors.append([ch,file,'unreadable_or_invalid',str(e)[:160]])
 return {'schema':1,'checks':summary,'errors':errors,'checked_master_rows':len(rows),'release_allowed':False,'mode':'offline_local_serialization_only'}
