"""Atomic release gate for the existing channel URLs. Private staging only until
an exact initial diff is approved. No channel/account writes and no secrets."""
from __future__ import annotations
import csv, fcntl, hashlib, io, json, os, re, shutil, tempfile
from datetime import datetime,timezone
from decimal import Decimal
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET
from .abix import atomic, json_bytes, private_dir, current, digest, dt
G='{http://base.google.com/ns/1.0}'
# Only known technical exports; never publish raw or review CSVs.
FILES={'merchant-feed.xml':('google','google-technical-NOT-FOR-IMPORT.xml'), 'heureka.xml':('heureka','heureka-technical-NOT-FOR-IMPORT.xml'), 'product-feed.xml':('ai','ai-technical-NOT-FOR-IMPORT.xml'), 'chatgpt-product-feed.csv':('gpt_direct','gpt_direct-technical-NOT-FOR-IMPORT.csv')}
# Extra channels share the very same checked V10 preview but have their own
# release gate. An anomaly here must never disable the four established feeds.
EXTRA_FILES={'chatgpt-product-feed-full.csv':('gpt_full','gpt_full-technical-NOT-FOR-IMPORT.csv'),
 'meta-feed.csv':('meta','meta-technical-NOT-FOR-IMPORT.csv'),
 'microsoft-feed.txt':('microsoft','microsoft-technical-NOT-FOR-IMPORT.txt'),
 'dsa-page-feed.csv':('dsa','dsa-technical-NOT-FOR-IMPORT.csv')}
MAX_AGE=36*3600

def load(p):return json.loads(Path(p).read_text())
def sha(p):return digest(Path(p).read_bytes())
def money(s):
 d=Decimal(str(s).replace(' EUR','').strip())
 if not d.is_finite() or d <= 0:raise ValueError('Invalid feed price')
 return str(d.quantize(Decimal('.01')))
def rows(path,channel):
 path=Path(path); out={}
 if channel in ('gpt_direct','gpt_full','meta','microsoft','dsa'):
  with path.open(encoding='utf-8-sig',newline='') as f:
   reader=csv.DictReader(f,delimiter='\t' if channel=='microsoft' else ',',quoting=csv.QUOTE_NONE if channel=='microsoft' else csv.QUOTE_MINIMAL)
   if not reader.fieldnames or len(set(reader.fieldnames))!=len(reader.fieldnames):raise ValueError('Invalid CSV headers')
   data=[]
   for r in reader:
    if None in r or any(v is None for v in r.values()):raise ValueError('Uneven CSV columns')
    if channel=='dsa':
     url=r['Page URL'];label=r['Custom label']
     if not label.strip() or len(label.split(';'))>20:raise ValueError('Invalid DSA labels')
     data.append((url,url,None,label));continue
    ai=channel.startswith('gpt')
    data.append((r['item_id' if ai else 'id'],r['url' if ai else 'link'],r['price_eur'] if channel=='gpt_full' else r.get('sale_price') or r['price'],r['availability']))
 else:
  root=ET.parse(path).getroot()
  if channel=='heureka':
   if root.tag!='SHOP':raise ValueError('Invalid Heureka root')
   data=[(x.findtext('ITEM_ID'),x.findtext('URL'),x.findtext('PRICE_VAT'),x.findtext('DELIVERY_DATE')) for x in root.findall('SHOPITEM')]
  else:
   if root.tag!='rss':raise ValueError('Invalid RSS root')
   data=[(x.findtext(G+'id'),x.findtext(G+'link'),x.findtext(G+'price'),x.findtext(G+'availability')) for x in root.findall('channel/item')]
 for ident,url,price,stock in data:
  p=urlsplit(url or '')
  if not ident or ident in out or p.scheme!='https' or p.hostname!='www.tonerymaxim.sk' or p.username or p.password:raise ValueError('Invalid feed identity or landing URL')
  out[ident]={'url':url,'price':money(price) if price is not None else None,'stock':stock or ''}
 if not out:raise ValueError('Empty feed')
 return out

