"""Conservative source-derived original MPN recovery. Never assigns GTIN or alternative identifiers."""
import re
import unicodedata

def folded(text):return ''.join(c for c in unicodedata.normalize('NFKD',str(text).casefold()) if not unicodedata.combining(c))
def token(text,code):return bool(re.search(r'(?<![A-Z0-9-])'+re.escape(code)+r'(?![A-Z0-9-])',text,re.I))
PATTERNS={
 'hp':r'[A-Z0-9]{2,5}[0-9][A-Z]{1,3}',
 'epson':r'C(?:13|43)[A-Z0-9]{7,12}',
 'canon':r'[0-9]{4}[A-Z][0-9]{3}',
 'lexmark':r'(?=[A-Z0-9]*[A-Z])(?=(?:[A-Z]*[0-9]){3})[A-Z0-9]{7,9}',
 'oki':r'4[0-9]{7}',
 'xerox':r'[0-9]{3}R[0-9]{5}',
 'brother':r'(?:TN|DR)-?[A-Z0-9]{3,15}',
}
PACK=re.compile(r'\b(?:pack|kit|twin|multipack|sada|sady|balenie|balenia)\b|\(\s*\d+\s*ks|\b[2-9]\s*[x×]\s*\d',re.I)
COLORS={
 'cierna':r'\b(?:black|cierna|cierny|cierne|cerna|cerny|cernou)\b',
 'azurova':r'\b(?:cyan|azurova|azurovy|azurove|azurovou)\b',
 'purpurova':r'\b(?:magenta|purpurova|purpurovy|purpurove|purpurovou)\b',
 'zlta':r'\b(?:yellow|zlta|zlty|zlte|zluta|zluty|zltou)\b',
 'siva':r'\b(?:grey|gray|siva|sivy|sede|seda|sedy)\b',
}
def original_supplier_mpn(r,e):
 s=r['source_control'];brand=folded(r['brand']);oem=e.get('woo_oem','');supplier=e.get('abix_title','');category=folded(e.get('abix_category','')).split('|')
 if r['type']!='original' or not r.get('verified_brand') or folded(r['verified_brand'])!=brand or brand not in PATTERNS:return ''
 if s.get('supplier')!='ABIX' or not s.get('supplier_item_id') or s.get('supplier_identity_changed') or s.get('is_bundle') or r.get('pack_contents') or not oem:return ''
 if len(category)<3 or category[-1].strip()!=brand or category[-2].strip()!='originalne':return ''
 if not re.match(r'^'+re.escape(brand)+r'\s+original\b',folded(supplier)):return ''
 if PACK.search(r['title']+' '+supplier) or re.search(r'\b(?:[2-9]\s*-?pack|multipack|[2-9]\s*ks|[2-9]balenie)\b',r['title']+' '+supplier,re.I):return ''
 # Manufacturer ordering code must be a complete token in Woo OEM, current product title
 # and matching exact supplier item's name; not printer model, SKU, alias, or substring.
 codes={c for c in re.findall(r'[A-Z0-9][A-Z0-9-]{3,24}',oem.upper()) if re.fullmatch(PATTERNS[brand],c)}
 match=[c for c in codes if token(supplier,c) and token(r['title'],c)]
 if len(match)!=1:return ''
 if brand in ('lexmark','oki','xerox','brother'):
  material=r.get('material','');st=folded(supplier)
  toner=bool(re.search(r'\btoner\b',st));drum=bool(re.search(r'\b(?:valec|drum|imaging unit|opticky valec)\b',st))
  if material=='toner' and (not toner or drum):return ''
  if material=='drum' and (not drum or toner):return ''
  if material not in ('toner','drum'):return ''
 col=folded(r['color'])
 explicit={k for k,p in COLORS.items() if re.search(p,folded(supplier))}
 if col in COLORS and explicit and explicit!={col}:return ''
 return match[0]

def keycode(x):return re.sub(r'[^A-Z0-9]','',str(x).upper())
def sanitize_identifiers(r):
 from render_channels import gtin_ok
 s=r['source_control']
 if r['gtin'] and not gtin_ok(r['gtin']):
  r['gtin_raw']=r['gtin'];r['gtin']='';s['invalid_gtin_input']=True
 if r['mpn'] and r['type']!='original':
  code=keycode(r['mpn'])
  refs={keycode(x) for x in re.split(r'[,;/]',r.get('oem_references','')) if x.strip()}
  if code and code in refs and not s.get('independent_alt_mpn_confirmed'):
   s['rejected_mpn']=r['mpn'];r['mpn']='';s['alt_mpn_equals_oem']=True
 s['identifier_verified']=bool(r['gtin'] or r['mpn'])
 return r

