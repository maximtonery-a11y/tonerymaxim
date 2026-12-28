"""One unattended cycle: authorized Abix GET -> actual Woo shadow -> review ->
optional guarded public-release pointer. All storage private; no external uploads.
Without explicit exact first digest, generates review only. Existing release pointer
remains unchanged on any fault. The storefront must opt in to serving this pointer."""
import argparse, json, os, sys, fcntl
from pathlib import Path
from .abix import refresh,current,private_dir,atomic,json_bytes
from .publish import review,publish,approval_digest,sha
from shadow_worker import cycle as shadow
from woo_snapshot import validate_bridge
from .retention import after_success

def run(root,woo,policy,ident,photo,baseline,abix_url,abix_baseline=None,approve=None,activate=False):
 root=private_dir(root)
 with (root/'cycle.lock').open('a') as lock:
  os.chmod(root/'cycle.lock',0o600);fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
  return _run(root,woo,policy,ident,photo,baseline,abix_url,abix_baseline,approve,activate)

def _run(root,woo,policy,ident,photo,baseline,abix_url,abix_baseline,approve,activate):
 s=private_dir(root/'supplier');w=private_dir(root/'worker');releases=private_dir(root/'releases')
 refreshed=refresh(s,abix_url,abix_baseline);source,manifest=current(s)
 preview=shadow(Path(woo),w,Path(policy),Path(ident),Path(photo),source,False,False,80,None)
 candidates=[x for x in (w/'normalized').iterdir() if x.is_dir() and (x/'snapshot.json').is_file() and sha(x/'snapshot.json')==preview['source_manifest_sha256']]
 if len(candidates)!=1:raise ValueError('Unable to bind normalized source')
 norm=candidates[0]
 old=releases/'current-release.json';base=Path(baseline)
 if old.exists():
  p=json.loads(old.read_text());base=releases/p['directory']
 r=review(w/'previews',s,norm,base);rd=approval_digest(r)
 atomic(root/'latest-review.json',json_bytes(r))
 result={'supplier_count':manifest['count'],'supplier_freshness':manifest['freshness'],'source_generation':r['source_generation'],'review_sha256':rd,'channels':{k:{'before':x['before'],'after':x['after'],'added':len(x['added']),'removed':len(x['removed']),'changed_url':len(x['changed_url']),'changed_price':len(x['changed_price']),'changed_stock':len(x['changed_stock']),'quality_review_count':x['quality_review_count']} for k,x in r['channels'].items()},'published':False}
 if activate:
  if validate_bridge(Path(woo))[3]!=r['woo_manifest_sha256']:raise ValueError('Woo generation changed; retain existing output')
  result['release']=publish(w/'previews',s,norm,baseline,releases,approve);result['published']=True
 try:result['derived_generations_pruned']=after_success(root,norm,r['preview'])
 except (OSError,ValueError,KeyError):result['retention_warning']=True
 return result
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--root',required=True,type=Path);p.add_argument('--woo',required=True,type=Path);p.add_argument('--policy',required=True,type=Path);p.add_argument('--identifiers',required=True,type=Path);p.add_argument('--photos',required=True,type=Path);p.add_argument('--public-baseline',required=True,type=Path);p.add_argument('--abix-baseline',type=Path);p.add_argument('--approve');p.add_argument('--activate',action='store_true');a=p.parse_args()
 url=os.environ.get('ABIX_FEED_URL','')
 if not url:raise SystemExit('Existing ABIX_FEED_URL is required; no new credential requested')
 try:print(json.dumps(run(a.root,a.woo,a.policy,a.identifiers,a.photos,a.public_baseline,url,a.abix_baseline,a.approve,a.activate),ensure_ascii=False))
 except Exception as e: print('V10 release retained: '+str(e)[:200],file=sys.stderr);raise SystemExit(1)
