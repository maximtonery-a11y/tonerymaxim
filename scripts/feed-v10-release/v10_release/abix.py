"""Private, fail-closed Abix acquisition. Never logs URL or supplier prices."""
from __future__ import annotations
import hashlib, json, os, re, tempfile, fcntl
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from xml.etree import ElementTree as ET

MAX_BYTES=25_000_000
MAX_AGE=36*3600
ALLOWED_HOSTS={'www.abix.sk','abix.sk'}
class NoRedirect(HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs): return None

def digest(b):return hashlib.sha256(b).hexdigest()
def now(): return datetime.now(timezone.utc)
def dt(s):return datetime.fromisoformat(s.replace('Z','+00:00'))
def private_dir(p):
 p=Path(p);p.mkdir(mode=0o700,parents=True,exist_ok=True)
 if p.is_symlink() or p.stat().st_mode&0o077:raise ValueError('Private directory required (0700)')
 return p

def atomic(p,b):
 fd,tmp=tempfile.mkstemp(prefix='.tmp-',dir=p.parent)
 try:
  with os.fdopen(fd,'wb') as f:f.write(b);f.flush();os.fsync(f.fileno())
  os.replace(tmp,p)
  fd=os.open(p.parent,os.O_RDONLY);os.fsync(fd);os.close(fd)
 finally:
  if os.path.exists(tmp):os.unlink(tmp)

def json_bytes(d):return json.dumps(d,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
def parse(b,minimum=6000):
 if len(b)>MAX_BYTES or re.search(br'<!\s*(DOCTYPE|ENTITY)',b,re.I):raise ValueError('Unsafe XML or size limit')
 r=ET.fromstring(b)
 if r.tag!='SHOP' or len(r)<minimum:raise ValueError('Incomplete Abix catalogue')
 result={}
 for x in r:
  i=(x.findtext('ITEM_ID') or '').strip();title=(x.findtext('PRODUCTNAME') or '').strip();cat=(x.findtext('CATEGORYTEXT') or '').strip()
  if x.tag!='SHOPITEM' or not i or not title or i in result:raise ValueError('Invalid or duplicate Abix identity')
  result[i]=(title,cat)
 return result

def validate_url(url):
 try:p=urlsplit(url)
 except ValueError:raise ValueError('Invalid Abix source URL') from None
 if p.scheme!='https' or p.hostname not in ALLOWED_HOSTS or p.username or p.password or p.port not in (None,443) or p.fragment:raise ValueError('Unapproved Abix origin')
 return url

def fetch(url):
 validate_url(url)
 request=Request(url,headers={'Accept':'application/xml,text/xml;q=0.9','Cache-Control':'no-cache','Pragma':'no-cache','User-Agent':'ToneryMAXIM-Feed-V10/1.0'})
 try:
  with build_opener(NoRedirect()).open(request,timeout=45) as r:
   if r.status!=200:raise ValueError('Abix HTTP status is not 200')
   b=r.read(MAX_BYTES+1);h={k.lower():v for k,v in r.headers.items()}
   if len(b)>MAX_BYTES:raise ValueError('Abix maximum size exceeded')
   if h.get('content-length') and int(h['content-length'])!=len(b):raise ValueError('Truncated Abix HTTP body')
   return b,h
 except Exception as e:raise ValueError('Abix retrieval failed: '+type(e).__name__) from None

def refresh(root,url,baseline=None,minimum=6000,clock=now,fetcher=fetch):
 """Use a trusted baseline file only for first initialization; never as current supplier data."""
 root=private_dir(root);validate_url(url)
 with (root/'refresh.lock').open('a') as lock:
  os.chmod(root/'refresh.lock',0o600);fcntl.flock(lock,fcntl.LOCK_EX)
  pointer=root/'current-abix.json';old=json.loads(pointer.read_text()) if pointer.exists() else None
  old_bytes=None
  if old:
   if not re.fullmatch('[a-f0-9]{64}',old['sha256']):raise ValueError('Unsafe supplier pointer')
   old_bytes=(root/(old['sha256']+'.xml')).read_bytes()
   if digest(old_bytes)!=old['sha256']:raise ValueError('Previous Abix content damaged')
  elif baseline is not None:old_bytes=Path(baseline).read_bytes()
  b,h=fetcher(url);at=clock();rows=parse(b,minimum);sha=digest(b)
  def stamp(k):
   if not h.get(k):return None
   d=parsedate_to_datetime(h[k]);return d.astimezone(timezone.utc)
  date=stamp('date');modified=stamp('last-modified')
  if not date or abs((at-date).total_seconds())>900 or int(h.get('age','0'))>900:raise ValueError('Abix HTTP response freshness not verified')
  if modified and not -300 <= (at-modified).total_seconds() <= MAX_AGE:raise ValueError('Abix supplier Last-Modified stale or future')
  changed=None
  if old_bytes is not None:
   previous=parse(old_bytes,minimum); removed=len(previous.keys()-rows.keys());added=len(rows.keys()-previous.keys())
   if max(removed,added)>=max(25,(len(previous)+19)//20):raise ValueError('Abix unexpected identity churn')
   changed=sha!=digest(old_bytes)
  # Without Last-Modified, successful fresh HTTP + a new body versus a trusted
  # preceding snapshot is evidence of a change, not a supplier generation timestamp.
  # Identical bodies are allowed for at most 36h from the last observed change.
  last_change=at.isoformat() if changed else old.get('last_change_observed_at') if old else None
  freshness=bool(modified or (last_change and 0 <= (at-dt(last_change)).total_seconds() <= MAX_AGE))
  if not freshness:raise ValueError('No fresh supplier-generation evidence; retain last good snapshot')
  target=root/(sha+'.xml')
  if target.exists() and digest(target.read_bytes())!=sha:raise ValueError('Existing Abix content hash mismatch')
  if not target.exists():atomic(target,b)
  meta={'schema':1,'sha256':sha,'count':len(rows),'retrieved_at':at.isoformat(),'http_date':date.isoformat(),'last_modified':modified.isoformat() if modified else None,'last_change_observed_at':last_change,'freshness':'supplier_last_modified' if modified else 'fresh_http_observed_content_change','previous_sha256':digest(old_bytes) if old_bytes is not None else None}
  atomic(pointer,json_bytes(meta));return meta

def current(root,clock=now):
 root=private_dir(root);m=json.loads((root/'current-abix.json').read_text());h=m['sha256'];at=clock()
 if not re.fullmatch('[a-f0-9]{64}',h) or not -300 <= (at-dt(m['retrieved_at'])).total_seconds() <= MAX_AGE:raise ValueError('Abix pointer stale or invalid')
 evidence=m.get('last_modified') or m.get('last_change_observed_at')
 if not evidence or not -300 <= (at-dt(evidence)).total_seconds() <= MAX_AGE:raise ValueError('Abix content evidence stale')
 path=root/(h+'.xml');b=path.read_bytes()
 if digest(b)!=h or len(parse(b))!=m['count']:raise ValueError('Abix snapshot integrity mismatch')
 return path,m
