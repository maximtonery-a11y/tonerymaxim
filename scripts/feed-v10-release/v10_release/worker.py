"""Private unattended runner. A normal Woo shadow generation triggers exactly one
successful preview cycle; retry failed cycles, never force Woo synchronization."""
import json,os,sys,time
from pathlib import Path
from urllib.request import Request,build_opener
from .abix import NoRedirect,private_dir,atomic,json_bytes
from .publish import FILES,rows
from .cycle import run

def capture_public(root):
 root=private_dir(root)
 for name,(ch,_) in FILES.items():
  with build_opener(NoRedirect()).open(Request('https://www.tonerymaxim.sk/'+name,headers={'Accept':'*/*','Cache-Control':'no-cache','User-Agent':'ToneryMAXIM-Feed-V10/1.0'}),timeout=45) as r:
   data=r.read(64*1024*1024+1)
   if r.status!=200 or not data or len(data)>64*1024*1024:raise ValueError('Public baseline capture failed')
   atomic(root/name,data);rows(root/name,ch)
 return root

def main():
 root=private_dir(Path(os.environ.get('TM_FEED_V10_STATE','/state')))
 woo=Path(os.environ.get('TM_FEED_V10_WOO_SOURCE','/woo')); inputs=Path(os.environ.get('TM_FEED_V10_INPUTS','/inputs'))
 activate=os.environ.get('TM_FEED_V10_AUTO_PUBLISH')=='1';approve=os.environ.get('TM_FEED_V10_INITIAL_APPROVAL')
 extra_activate=os.environ.get('TM_FEED_V10_EXTRA_AUTO_PUBLISH')=='1';extra_approve=os.environ.get('TM_FEED_V10_EXTRA_INITIAL_APPROVAL')
 # Fail immediately if private policy/evidence was not provisioned. No guessed defaults.
 for n in ('channel-policy.json','identifier-evidence.json','photo-evidence.json'):
  if not (inputs/n).is_file():raise SystemExit('Private evidence inputs not provisioned')
 while True:
  try:
   q=json.loads((woo/'current-source.json').read_text()); token=q['manifest_sha256']+':'+str(activate)+':'+str(approve or '')+':'+str(extra_activate)+':'+str(extra_approve or '')+':'+':'.join(__import__('hashlib').sha256(p.read_bytes()).hexdigest() for p in [*sorted(Path(__file__).parent.glob('*.py')),*sorted(Path(__file__).parent.parent.glob('*.py')),*(inputs/n for n in ('channel-policy.json','identifier-evidence.json','photo-evidence.json'))])
   marker=root/'last-success.json';old=json.loads(marker.read_text()) if marker.exists() else {}
   # Retry after 6h to check integrity even when Woo is unchanged.
   if old.get('token')!=token or time.time()-old.get('at',0)>6*3600:
    baseline=root/'public-baseline'
    if not (root/'releases/current-release.json').exists():capture_public(baseline)
    r=run(root,woo,inputs/'channel-policy.json',inputs/'identifier-evidence.json',inputs/'photo-evidence.json',baseline,approve,activate,extra_approve,extra_activate)
    if not (extra_activate and r.get('extra_status')=='held'):atomic(marker,json_bytes({'token':token,'at':time.time()}))
    print(json.dumps(r,ensure_ascii=False),flush=True)
  except Exception as e:
   # The URL, supplier contents, and per-product records are never logged.
   print('V10 cycle retained: '+type(e).__name__+'; check private audit state',file=sys.stderr,flush=True)
  time.sleep(900)
if __name__=='__main__':main()
