"""Bound only derived private generations; never touch source Woo, input policy,
trusted baseline, pointer files or symlinks. Keep 3 newest + active pointer."""
import json,re,shutil,time
from pathlib import Path

def prune(parent,pattern,active,keep=3,age=7*86400,now=None):
 parent=Path(parent)
 if not parent.is_dir() or parent.is_symlink():return 0
 now=time.time() if now is None else now
 items=sorted([p for p in parent.iterdir() if re.fullmatch(pattern,p.name) and not p.is_symlink()],key=lambda p:p.stat().st_mtime,reverse=True)
 count=0
 for p in items[keep:]:
  if p.name in active or now-p.stat().st_mtime<age:continue
  if p.is_dir():shutil.rmtree(p)
  elif p.is_file():p.unlink()
  else:continue
  count+=1
 return count

def after_success(root,normalized,preview):
 root=Path(root);supplier=root/'supplier';releases=root/'releases';worker=root/'worker'
 # Pointer was verified by successful cycle. If a pointer cannot be interpreted,
 # skip retention entirely rather than risk deleting the active generation.
 active_release=set()
 if (releases/'current-release.json').exists():active_release.add(json.loads((releases/'current-release.json').read_text())['directory'])
 extras=root/'extra-releases';active_extra=set()
 if (extras/'current-release.json').exists():active_extra.add(json.loads((extras/'current-release.json').read_text())['directory'])
 return sum([prune(worker/'previews',r'preview-[0-9T]+-[a-f0-9]{10}',{preview}),prune(worker/'normalized',r'[0-9a-f]{64}',{Path(normalized).name}),prune(releases,r'release-[0-9a-f]{64}',active_release),prune(extras,r'release-[0-9a-f]{64}',active_extra)])
