"""Automatic bridge: reads one private, atomic Woo sync generation, validates it,
and derives the sole feed input. No REST calls, no Woo writes, no external feed input."""
import argparse,copy,hashlib,json,re,os,tempfile,shutil
from datetime import datetime,timezone
from email.utils import format_datetime
from pathlib import Path
from collections import Counter
from xml.etree import ElementTree as ET
import render_channels as p
from quality_rules import apply_quality, supplied_material
from epson_revision_guard import check_revision
from identifier_rules import original_supplier_mpn,sanitize_identifiers,catalogue_gtin_review,evidence_matches_v5,photo_proof_matches,guard_new_gtin,evidence_matches_v7,confirmed_placeholder_hashes,known_placeholder
from brand_reconciliation import source_brand,canonical
from feed_engine import sha,write_json

def abix_index(path,fixture=False):
 if not path:return {}
 # Only identity and product facts; never use supplier cost/stock as our offer.
 now=datetime.now(timezone.utc).timestamp()
 if not fixture and now-path.stat().st_mtime>36*3600:raise ValueError('Supplier evidence file stale; do not infer identity from it')
 tree=ET.parse(path);m={}
 for item in tree.getroot():
  i=item.findtext('ITEM_ID')
  if not i:continue
  if i in m:m[i]=None
  else:m[i]={'category':item.findtext('CATEGORYTEXT') or '', 'title':item.findtext('PRODUCTNAME') or ''}
 return {k:v for k,v in m.items() if v}
def validate_bridge(root,fixture=False):
 pointer=json.loads((root/'current-source.json').read_text())
 name=pointer['generation']
 if not re.fullmatch(r'source-[a-zA-Z0-9-]+',name):raise ValueError('Unexpected source path')
 folder=root/name;manifest=folder/'manifest.json'
 if sha(manifest)!=pointer['manifest_sha256']:raise ValueError('Source manifest hash mismatch')
 m=json.loads(manifest.read_text())
 p.validated_discovery_policy(m.get('discovery_benefits'))
 if m['schema']!=1 or m['mode']!='shadow_only' or m['generated_at']!=pointer['generated_at'] or m.get('maxim_guarantee_version','')!=pointer.get('maxim_guarantee_version',''):raise ValueError('Source mode/generation mismatch')
 path=folder/'records.jsonl'
 if sha(path)!=m['sha256']:raise ValueError('Source records hash mismatch')
 at=datetime.fromisoformat(m['generated_at'].replace('Z','+00:00'))
 age=(datetime.now(timezone.utc)-at).total_seconds()
 if not fixture and not -300<=age<=30*3600:raise ValueError('Woo generation stale or in future')
 with path.open(encoding='utf8') as f:raw=[json.loads(l) for l in f]
 if len(raw)!=m['record_count'] or not raw or len(raw)+len(m['excluded_woo_ids'])!=m['woo_total']:raise ValueError('Incomplete Woo generation')
 ids=set();skus=set()
 for x in raw:
  r=x['record'];e=x['e'];i=str(r['id']);sku=str(r['sku'])
  if r.get('maximGuaranteeVersion') and (r['maximGuaranteeVersion']!=m.get('maxim_guarantee_version') or r['warranty']!='36 mesiacov'):raise ValueError('Guarantee policy version/warranty mismatch')
  if r.get('maximGuaranteeVersion')=='maxim-36-v2':
   if r.get('type')!='compatible' or r.get('chip')!='S čipom' or not r.get('compatibility'):raise ValueError('MAXIM guarantee lacks eligible supply evidence')
   if e.get('bundle') and r.get('maximBundleVerified') is not True:raise ValueError('MAXIM guarantee lacks verified set constituents')
  if r.get('maximGuaranteeVersion')=='maxim-36-v3':
   ready=r.get('maximReadyEvidence')
   if r.get('type')!='compatible' or not r.get('compatibility') or ready not in ('chip','chip_not_required','verified_mixed_set') or r.get('chip') in ('Bez čipu','S OEM čipom') or r.get('blockedReason') in ('without_chip','oem_chip'):raise ValueError('MAXIM guarantee lacks complete supply evidence')
   if ready=='chip' and r.get('chip')!='S čipom':raise ValueError('MAXIM guarantee lacks supplied chip')
   if (e.get('bundle') or ready=='verified_mixed_set') and r.get('maximBundleVerified') is not True:raise ValueError('MAXIM guarantee lacks verified set constituents')
  if x['sourceGeneration']!=m['generated_at'] or i!=e['id'] or sku!=e['sku'] or not e['published'] or i in ids or sku in skus:raise ValueError('Mixed or duplicate source identity')
  ids.add(i);skus.add(sku)
 excluded=[s.split(':',1)[0] for s in m['excluded_woo_ids']]
 if len(set(excluded))!=len(excluded) or set(excluded)&ids:raise ValueError('Invalid source exclusions')
 return raw,m,at,sha(manifest)
