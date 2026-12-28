"""One-time transfer of verified historical identity facts, not a supplier catalogue.
No networking. The existing certified release and current Woo manifest must match.
Every retained fact is bound to the exact Woo product identity, not to stock or price.
"""
import argparse,json,re
from pathlib import Path
from .abix import atomic,json_bytes,digest
from .publish import FILES,sha
from woo_snapshot import validate_bridge,woo_identity_digest

def freeze(raw,normalized,policy):
 meta=json.loads((normalized/'snapshot.json').read_text())
 if sha(normalized/'catalog.jsonl')!=meta['source_catalog_sha256']:raise ValueError('Previous normalized data hash mismatch')
 old={str(r['id']):r for r in map(json.loads,(normalized/'catalog.jsonl').read_text().splitlines())}
 if len(old)!=len(raw):raise ValueError('Source catalogue changed')
 cfg=json.loads(policy.read_text());proofs={}
 for x in raw:
  r=x['record'];prev=old[str(r['id'])];s=prev['source_control']
  if prev['sku']!=r['sku'] or prev['title']!=r['title']:raise ValueError('Historical identity mismatch')
  if s.get('supplier')=='ABIX' and s.get('supplier_item_id') and s.get('abix_title_v9') and s.get('abix_category_v9'):
   if s.get('supplier_identity_changed'):continue
   proofs[str(r['id'])]={'woo_identity_sha256':woo_identity_digest(x),'supplier':'ABIX','supplier_item_id':s['supplier_item_id'],'verified_title':s['abix_title_v9'],'verified_category':s['abix_category_v9']}
 cfg['verified_woo_identity']=proofs
 return cfg

def migrate(woo,state,policy,out):
 raw,_,_,w=validate_bridge(woo)
 r=state/'releases';p=json.loads((r/'current-release.json').read_text());name=p['directory']
 if not re.fullmatch(r'release-[a-f0-9]{64}',name) or p['review_sha256']!=name[8:] or p['woo_manifest_sha256']!=w:raise ValueError('Certified release must match current Woo')
 d=r/name
 if sha(d/'review.json')!=p['review_sha256'] or any(sha(d/n)!=p['files'][n] for n in FILES):raise ValueError('Certified release integrity mismatch')
 candidates=[f for f in (state/'worker/normalized').iterdir() if f.is_dir() and (f/'snapshot.json').is_file() and sha(f/'snapshot.json')==p['source_manifest_sha256']]
 if len(candidates)!=1:raise ValueError('Cannot bind previous verified normalized data')
 meta=json.loads((candidates[0]/'snapshot.json').read_text())
 if meta.get('source_manifest_sha256')!=w or meta.get('fixture') is not False:raise ValueError('Unexpected prior source')
 cfg=freeze(raw,candidates[0],policy)
 if not cfg['verified_woo_identity']:raise ValueError('No verified facts migrated')
 if out.exists():raise FileExistsError(out)
 atomic(out,json_bytes(cfg))
 return {'retained_verified_card_facts':len(cfg['verified_woo_identity']),'woocommerce_rows':len(raw)}

if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__)
 for field in ('woo','state','policy','out'):p.add_argument('--'+field,required=True,type=Path)
 a=p.parse_args();print(json.dumps(migrate(a.woo,a.state,a.policy,a.out)))