def catalogue_gtin_review(rows):
 from collections import defaultdict
 groups=defaultdict(list)
 for r in rows:
  if r['gtin']:groups[r['gtin'].zfill(14)].append(r)
 for gtin,items in groups.items():
  if len(items)<2:continue
  # The same physical supplier item can be offered on multiple OEM cards.
  originals=[r for r in items if r['type']=='original']
  alternatives=[r for r in items if r['type']!='original']
  if originals and alternatives:
   for r in alternatives:
    s=r['source_control'];s['gtin_conflict_with_original']=True;r['gtin_raw']=r['gtin'];r['gtin']='';s['identifier_verified']=bool(r['mpn'])
   continue
  facts={(r['type'],r['brand'].casefold(),r['color'].casefold(),r['capacity'].casefold(),r.get('pack_contents','').casefold()) for r in items}
  if len(facts)>1:
   for r in items:
    s=r['source_control'];s['gtin_identity_conflict']=True;r['gtin_raw']=r['gtin'];r['gtin']='';s['identifier_verified']=bool(r['mpn'])
 return rows

def evidence_facts(r,e):
 return {**{k:r[k] for k in ('title','material','color','capacity','pack_contents')},'abix_title':e.get('abix_title',''),'abix_category':e.get('abix_category','')}

def evidence_matches_v5(inf,r,e):
 return bool(inf.get('scope_v5')==evidence_facts(r,e) and r['source_control'].get('brand_label_confirmed') and not r['source_control'].get('supplier_identity_changed'))

def photo_proof_matches(inf,r,e,photos):
 if inf.get('photo_scope_v5'):
  if inf['photo_scope_v5']!=evidence_facts(r,e) or inf.get('photo_scope_v7')!=identity_facts_v7(r) or not r['source_control'].get('brand_label_confirmed') or r['source_control'].get('supplier_identity_changed'):return False
 elif not evidence_matches_v5(inf,r,e):return False
 if not inf.get('image_identity_confirmed') or inf.get('image')!=r['image']:return False
 v=photos.get(r['image'],[])
 return bool(len(v)>=9 and v[1]==200 and min(v[2:4])>=500 and v[7]=='decoded' and re.fullmatch(r'[0-9a-f]{64}',str(v[6])) and v[6]==inf.get('image_sha256') and not v[8].get('review'))

def guard_new_gtin(rows):
 from collections import defaultdict
 groups=defaultdict(list)
 for r in rows:
  if r['gtin']:groups[r['gtin'].zfill(14)].append(r)
 for items in groups.values():
  # Newly recovered number must never change an existing product with a different physical identity.
  if len(items)<2:continue
  identities={(r['type'],r['brand'].casefold(),keycode(r['mpn']),r['color'].casefold(),r['capacity'].casefold(),r.get('pack_contents','').casefold()) for r in items}
  if len(identities)>1:
   for r in items:
    if r['source_control'].get('gtin_v5_recovered'):
     r['source_control']['gtin_v5_conflict_hold']=True
     r['gtin_raw']=r['gtin'];r['gtin']='';r['source_control']['identifier_verified']=bool(r['mpn'])
 return rows

def identity_facts_v7(r):
 """Bind proof to physical variant, condition and all compatibility-dependent fields."""
 s=r['source_control']
 return {**{k:r.get(k,'') for k in ('chip','chip_limitation','restriction','condition','oem_references','printer_brand')},
         'models':sorted(r.get('models') or []),'bundle':bool(s.get('is_bundle')),
         'supplier':s.get('supplier'),'supplier_item_id':s.get('supplier_item_id'),
         'synced_parent_id':s.get('synced_parent_id'),'synced_parent_sku':s.get('synced_parent_sku')}

def evidence_matches_v7(inf,r,e):
 return bool(evidence_matches_v5(inf,r,e) and inf.get('scope_v7')==identity_facts_v7(r))

def confirmed_placeholder_hashes(entries):
 import json
 from pathlib import Path
 verified=json.loads(Path(__file__).with_name('known-placeholder-hashes.json').read_text())
 extra={k for k in verified if re.fullmatch(r'[0-9a-f]{64}',k)}
 return extra | {v['visual_placeholder_sha256'] for v in entries.values() if v.get('visual_placeholder') and v.get('visual_placeholder_evidence') and re.fullmatch(r'[0-9a-f]{64}',v.get('visual_placeholder_sha256',''))}

def known_placeholder(url,photos,hashes):
 v=photos.get(url,[])
 return bool(len(v)>=8 and v[1]==200 and v[7]=='decoded' and v[6] and v[6] in hashes)
