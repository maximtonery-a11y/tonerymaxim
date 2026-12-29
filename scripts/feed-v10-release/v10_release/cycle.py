"""One unattended cycle: actual Woo shadow -> review ->
optional guarded public-release pointer. All storage private; no external uploads.
Without explicit exact first digest, generates review only. Existing release pointer
remains unchanged on any fault. The storefront must opt in to serving this pointer."""
import argparse, json, os, sys, fcntl
from pathlib import Path
from .abix import private_dir,atomic,json_bytes
from .publish import review,publish,approval_digest,sha,EXTRA_FILES,channel_warnings
from shadow_worker import cycle as shadow
from woo_snapshot import validate_bridge
from .retention import after_success

def run(root,woo,policy,ident,photo,baseline,approve=None,activate=False,extra_approve=None,extra_activate=False):
 root=private_dir(root)
 with (root/'cycle.lock').open('a') as lock:
  os.chmod(root/'cycle.lock',0o600);fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
  return _run(root,woo,policy,ident,photo,baseline,approve,activate,extra_approve,extra_activate)

def _run(root,woo,policy,ident,photo,baseline,approve,activate,extra_approve,extra_activate):
 w=private_dir(root/'worker');releases=private_dir(root/'releases')
 preview=shadow(Path(woo),w,Path(policy),Path(ident),Path(photo),None,False,False,80,None)
 candidates=[x for x in (w/'normalized').iterdir() if x.is_dir() and (x/'snapshot.json').is_file() and sha(x/'snapshot.json')==preview['source_manifest_sha256']]
 if len(candidates)!=1:raise ValueError('Unable to bind normalized source')
 norm=candidates[0]
 old=releases/'current-release.json';base=Path(baseline)
 if old.exists():
  p=json.loads(old.read_text());base=releases/p['directory']
 r=review(w/'previews',None,norm,base);rd=approval_digest(r)
 atomic(root/'latest-review.json',json_bytes(r))
 result={'source_kind':'woo_only','continuity_changes':preview.get('continuity_changes',{}),'source_generation':r['source_generation'],'review_sha256':rd,'channels':{k:{'before':x['before'],'after':x['after'],'added':len(x['added']),'removed':len(x['removed']),'changed_url':len(x['changed_url']),'changed_price':len(x['changed_price']),'changed_stock':len(x['changed_stock']),'quality_review_count':x['quality_review_count'],'warnings':channel_warnings(x)} for k,x in r['channels'].items()},'published':False}
 if activate:
  if validate_bridge(Path(woo))[3]!=r['woo_manifest_sha256']:raise ValueError('Woo generation changed; retain existing output')
  result['release']=publish(w/'previews',None,norm,baseline,releases,approve);result['published']=True
 # Same Woo snapshot and checked preview, independent optional publication.
 # Never hold or roll back the established feed release because an extra fails.
 try:
  extras=private_dir(root/'extra-releases');extra_base=root/'extra-baseline'
  ep=extras/'current-release.json';base=extras/json.loads(ep.read_text())['directory'] if ep.exists() else extra_base
  er=review(w/'previews',None,norm,base,files=EXTRA_FILES,allow_new=not ep.exists())
  atomic(root/'latest-extra-review.json',json_bytes(er))
  result['extra_review_sha256']=approval_digest(er)
  result['extra_channels']={k:{'before':x['before'],'after':x['after'],'has_baseline':x['baseline_sha256'] is not None,'removed':len(x['removed']),'added':len(x['added']),'changed_url':len(x['changed_url']),'changed_price':len(x['changed_price']),'changed_stock':len(x['changed_stock']),'quality_review_count':x['quality_review_count'],'warnings':channel_warnings(x)} for k,x in er['channels'].items()}
  if extra_activate:
   if validate_bridge(Path(woo))[3]!=er['woo_manifest_sha256']:raise ValueError('Woo generation changed; retain existing output')
   result['extra_release']=publish(w/'previews',None,norm,extra_base,extras,extra_approve,files=EXTRA_FILES,allow_new=True)
 except Exception as e:
  result['extra_status']='held';result['extra_error_type']=type(e).__name__
 try:result['derived_generations_pruned']=after_success(root,norm,r['preview'])
 except (OSError,ValueError,KeyError):result['retention_warning']=True
 return result
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--root',required=True,type=Path);p.add_argument('--woo',required=True,type=Path);p.add_argument('--policy',required=True,type=Path);p.add_argument('--identifiers',required=True,type=Path);p.add_argument('--photos',required=True,type=Path);p.add_argument('--public-baseline',required=True,type=Path);p.add_argument('--approve');p.add_argument('--activate',action='store_true');p.add_argument('--extra-approve');p.add_argument('--extra-activate',action='store_true');a=p.parse_args()
 try:print(json.dumps(run(a.root,a.woo,a.policy,a.identifiers,a.photos,a.public_baseline,a.approve,a.activate,a.extra_approve,a.extra_activate),ensure_ascii=False))
 except Exception as e: print('V10 release retained: '+str(e)[:200],file=sys.stderr);raise SystemExit(1)
