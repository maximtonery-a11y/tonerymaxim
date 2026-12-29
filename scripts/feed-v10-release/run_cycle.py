"""Automatic local preview cycle: scheduled after a successful Woo cache sync.
No production URL switch, external upload or web write. Unix stdlib."""
import argparse,fcntl,json,os,tempfile,re
from datetime import datetime,timezone
from pathlib import Path
from feed_engine import compile_preview,load_snapshot,sha,write_json
from continuity_guard import summary,check
def run(source,root,fixture=False):
 root.mkdir(parents=True,exist_ok=True)
 with (root/'cycle.lock').open('a') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX)
  pointer=root/'current-preview.json'
  previous=json.loads(pointer.read_text()) if pointer.exists() else {}
  rows,meta=load_snapshot(source,fixture)
  continuity=summary(rows,meta)
  continuity_changes={}
  digest=sha(source/'snapshot.json')
  prior_dir=None;prior_integrity=False
  if previous:
   name=previous.get('directory','')
   if not re.fullmatch(r'preview-[0-9T]+-[a-f0-9]{10}',name):raise ValueError('Unsafe previous preview pointer')
   prior_dir=root/name
   try:
    prior_report=json.loads((prior_dir/'report.json').read_text())
    prior_integrity=(previous.get('report_sha256')==sha(prior_dir/'report.json') and
     previous.get('registry_sha256')==sha(prior_dir/'registry.json') and
     previous.get('automatic_check_sha256')==sha(prior_dir/'automatic-data-check.json') and
     bool(prior_report['feed_sha256']) and all(sha(prior_dir/file)==h for file,h in prior_report['feed_sha256'].items()))
   except (OSError,ValueError,KeyError):prior_integrity=False
  if previous.get('continuity_sha256'):
   continuity_path=prior_dir/'source-continuity.json'
   if not continuity_path.is_file() or sha(continuity_path)!=previous['continuity_sha256']:raise ValueError('Continuity hold: last accepted baseline damaged')
   continuity_changes=check(json.loads(continuity_path.read_text()),continuity)
  elif prior_integrity:
   # Upgrade from previous V10 preview: its verified registry protects against mass ID loss.
   old_ids=set(json.loads((prior_dir/'registry.json').read_text())['ids'])
   new_ids=set(continuity['rows'])
   if len(old_ids-new_ids)>=max(25,(len(old_ids)+19)//20):continuity_changes={'removed':len(old_ids-new_ids),'warnings':['catalogue_churn_on_migration']}
  if previous.get('source_manifest_sha256')==digest and prior_integrity and previous.get('continuity_sha256'):return {'status':'unchanged',**previous}
  name='preview-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%f')+'-'+digest[:10]
  report=compile_preview(source,root/name,prior_dir if prior_integrity else None,fixture)
  write_json(root/name/'source-continuity.json',continuity)
  candidate={'continuity_changes':continuity_changes,'continuity_sha256':sha(root/name/'source-continuity.json'),'directory':name,'source_manifest_sha256':digest,'release_allowed':False,'generation':report['source_generation'],'report_sha256':sha(root/name/'report.json'),'registry_sha256':sha(root/name/'registry.json'),'automatic_check_sha256':sha(root/name/'automatic-data-check.json')}
  fd,tmp=tempfile.mkstemp(prefix='.preview-pointer-',dir=root)
  try:
   with os.fdopen(fd,'w') as stream:
    json.dump(candidate,stream,ensure_ascii=False);stream.flush();os.fsync(stream.fileno())
   os.replace(tmp,pointer)
  finally:
   if os.path.exists(tmp):os.unlink(tmp)
  return {'status':'new_preview',**candidate}
if __name__=='__main__':
 a=argparse.ArgumentParser(description=__doc__);a.add_argument('--source',type=Path,required=True);a.add_argument('--state',type=Path,required=True);a.add_argument('--allow-fixture',action='store_true');v=a.parse_args()
 print(json.dumps(run(v.source,v.state,v.allow_fixture),ensure_ascii=False,indent=2))
