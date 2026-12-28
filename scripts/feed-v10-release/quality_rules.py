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
# HP+ is a restriction on activated printers, not a blanket rule for all
# historical HP model names ending in "e". Only act when this Woo card
# explicitly declares HP+ and describes the use of original HP supplies.
# HP support: https://support.hp.com/gb-en/document/ish_5098782-5098911-16
_HP_PLUS_INK = re.compile(r'^HP\s+(?:DeskJet(?:\s+Plus)?|ENVY(?:\s+(?:Inspire|Photo))?|OfficeJet\s+Pro)\s+\d{4}e$', re.I)
def hp_plus_withheld_models(r):
 if r.get('type') not in ('compatible','renovated') or r.get('printer_brand','').casefold()!='hp':return []
 restriction=r.get('restriction','')
 if not re.search(r'HP\+',restriction,re.I) or not re.search(r'origin[áa]ln',restriction,re.I):return []
 # Examples declared by Woo (including laser models with dwe/dne/fdwe).
 named={m.casefold() for m in re.findall(r'(?<![A-Za-z0-9])([A-Za-z]*\d+[A-Za-z]*e)(?![A-Za-z0-9])',restriction,re.I)}
 return [m for m in r.get('models',[]) if _HP_PLUS_INK.fullmatch(m.strip()) or m.strip().split()[-1].casefold() in named]

def apply_hp_plus_policy(r,changes):
 removed=hp_plus_withheld_models(r)
 if removed:
  old=list(r['models'])
  r['models']=[m for m in old if m not in removed]
  r['source_control']['hp_plus_withheld_models']=removed
  changes.append({'id':r['id'],'sku':r['sku'],'field':'models','before':old,'after':r['models'],'evidence':'Owner precaution: current Woo explicitly requires original supplies for active HP+; withhold HP+ eligible e models from positive recommendations, retain the exact restriction. HP support ish_5098782-5098911-16.'})
 return r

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
 apply_hp_plus_policy(r,changes)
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