def eur(v):return p.money(v)
def woo_identity_digest(x):
 # Stable, exact Woo identity proof. No price, availability, timestamps or delivery.
 r={k:v for k,v in x['record'].items() if k not in ('price','regularPrice','salePrice','stockQuantity','availability','eligible','blockedReason')}
 # Preserve previously approved exact identity for unchanged chip-equipped
 # products. Only normalize the merchant policy revision and the additional
 # positive proof field; all other source fields remain in the digest.
 if r.get('maximGuaranteeVersion')=='maxim-36-v3' and r.get('maximReadyEvidence')=='chip' and r.get('chip')=='S čipom' and r.get('warranty')=='36 mesiacov':
  r['maximGuaranteeVersion']='maxim-36-v2';r.pop('maximReadyEvidence')
 e={k:v for k,v in x['e'].items() if k not in ('modified',)}
 return hashlib.sha256(json.dumps({'record':r,'e':e,'rawGtin':x['rawGtin']},sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()

LISTING_KEYS=("title","structured_title","category","product_type")

def split_listing(conf):
 """Read the immutable V10 seed once. A split registry never inherits Google edits."""
 seed=conf.get("listing")
 google=copy.deepcopy(conf.get("google"))
 if seed is None and google:
  seed={k:google.get(k,"") for k in LISTING_KEYS}
 elif seed is not None:
  if not isinstance(seed,dict) or set(seed)!=set(LISTING_KEYS) or not all(isinstance(v,str) for v in seed.values()):
   raise ValueError("Invalid shared listing")
  if google:
   if any(k in google for k in LISTING_KEYS):raise ValueError("Ambiguous listing ownership")
   google.update(seed)
 return seed,google

def bind_listing(out,seed,same_title):
 if seed is None:return
 listing=p.default_listing(out)
 title=(seed["structured_title"] or seed["title"]) if same_title else ""
 listing["title"]=p.listing_title(out,title or out["title"])
 for field in ("category","product_type"):
  if seed[field]:listing[field]=seed[field]
 out["listing"]=listing

def bind_overrides(out,conf,source):
 """Only approved SK presentation differences. No identity, offer or targeting keys."""
 overrides=conf.get("listing_overrides",{})
 if not overrides:return
 allowed={"google","meta","microsoft","gpt_direct"}
 if not isinstance(overrides,dict) or not set(overrides)<=allowed:
  raise ValueError("Unknown listing channel")
 identity=woo_identity_digest(source)
 for channel,entry in overrides.items():
  if not isinstance(entry,dict) or set(entry)!={"woo_identity_sha256","reason","fields"}:
   raise ValueError("Incomplete listing approval")
  patch=entry["fields"]
  keys={"title"} if channel=="gpt_direct" else {"title","category","product_type"}
  if not isinstance(patch,dict) or not patch or not set(patch)<=keys:
   raise ValueError("Only listing presentation fields are allowed")
  if not isinstance(entry["reason"],str) or not entry["reason"].strip():
   raise ValueError("Listing reason required")
  for key,value in patch.items():
   if (not isinstance(value,str) or not value.strip() or value!=value.strip()
       or len(value)>(150 if key=="title" else 750)
       or re.search(r"[\x00-\x1f\x7f]|^[=+@-]",value)):
    raise ValueError("Invalid listing value")
   if key=="category" and not re.fullmatch(r"[1-9][0-9]{0,8}",value):
    raise ValueError("Expected numeric category")
   if key=="title" and (p.SHOP.search(value) or p.CHIP.search(value)):
    raise ValueError("Invalid local title")
  if out["source_control"].get("supplier_identity_changed") or entry["woo_identity_sha256"]!=identity:
   out["source_control"].setdefault("stale_listing_overrides",[]).append(channel)
   continue
  out.setdefault("listing_overrides",{})[channel]=dict(patch)

def build_raw(x,cfg,ids,photos,abix,generation,changes,placeholder_hashes=frozenset()):
 r=x['record'];e=x['e'];d=x['delivery'];brand=canonical(r['brand'] or '');vb=canonical(r['verifiedBrand'] or '');
 if brand.upper()=='DEVELOP':brand='DEVELOP'
 if vb.upper()=='DEVELOP':vb='DEVELOP'
 sc={'woo_id':str(r['id']),'woo_sku':r['sku'],'published':True,'supplier':str(e['supplier']).upper(),'supplier_item_id':e['supplier_item_id'],'synced_parent_id':e['synced_parent_id'],'synced_parent_sku':e['synced_parent_sku'],'is_bundle':bool(e['bundle'] or r['packContents']),'manufacturer':r['manufacturer'] or (vb if r['type']=='original' else ''),'brand_label_confirmed':bool(vb),'identifier_absence_confirmed':False,'image_identity_confirmed':False,'identifier_verified':bool(r['gtin'] or r['mpn']),'woo_brand_meta_checked':True,'manual_channel_exclusion':False,'woo_legacy_exclude_reason':e['legacy_exclusion'],'source_kind':e['woo_material'],'source_type':e['woo_type']}
 # Historical verified per-card facts replace the former live supplier lookup.
 # Only exact current Woo identity may reuse them; price/stock are always current Woo.
 proof=cfg.get('verified_woo_identity',{}).get(str(r['id']),{})
 if proof.get('woo_identity_sha256')==woo_identity_digest(x):
  if not sc['supplier'] and proof.get('supplier')=='ABIX':
   sc['supplier']='ABIX';sc['supplier_item_id']=proof['supplier_item_id']
  if sc['supplier']=='ABIX' and sc['supplier_item_id']==proof.get('supplier_item_id'):
   e={**e,'abix_title':proof['verified_title'],'abix_category':proof['verified_category']}
   sc['abix_title_v9']=e['abix_title'];sc['abix_category_v9']=e['abix_category']
 if not sc['supplier'] and not abix and 'verified_woo_identity' in cfg and e.get('abix_supplier_id'):
  sc['supplier']='ABIX';sc['supplier_item_id']=e['abix_supplier_id']
 if not sc['supplier']:
  for code in (e['abix_supplier_id'],r['sku'],e['synced_parent_sku']):
   if code and code in abix:sc['supplier']='ABIX';sc['supplier_item_id']=code;break
 if sc['supplier']=='ABIX' and sc['supplier_item_id'] in abix:
  a=abix[sc['supplier_item_id']];e={**e,'abix_category':a['category'],'abix_title':a['title']};sc['abix_title_v9']=a['title'];sc['abix_category_v9']=a['category']
 # Current Woo or SKU-matched stored channel configuration. Never reuse stale image/brand.
 conf=cfg['registry'].get(str(r['id']),{})
 if conf.get('sku')!=r['sku']:conf={}
 seed,g=split_listing(conf);h=copy.deepcopy(conf.get('heureka'))
 same_title=conf.get('source_title')==r['title'] and conf.get('source_oem')==r['oemReferences']
 identity_changed=bool(conf.get('source_supplier_item_id') and (conf.get('source_supplier')!=sc['supplier'] or conf.get('source_supplier_item_id')!=sc['supplier_item_id']))
 sc['supplier_identity_changed']=identity_changed
 if g:
  if conf.get('image')!=r['image'] or identity_changed:g['image_override']='';g['additional_images']=[]
  if identity_changed and 'Shopping_ads' not in g['destinations']:g['destinations'].append('Shopping_ads')
  if not same_title:
   g['title']=r['title'];g['structured_title']='';g['approved_description']=''
 out={'id':str(r['id']),'sku':r['sku'],'title':r['title'],'url':r['url'],'type':r['type'],'condition':r['condition'],'material':r['material'] or '', 'brand':brand,'verified_brand':vb,'brand_evidence':r['brandStatus'],'printer_brand':r['printerBrand'],'oem_references':r['oemReferences'],'search_codes':r['searchCodes'],'gtin':r['gtin'],'mpn':r['mpn'],'gtin_raw':x['rawGtin'],'color':r['color'],'capacity':r['capacity'],'warranty':r['warranty'],'maxim_guarantee_version':r.get('maximGuaranteeVersion',''),'chip':r['chip'],'chip_limitation':r['chipLimitation'],'restriction':r['restriction'],'pack_contents':r['packContents'] or e.get('woo_pack',''),'models':r['compatibility'],'price':eur(r['price']),'regular_price':eur(r['regularPrice']),'sale_price':eur(r['salePrice']) if r['salePrice'] is not None else '', 'availability':r['availability'],'stock_quantity':str(r['stockQuantity']) if r['stockQuantity'] is not None else '', 'stock_status':x['stockStatus'],'delivery_estimate':d['deliveryEstimate'],'dispatch':d['dispatchDate'],'delivery_from':d['arrivalFrom'],'delivery_to':d['arrivalTo'],'image':r['image'],'source_description':r['sourceSummary'],'blocked':r['blockedReason'],'source_generation':generation,'google':g,'heureka':h,'gpt_direct':True,'gpt_full':True,'dsa':conf.get('dsa','') if not identity_changed else '','type_label':r['typeLabel'],'channel_disagreements':[],'source_control':sc}
 # Fix classification using explicit source attributes, not title similarity.
 apply_quality(out,e,changes)
 # Woo explicitly named product/cartridge brand outranks printer-brand heuristics.
 # Initial migration's approved brand is only a same-identity clue, not new proof.
 clue=conf.get('approved_brand','') if not identity_changed and conf.get('source_title')==out['title'] and conf.get('source_oem')==out['oem_references'] else ''
 if clue and (not out['brand'] or out['brand'] in ('toneryMAXIM','Abix')):out['brand']=clue
 raw_printer=e.get('woo_printer_brand','') or out['printer_brand']
 if not raw_printer and out['type']=='product' and clue and clue.casefold() in out['title'].casefold():raw_printer=clue
 out['printer_brand']=raw_printer if out['type']!='original' else out['printer_brand']
 be={'taxonomy':e.get('woo_taxonomy',[]),'cartridge':[e['woo_brand']] if e.get('woo_brand') else [],'meta':[],'printer':[raw_printer] if raw_printer else [],'type':[e.get('woo_type','')]}
 b,why,verified=source_brand(out,be)
 if b.upper()=='DEVELOP':b='DEVELOP'
 if why.startswith('conflict_'):
  sc['brand_label_confirmed']=False;out['verified_brand']='';out['brand_evidence']=why
 else:
  out['brand']=canonical(b);out['verified_brand']=out['brand'] if verified else '';out['brand_evidence']=why;sc['brand_label_confirmed']=verified
 if out['brand'].upper()=='DEVELOP':out['brand']='DEVELOP';out['verified_brand']='DEVELOP' if verified else ''
 if out['type']=='original' and sc['brand_label_confirmed']:sc['manufacturer']=out['brand']

 if out['type']!='product' and not out['brand'] and out['type']=='original' and vb:out['brand']=vb
 inf=ids.get(out['id'],{})
 # A previous MPN is usable only with exact physical identity and still-present original OEM.
 strong=bool(inf and inf.get('sku')==out['sku'] and inf.get('kind')==out['type'] and inf.get('brand')==out['brand'] and inf.get('supplier')==sc['supplier'] and inf.get('supplier_item_id')==sc['supplier_item_id'])
 if strong and inf.get('scope_v5') and not evidence_matches_v5(inf,out,e):strong=False
 if strong and inf.get('scope_v7') and not evidence_matches_v7(inf,out,e):strong=False
 if strong:
  current_oem={p.norm(v) for v in re.split('[,;/]',out['oem_references']) if v.strip()}
  prior_oem={p.norm(v) for v in re.split('[,;/]',inf.get('oem','')) if v.strip()}
  exact=bool(current_oem and prior_oem and current_oem==prior_oem)
  # For documented original external SKU evidence corroborate code still in exact current title.
  if not current_oem and out['type']=='original' and inf.get('oem') and p.norm(inf['oem']) in p.norm(out['title']):
   exact=True;out['oem_references']=inf['oem']
  if exact:
   if inf.get('v6_conflict') and inf.get('scope_v5'):
    sc['v6_conflict']=inf['v6_conflict'];sc['v6_conflict_evidence']=inf['v6_conflict_evidence']
   for k in ('gtin','mpn'):
    v=inf.get(k,'')
    if not out[k] and v:
     if k!='gtin' or p.gtin_ok(v):
      out[k]=v;sc['identifier_verified']=True
      if inf.get('scope_v5'):
       if k=='gtin':sc['gtin_v5_recovered']=True
       changes.append({'id':out['id'],'sku':out['sku'],'field':k,'before':'','after':v,'evidence':inf.get(k+'_evidence',inf.get('mpn_evidence',''))})
   if inf.get('scope_v7'):
    if inf.get('manufacturer_evidence') and inf.get('manufacturer'):
     sc['manufacturer']=inf['manufacturer'];sc['manufacturer_evidence']=inf['manufacturer_evidence']
    if inf.get('refurbished_condition_evidence') and out['type']=='renovated':
     sc['refurbished_condition_confirmed']=True;sc['refurbished_condition_evidence']=inf['refurbished_condition_evidence']
   sc['mpn_evidence']=inf.get('mpn_evidence','exact identity evidence')
   if inf.get('identifier_absence_confirmed') and not out['gtin'] and not out['mpn']:sc['identifier_absence_confirmed']=True
  if inf.get('visual_placeholder') and inf.get('scope_v5') and inf.get('image')==out['image']:
   cached=photos.get(out['image'],[])
   if len(cached)>=8 and cached[6] and cached[6]==inf.get('visual_placeholder_sha256'):
    sc['visual_placeholder']=True;sc['visual_placeholder_evidence']=inf['visual_placeholder_evidence']
  if photo_proof_matches(inf,out,e,photos):
   sc['image_identity_confirmed']=True;sc['image_identity_sha256']=inf['image_sha256'];sc['image_identity_evidence']=inf['image_identity_evidence']
 if not out['mpn']:
  code=original_supplier_mpn(out,e)
  if code:
   out['mpn']=code;sc['identifier_verified']=True
   sc['mpn_evidence']='Exact original Woo OEM + title + exact ABIX item title/category: '+sc['supplier_item_id']
   changes.append({'id':out['id'],'sku':out['sku'],'field':'mpn','before':'','after':code,'evidence':sc['mpn_evidence']})
 # Explicit source inconsistencies that cannot be repaired without changing Woo card truth.
 if out['type']=='original' and out['brand']=='HP' and sc['supplier']=='ABIX':
  if out['oem_references'] in ('CZ135A','CZ136A') and re.search(r'3\s*-?pack',e.get('abix_title',''),re.I) and not re.search(r'3\s*ks|trojbalenie',out['title'],re.I):sc['pack_quantity_mismatch_review']=True
  if out['oem_references']=='W1103A' and 'reload kit' in e.get('abix_title','').lower():sc['refill_kit_category_review']=True
 sanitize_identifiers(out)
 def ps(url):
  if not p.image_ok(url):return 'missing_or_placeholder'
  v=photos.get(url)
  if not v or v[1] not in (200,206) or min(v[2:4])<=0:return 'resolution_unverified'
  return 'measured_500_plus' if min(v[2:4])>=500 else 'below_500'
 gu=(g or {}).get('image_override') or out['image']
 out['photo_status']=ps(out['image']);out['google_photo_status']=ps(gu)
 for field,u in [('visual_placeholder',out['image']),('google_visual_placeholder',gu)]:
  if known_placeholder(u,photos,placeholder_hashes):
   sc[field]=True;sc[field+'_evidence']='Exact decoded SHA-256 matches a visually verified unavailable-product-image icon.'
 sc['photo_evidence_url']=out['image'];sc['google_photo_evidence_url']=gu
 for field,u in [('photo_content_warning',out['image']),('google_photo_content_warning',gu)]:
  val=photos.get(u,[]);sc[field]=val[8].get('review','') if len(val)>8 and isinstance(val[8],dict) else ''
 if not out['brand'] or (out['type']=='product' and not out['material']):out['blocked']=out['blocked'] or 'unresolved_product_classification'
 bind_listing(out,seed,same_title)
 bind_overrides(out,conf,x)
 # Preserve distinct catalogue cards. New candidates are only derived from current facts.
 if not conf and not out['blocked'] and out['material'] in ('toner','ink','drum','component') and out['type'] in p.ALT|{'original'}:
  p.initialize_new_product(out,cfg['policy_sample'],sc['identifier_absence_confirmed'])
 p.initialize_orderable_google(out,cfg['policy_sample'])
 check_revision(out)
 return out

def validate_source_compatibility(raw,rows):
 # Reject a technical projection that drops, invents or changes a Woo-declared
 # model or restriction. The fallback is an already existing Woo attribute.
 expected={str(x['record']['id']):(tuple(x['record']['compatibility'] or [m.strip() for m in (x['e'].get('woo_models') or '').split(',') if m.strip()]),x['record']['restriction']) for x in raw}
 for r in rows:
  if (tuple(r['models']),r['restriction'])!=expected.get(r['id']):
   raise ValueError('Woo compatibility or restriction changed in feed projection')

def convert(root,out,policy,identifiers,photo_evidence,supplier=None,fixture=False):
 raw,m,at,digest=validate_bridge(root,fixture)
 cfg=json.loads(policy.read_text());ids=json.loads(identifiers.read_text());photos=json.loads(photo_evidence.read_text())
 abix=abix_index(supplier,fixture)
 generation=format_datetime(at.astimezone(timezone.utc),usegmt=True)
 changes=[];placeholder_hashes=confirmed_placeholder_hashes(ids);rows=[build_raw(x,cfg,ids,photos,abix,generation,changes,placeholder_hashes) for x in raw]
 if m.get("discovery_benefits"):
  for row in rows:row["discovery_benefits"]=m["discovery_benefits"]
 validate_source_compatibility(raw,rows)
 guard_new_gtin(rows)
 catalogue_gtin_review(rows)
 p.validate_master(rows)
 # Prevent the source catalogue and channel configuration from being silently truncated.
 if len(rows)+len(m['excluded_woo_ids'])!=m['woo_total']:raise ValueError('Unaccounted Woo items')
 out.parent.mkdir(parents=True,exist_ok=True)
 if out.exists():raise FileExistsError(out)
 stage=Path(tempfile.mkdtemp(prefix='.woo-source-',dir=out.parent))
 try:
  with (stage/'catalog.jsonl').open('w',encoding='utf8') as f:
   for r in rows:f.write(json.dumps(r,ensure_ascii=False,separators=(',',':'))+'\n')
  meta={**cfg['meta'],'discovery_benefits':m.get('discovery_benefits'),'snapshot_contract_version':1,'catalogue_count':len(rows),'woo_public_count':m['woo_total'],'excluded_woo_ids':m['excluded_woo_ids'],'source_catalog_sha256':sha(stage/'catalog.jsonl'),'source_captured_at':at.isoformat(),'source_generation':generation,'generation':generation,'source_manifest_sha256':digest,'fixture':fixture,'policy_sample':cfg['policy_sample'],'source_policy_sha256':sha(policy),'source_identifier_evidence_sha256':sha(identifiers),'source_photo_evidence_sha256':sha(photo_evidence),'supplier_evidence_sha256':sha(supplier) if supplier else None,'compiler_inputs_sha256':hashlib.sha256(''.join(sha(Path(__file__).with_name(n)) for n in ('woo_snapshot.py','feed_engine.py','render_channels.py','quality_rules.py','brand_reconciliation.py','identifier_rules.py','review_worklist.py','photo_qa.py','channel_preflight.py','image_review.py','supplier_group_audit.py','automatic_data_check.py','known-placeholder-hashes.json','epson_revision_guard.py')).encode()).hexdigest()}
  write_json(stage/'snapshot.json',meta)
  p.csvwrite(stage/'source-fixes.csv',changes,['id','sku','field','before','after','evidence'])
  os.replace(stage,out)
 finally:
  if stage.exists():shutil.rmtree(stage)
 return meta
if __name__=='__main__':
 a=argparse.ArgumentParser(description=__doc__);a.add_argument('--source-root',type=Path,required=True);a.add_argument('--out',type=Path,required=True);a.add_argument('--policy',type=Path,required=True);a.add_argument('--identifiers',type=Path,required=True);a.add_argument('--photos',type=Path,required=True);a.add_argument('--abix-xml',type=Path);a.add_argument('--fixture',action='store_true');v=a.parse_args()
 print(json.dumps(convert(v.source_root,v.out,v.policy,v.identifiers,v.photos,v.abix_xml,v.fixture),ensure_ascii=False,indent=2))