def review(previews,abix_root,normalized,baseline,clock=lambda:datetime.now(timezone.utc),*,files=FILES,allow_new=False):
 """Verify exact generation + actual serialization + supplier snapshot + baseline diff.
 Return a deterministic review and digest; never change public pointers."""
 previews=Path(previews);normalized=Path(normalized); baseline=Path(baseline)
 ptr=load(previews/'current-preview.json');name=ptr['directory']
 if not re.fullmatch(r'preview-[0-9T]+-[a-f0-9]{10}',name):raise ValueError('Unsafe preview pointer')
 folder=previews/name
 for f,k in [('report.json','report_sha256'),('registry.json','registry_sha256'),('automatic-data-check.json','automatic_check_sha256')]:
  if sha(folder/f)!=ptr[k]:raise ValueError('Candidate manifest integrity failure')
 report=load(folder/'report.json');check=load(folder/'automatic-data-check.json');meta=load(normalized/'snapshot.json')
 if ptr['source_manifest_sha256']!=sha(normalized/'snapshot.json') or report['source_generation']!=meta['source_generation'] or ptr['generation']!=meta['source_generation']:raise ValueError('Candidate and normalized source do not match')
 if report.get('fixture') is not False or report.get('source_simulation') is not False or meta.get('fixture') is not False:raise ValueError('Fixture or simulated data cannot be released')
 if check['errors'] or check['checked_master_rows']!=report['catalogue_count']:raise ValueError('Automatic data verification failed')
 at=clock(); generated=parsedate_to_datetime(report['source_generation'])
 if not -300 <= (at-generated).total_seconds() <= MAX_AGE:raise ValueError('Woo generation not current')
 if abix_root is None:
  if meta.get('supplier_evidence_sha256') is not None:raise ValueError('Woo-only candidate contains a live supplier snapshot')
  supplier={'sha256':None,'last_modified':None}
 else:
  _,supplier=current(abix_root,clock)
  if meta.get('supplier_evidence_sha256')!=supplier['sha256']:raise ValueError('Abix evidence not bound to candidate')
 # The stored normalized snapshot is itself content-addressed, not editable policy text.
 if sha(normalized/'catalog.jsonl')!=meta['source_catalog_sha256']:raise ValueError('Normalized Woo records damaged')
 if not re.fullmatch('[a-f0-9]{64}',str(meta.get('source_manifest_sha256',''))) or not meta.get('source_captured_at') or abs((dt(meta['source_captured_at'])-generated).total_seconds())>=1:raise ValueError('Invalid Woo source binding')
 result={'schema':2 if abix_root is None else 1,'source_kind':'woo_only' if abix_root is None else 'legacy_supplier_assisted','preview':name,'source_generation':report['source_generation'],'source_manifest_sha256':ptr['source_manifest_sha256'],'supplier_sha256':supplier['sha256'],'supplier_freshness_at':supplier.get('last_modified') or supplier.get('last_change_observed_at'),'woo_manifest_sha256':meta.get('source_manifest_sha256'),'woo_generated_at':meta.get('source_captured_at'),'channels':{}}
 for public,(ch,file) in files.items():
  fp=folder/file; old=baseline/public
  if sha(fp)!=report['feed_sha256'][file]:raise ValueError('Technical export integrity failure')
  has_baseline=old.is_file()
  if not has_baseline and not allow_new:raise ValueError('Missing channel baseline')
  before,after=rows(old,ch) if has_baseline else {},rows(fp,ch); common=before.keys()&after.keys()
  expected=check['checks'][ch][file]
  if len(after)!=expected['count'] or expected['count']!=expected['expected']:raise ValueError('Technical file count mismatch')
  removed=sorted(before.keys()-after.keys());added=sorted(after.keys()-before.keys())
  changed_url=sorted(i for i in common if before[i]['url']!=after[i]['url']);changed_price=sorted(i for i in common if before[i]['price']!=after[i]['price']);changed_stock=sorted(i for i in common if before[i]['stock']!=after[i]['stock'])
  result['channels'][public]={'before':len(before),'after':len(after),'removed':removed,'added':added,'changed_url':changed_url,'changed_price':changed_price,'changed_stock':changed_stock,'baseline_sha256':sha(old) if has_baseline else None,'candidate_sha256':sha(fp),'quality_review_count':report['channel_preflight'][ch]['emitted_quality_review']}
 return result

