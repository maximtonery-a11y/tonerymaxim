"""Group evidence work by exact URL; no automatic claim that a photo matches."""
from collections import defaultdict, Counter
from urllib.parse import urlsplit
import re
import render_channels as p
GENERIC_NAME=re.compile(r'univerzal|universal|motyl|placeholder|hatona-schvaleny|renovacia-oranzova',re.I)
def generic_named(url):
 return bool(GENERIC_NAME.search(urlsplit(url).path))
def build_image_review(rows,grows,out):
 groups=defaultdict(list)
 gids={r['id'] for r in grows}
 for r in rows:
  if r['blocked']:continue
  if p.image_ok(r['image']):groups[r['image']].append((r,'source'))
 for r in grows:
  u=r['google']['image_override'] or r['image']
  if p.image_ok(u):groups[u].append((r,'google'))
 result=[]
 for url,members in groups.items():
  rr={r['id']:r for r,_ in members}
  google={r['id'] for r,channel in members if channel=='google'}
  fingerprints={(r['type'],r['material'],r['brand'],r['color'],r['capacity'],bool(r['source_control'].get('is_bundle'))) for r in rr.values()}
  physical={(r['source_control'].get('supplier'),r['source_control'].get('supplier_item_id')) for r in rr.values() if r['source_control'].get('supplier_item_id')}
  reasons=[]
  if generic_named(url):reasons.append('generic_filename_review')
  if len(fingerprints)>1:reasons.append('same_url_different_product_attributes')
  if len(physical)>1:reasons.append('same_url_different_supplier_items')
  if any(not r['source_control'].get('image_identity_confirmed') or (ch=='google' and (r['google'] or {}).get('image_override') and not r['source_control'].get('google_image_identity_confirmed')) for r,ch in members):reasons.append('visual_identity_unverified')
  result.append({'priority':1 if google and len(reasons)>1 else 2 if google else 3,'image_url':url,'product_count':len(rr),'google_count':len(google),'distinct_fact_profiles':len(fingerprints),'distinct_supplier_items':len(physical),'product_ids':' | '.join(sorted(rr)),'google_ids':' | '.join(sorted(google)),'example_title':next(iter(rr.values()))['title'],'review_reasons':' | '.join(reasons)})
 result.sort(key=lambda x:(x['priority'],-x['google_count'],-x['product_count'],x['image_url']))
 p.csvwrite(out/'image-identity-review.csv',result,['priority','image_url','product_count','google_count','distinct_fact_profiles','distinct_supplier_items','product_ids','google_ids','example_title','review_reasons'])
 return {'distinct_urls':len(result),'google_urls':sum(bool(x['google_count']) for x in result),'google_shared_mixed_fact_urls':sum(bool(x['google_count'] and x['distinct_fact_profiles']>1) for x in result),'google_shared_mixed_fact_cards':sum(x['google_count'] for x in result if x['distinct_fact_profiles']>1),'google_generic_filename_urls':sum(bool(x['google_count'] and 'generic_filename_review' in x['review_reasons']) for x in result),'google_generic_filename_cards':sum(x['google_count'] for x in result if 'generic_filename_review' in x['review_reasons'])}
