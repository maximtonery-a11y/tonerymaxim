"""Incremental, read-only media checks. Cache per URL + content hash. No substitution.
Complete image verification needs Pillow; never fetch arbitrary supplied hosts."""
import argparse,hashlib,io,json,os,subprocess,tempfile,time
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image,ImageChops
from datetime import datetime,timezone
Image.MAX_IMAGE_PIXELS=40_000_000
ALLOWED_HOSTS={'www.coloriq.store','coloriq.store','www.tonerymaxim.sk','tonerymaxim.sk'}
def safe_image_url(url):
 try:
  u=urlparse(url);return u.scheme=='https' and u.hostname in ALLOWED_HOSTS and u.port in (None,443) and not u.username and not u.password and not u.fragment and u.path.startswith(('/wp-content/uploads/','/images/'))
 except(ValueError,TypeError):return False
def content_screen(img):
 # Lightweight technical flag, never proof of product identity. Ignore texture/unknown backgrounds.
 im=img.convert('RGBA');im.thumbnail((512,512));w,h=im.size
 alpha=im.getchannel('A');bounds=None;known_bg=False
 if alpha.getextrema()[0]<10:
  known_bg=True;bounds=alpha.point(lambda x:255 if x>24 else 0).getbbox()
 else:
  rgb=im.convert('RGB')
  corners=[rgb.getpixel(p) for p in ((0,0),(w-1,0),(0,h-1),(w-1,h-1))]
  if all(min(c)>=245 for c in corners):
   known_bg=True;diff=ImageChops.difference(rgb,Image.new('RGB',(w,h),(255,255,255)))
   bands=diff.split();bounds=ImageChops.lighter(ImageChops.lighter(bands[0],bands[1]),bands[2]).point(lambda x:255 if x>30 else 0).getbbox()
 if not bounds:
  return {'review':'empty_or_uniform_image'} if known_bg else {'review':'','content_fraction':None}
 a,b,c,d=bounds;ratio=max((c-a)/w,(d-b)/h)
 return {'review':'very_small_content_area' if ratio<.45 else '', 'content_fraction':round(ratio,3)}
def inspect_image(url):
 if not safe_image_url(url):return [url,0,0,0,'',time.time(),'','unsafe_url']
 try:
  # bounded full download, no redirects and no credentials
  r=subprocess.run(['curl','-sS','--max-time','15','--max-filesize','10485760','--proto','=https','--write-out','\n%{http_code}',url],capture_output=True,timeout=18,check=False)
  data,status=r.stdout.rsplit(b'\n',1);status=int(status)
  if status!=200 or r.returncode:return [url,status,0,0,'',time.time(),'','http_or_size_error']
  img=Image.open(io.BytesIO(data));w,h=img.size;typ=img.format
  if typ not in ('JPEG','PNG','WEBP','GIF','BMP','TIFF'):raise ValueError('unsupported image')
  img.verify();img=Image.open(io.BytesIO(data));img.load();screen=content_screen(img)
  return [url,status,w,h,typ,time.time(),hashlib.sha256(data).hexdigest(),'decoded',screen]
 except(Exception):return [url,0,0,0,'',time.time(),'','decode_error']
def atomic_json(path,data):
 path.parent.mkdir(parents=True,exist_ok=True)
 fd,n=tempfile.mkstemp(prefix='.image-qa-',dir=path.parent)
 try:
  with os.fdopen(fd,'w',encoding='utf8') as f:json.dump(data,f,ensure_ascii=False,separators=(',',':'));f.flush();os.fsync(f.fileno())
  os.replace(n,path)
 finally:
  if os.path.exists(n):os.unlink(n)
def scan(rows,cache,max_images=80,inspect=inspect_image,delay=.35):
 existing=json.loads(cache.read_text()) if cache.exists() else {}
 urls={}
 for r in rows:
  if r.get('blocked'):continue
  # Google and stocked alternative photos first; remaining catalogue gradually.
  for u in [r.get('image'),(r.get('google') or {}).get('image_override')]:
   if u and safe_image_url(u):urls[u]=min(urls.get(u,9),0 if r['availability']=='in_stock' and r.get('google') and r['type'] in ('compatible','renovated') else 1 if r['availability']=='in_stock' and r.get('google') else 2)
 now=time.time();due=[]
 for u,priority in urls.items():
  v=existing.get(u,[]);last=v[5] if len(v)>5 and isinstance(v[5],(int,float)) else 0
  good=len(v)>7 and v[7]=='decoded' and min(v[2:4])>=500
  # New URLs first, failed photos retried at most daily, all complete images rechecked weekly.
  # Range/header-only historical measurements are not proof of full decode.
  if not last or now-last>(7*86400 if good else 86400):due.append((0 if not v else 1,priority,last,u))
 checked=0
 for _,_,_,u in sorted(due)[:max(0,min(max_images,250))]:
  v=inspect(u);existing[u]=v;checked+=1
  if v[1] in (429,503):break
  time.sleep(delay)
 if checked:atomic_json(cache,existing)
 return {'checked':checked,'due':len(due),'remaining':max(0,len(due)-checked)}
if __name__=='__main__':
 a=argparse.ArgumentParser(description=__doc__);a.add_argument('--catalogue',type=Path,required=True);a.add_argument('--cache',type=Path,required=True);a.add_argument('--max-images',type=int,default=80);v=a.parse_args()
 with v.catalogue.open() as f:rows=[json.loads(l) for l in f]
 print(json.dumps(scan(rows,v.cache,v.max_images)))
