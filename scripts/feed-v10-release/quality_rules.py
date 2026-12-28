"""One quality policy for both recorded replay and future Woo snapshots.
Only direct structured Woo/supplier evidence can fill facts. No inferred GTIN."""
import re
MATERIAL={'toner':'toner','atramentova-napln':'ink','atrament':'ink','valec':'drum','opticky-valec':'drum','drum':'drum','valec+developer':'component','fixacna-jednotka':'component','developer':'component','tlacova-hlava':'component','faxova-folia':'component','sada-na-udrzbu':'component','paska':'component','farbiaca-paska':'component','odpadova-nadobka':'component','odpadova-nadoba':'component','prenosovy-pas':'component','prenosovy-valec':'component','cistiaca-jednotka':'component','etikety':'component','spinky':'component','prislusenstvo':'component','tlaciaren':'printer'}
TYPES={'originalne':'original','kompatibilne':'compatible','renovovane':'renovated','original':'original','compatible':'compatible','renovated':'renovated'}
import unicodedata
def key(v):return re.sub(r'[^a-z0-9+]+','-',unicodedata.normalize('NFKD',str(v or '')).encode('ascii','ignore').decode().lower()).strip('-')
def supplied_material(x):return MATERIAL.get(key(x),'')
def supplied_type(x):return TYPES.get(key(x),'')
def reasonable_capacity(x):
 x=str(x or '').replace('\\,',',').strip()
 # Explicit Woo attribute or exact title/supplier declaration only; don't turn weight into page yield.
 return x if re.fullmatch(r'[0-9][0-9\s,.]*(?:strán|str\.|ml|g|kg|kopií|kópií|pages)',x,re.I) else ''
def page_capacity(name):
 m=re.search(r'\(\s*([0-9][0-9\s.,]*)\s*(?:str\.|strán|pages)\s*\)',str(name or ''),re.I)
 if not m:return ''
 n=re.sub(r'\D','',m.group(1))
 return f'{int(n):,}'.replace(',',' ')+' strán' if n and 1<=int(n)<=1000000 else ''
def apply_quality(r,e,changes):
 s=r['source_control']
 def setf(k,v,source):
  if v and not r[k]:
   changes.append({'id':r['id'],'sku':r['sku'],'field':k,'before':r[k],'after':v,'evidence':source});r[k]=v
 raw= supplied_material(e.get('woo_material'))
 if raw and r['material']!=raw:
  changes.append({'id':r['id'],'sku':r['sku'],'field':'material','before':r['material'],'after':raw,'evidence':'Woo explicit product-type attribute/metadata outranks title classifier'})
  r['material']=raw
 typ=supplied_type(e.get('woo_type'))
 if r['type'] not in TYPES.values() and typ:
  changes.append({'id':r['id'],'sku':r['sku'],'field':'type','before':r['type'],'after':typ,'evidence':'Woo explicit consumable type'});r['type']=typ
 # Never convert unknown OEM compatibility into a manufacturer brand.
 if not r['capacity']:
  setf('capacity',reasonable_capacity(e.get('woo_capacity')),'Woo explicit capacity')
 if not r['capacity']:
  matches=re.findall(r'(?:^|\.\s+)(?:Kapacita|Výťažnosť):\s*([^.!?]{1,160})(?:\.|$)',r.get('source_description',''),re.I)
  if len(matches)==1 and re.search(r'\d.*(?:strán|ml|kópií|kopií)(?:\s|$)',matches[0],re.I):
   setf('capacity',matches[0].strip(),'explicit single capacity statement in current source text')
 if not r['color']:setf('color',e.get('woo_color',''),'Woo explicit color')
 if not r['models'] and e.get('woo_models'):
  models=[m.strip() for m in e['woo_models'].split(',') if m.strip()]
  if models and len(models)>0:setf('models',models,'Woo existing declared models; no new model inferred')
 if not r['material'] and e.get('abix_category'):
  # Only material where the supplier's exact SKU category is unambiguous. No condition/brand guess.
  cat=key(e['abix_category'].split('|')[0])
  known={'atrament':'ink','atramentove-kazety':'ink','tonery-do-kopirok':'toner','laserove-tonery':'toner','termofolie':'component','tlaciarne':'printer'}
  setf('material',known.get(cat,''),'Exact Abix SKU product category')
 if not r['capacity'] and e.get('abix_title') and page_capacity(r['title']) and page_capacity(r['title'])==page_capacity(e['abix_title']):
  setf('capacity',page_capacity(r['title']),'Exact matching Woo and Abix product name page declaration')
 # Source type explicitly generic or unresolved is not an original/compatible toner.
 s['actual_brand_status']='woo_or_catalogue_identity' if r.get('verified_brand') else 'approved_catalogue_label' if r.get('brand') else 'unresolved'
 return r
