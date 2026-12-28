"""A no-publish worker for the private Woo sync source. Run after normal sync,
or poll with cron/systemd; a manifest/content change triggers an atomic preview.
All state lives on a private volume. Never writes to Woo or external channels."""
import argparse,fcntl,hashlib,json,sys
from pathlib import Path
from woo_snapshot import convert,validate_bridge
from feed_engine import sha,VERSION
from run_cycle import run

def cycle(src,state,policy,ident,photo,supplier=None,fixture=False,scan_images=False,max_images=80,observations=None):
 state.mkdir(parents=True,exist_ok=True)
 with (state/'worker.lock').open('a') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX)
  _,_,_,digest=validate_bridge(src,fixture)
  inputs=[digest,sha(policy),sha(ident),sha(photo),VERSION,sha(Path(__file__)),sha(Path(__file__).with_name('woo_snapshot.py')),sha(Path(__file__).with_name('feed_engine.py')),sha(Path(__file__).with_name('render_channels.py')),sha(Path(__file__).with_name('quality_rules.py')),sha(Path(__file__).with_name('brand_reconciliation.py')),sha(Path(__file__).with_name('identifier_rules.py')),sha(Path(__file__).with_name('review_worklist.py')),sha(Path(__file__).with_name('photo_qa.py')),sha(Path(__file__).with_name('channel_preflight.py')),sha(Path(__file__).with_name('image_review.py')),sha(Path(__file__).with_name('supplier_group_audit.py')),sha(Path(__file__).with_name('automatic_data_check.py')),sha(Path(__file__).with_name('known-placeholder-hashes.json')),sha(Path(__file__).with_name('run_cycle.py')),sha(Path(__file__).with_name('continuity_guard.py')),sha(Path(__file__).with_name('epson_revision_guard.py')),sha(Path(__file__).with_name('reconciliation_watch.py'))]
  if supplier:inputs.append(sha(supplier))
  token=hashlib.sha256('|'.join(inputs).encode()).hexdigest()
  target=state/'normalized'/token
  if not target.exists():convert(src,target,policy,ident,photo,supplier,fixture)
  if scan_images and not fixture:
   from photo_qa import scan
   with (target/'catalog.jsonl').open() as stream:rows=[json.loads(line) for line in stream]
   scan(rows,photo,max_images)
   # Photo evidence is a separate, content-addressed input. Rebuild only if modified.
   inputs=[digest,sha(policy),sha(ident),sha(photo),VERSION,sha(Path(__file__)),sha(Path(__file__).with_name('woo_snapshot.py')),sha(Path(__file__).with_name('feed_engine.py')),sha(Path(__file__).with_name('render_channels.py')),sha(Path(__file__).with_name('quality_rules.py')),sha(Path(__file__).with_name('brand_reconciliation.py')),sha(Path(__file__).with_name('identifier_rules.py')),sha(Path(__file__).with_name('review_worklist.py')),sha(Path(__file__).with_name('photo_qa.py')),sha(Path(__file__).with_name('channel_preflight.py')),sha(Path(__file__).with_name('image_review.py')),sha(Path(__file__).with_name('supplier_group_audit.py')),sha(Path(__file__).with_name('automatic_data_check.py')),sha(Path(__file__).with_name('known-placeholder-hashes.json')),sha(Path(__file__).with_name('run_cycle.py')),sha(Path(__file__).with_name('continuity_guard.py')),sha(Path(__file__).with_name('epson_revision_guard.py')),sha(Path(__file__).with_name('reconciliation_watch.py'))]
   if supplier:inputs.append(sha(supplier))
   token=hashlib.sha256('|'.join(inputs).encode()).hexdigest();target=state/'normalized'/token
   if not target.exists():convert(src,target,policy,ident,photo,supplier,fixture)
  # A newer source may have arrived while normalization was in progress.
  # Do not publish even a private preview based on the superseded source.
  if validate_bridge(src,fixture)[3]!=digest:raise ValueError('Woo generation superseded; retain last successful preview')
  result=run(target,state/'previews',fixture)
  if observations is not None:
   from reconciliation_watch import run as monitor
   audit=monitor(state/'previews'/result['directory'],observations,state/'external-check')
   result['external_check']={k:v['status'] for k,v in audit['channels'].items()}
   result['external_change_detected']=audit['changed_since_last_check']
  return result
if __name__=='__main__':
 a=argparse.ArgumentParser(description=__doc__);a.add_argument('--source-root',type=Path,required=True);a.add_argument('--state',type=Path,required=True);a.add_argument('--policy',type=Path,required=True);a.add_argument('--identifiers',type=Path,required=True);a.add_argument('--photos',type=Path,required=True);a.add_argument('--abix-xml',type=Path);a.add_argument('--fixture',action='store_true');a.add_argument('--observations',type=Path);a.add_argument('--scan-images',action='store_true');a.add_argument('--max-images',type=int,default=80);v=a.parse_args()
 try:print(json.dumps(cycle(v.source_root,v.state,v.policy,v.identifiers,v.photos,v.abix_xml,v.fixture,v.scan_images,v.max_images,v.observations),ensure_ascii=False))
 except(Exception) as e:
  print('Preview retained: '+str(e)[:250],file=sys.stderr);raise SystemExit(1)