def approval_digest(r):return digest(json_bytes(r))

def publish(previews,abix_root,normalized,baseline,state,approved_digest=None,clock=lambda:datetime.now(timezone.utc),*,files=FILES,allow_new=False):
 """First activation requires approval bound to the exact latest review. Later
 updates retain the old pointer if IDs/URLs or price changes are anomalous.
 `state` must be on the server's private persistent storage, not a webroot."""
 state=private_dir(state);previews=Path(previews)
 with (state/'publish.lock').open('a') as lock:
  os.chmod(state/'publish.lock',0o600);fcntl.flock(lock,fcntl.LOCK_EX)
  pointer=state/'current-release.json';old=load(pointer) if pointer.exists() else None
  if old:
   previous_dir=state/old['directory'];
   if not re.fullmatch(r'release-[a-f0-9]{64}',old['directory']) or not previous_dir.is_dir():raise ValueError('Previous release pointer invalid')
   for public in files:
    if sha(previous_dir/public)!=old['files'][public]:raise ValueError('Previous release integrity failure')
   baseline=previous_dir
  r=review(previews,abix_root,normalized,baseline,clock,files=files,allow_new=allow_new and not old);rd=approval_digest(r)
  if old and old['source_manifest_sha256']==r['source_manifest_sha256'] and old.get('supplier_sha256')==r['supplier_sha256'] and old.get('schema')==r['schema'] and all(old['files'][n]==r['channels'][n]['candidate_sha256'] for n in files):return {'status':'unchanged','release':old}
  if not old and approved_digest!=rd:raise ValueError('Initial release needs exact reviewed digest')
  if not old and allow_new:
   for name in ('chatgpt-product-feed-full.csv','dsa-page-feed.csv'):
    if name in r['channels'] and r['channels'][name]['baseline_sha256'] is None:raise ValueError('Existing public channel needs a captured baseline')
  for name,c in r['channels'].items():
   if not old and (len(c['removed'])>=max(25,(c['before']+19)//20) or c['changed_url'] or c['changed_price'] or c['changed_stock']):raise ValueError('Initial release held: abnormal channel diff')
  if old:
   if parsedate_to_datetime(r['source_generation'])<parsedate_to_datetime(old['source_generation']):raise ValueError('Release generation regressed')
   for name,c in r['channels'].items():
    threshold=max(25,(c['before']+19)//20)
    if len(c['removed'])>=threshold or len(c['added'])>=threshold or c['changed_url'] or len(c['changed_price'])>=max(25,(c['before']+4)//5) or len(c['changed_stock'])>=max(25,(c['before']+4)//5):raise ValueError('Automatic publication held: abnormal channel diff')
  dest=state/('release-'+rd)
  if dest.exists():
   if dest.is_symlink() or sha(dest/'review.json')!=rd or any(sha(dest/name)!=r['channels'][name]['candidate_sha256'] for name in files):raise ValueError('Existing release damaged')
  stage=Path(tempfile.mkdtemp(prefix='.release-',dir=state))
  try:
   for public,(_,file) in files.items():
    b=(previews/r['preview']/file).read_bytes()
    if digest(b)!=r['channels'][public]['candidate_sha256']:raise ValueError('Candidate changed since review')
    atomic(stage/public,b)
   atomic(stage/'review.json',json_bytes(r))
   if not dest.exists():os.rename(stage,dest)
   new={'schema':r['schema'],'source_kind':r['source_kind'],'directory':dest.name,'source_generation':r['source_generation'],'source_manifest_sha256':r['source_manifest_sha256'],'supplier_sha256':r['supplier_sha256'],'supplier_freshness_at':r['supplier_freshness_at'],'woo_manifest_sha256':r['woo_manifest_sha256'],'woo_generated_at':r['woo_generated_at'],'published_at':clock().isoformat(),'review_sha256':rd,'files':{name:r['channels'][name]['candidate_sha256'] for name in files}}
   atomic(pointer,json_bytes(new));return {'status':'published','release':new}
  finally:
   if stage.exists():shutil.rmtree(stage)
