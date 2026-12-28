"""Evidence-based shared supplier article review. Never merges offers."""
import re
from itertools import combinations
from collections import Counter
import unicodedata
import render_channels as p
def norm(text):
 return re.sub(r'[^A-Z0-9]','',unicodedata.normalize('NFKD',str(text)).encode('ascii','ignore').decode().upper())
def codes(title):
 # Retain exact alphanumeric codes; expand slash shorthand such as CRG-725/712/713.
 out=set();prefix=''
 for chunk in re.findall(r'[A-Z0-9]+(?:[-][A-Z0-9]+)*(?:/[A-Z0-9]+(?:[-][A-Z0-9]+)*)*',str(title).upper()):
  for n,t in enumerate(chunk.split('/')):
   m=re.fullmatch(r'([A-Z]+-)([0-9][A-Z0-9]*)',t)
   if m:prefix=m.group(1)
   elif n==0:prefix=''
   if n and prefix and re.fullmatch(r'[0-9][A-Z0-9]*',t):t=prefix+t
   if re.search('[A-Z]',t) and re.search('[0-9]',t):out.add(norm(t))
 return out
def refs(row):
 return {norm(v) for v in re.split(r'[,;/()]',row['oem_references']) if len(norm(v))>=4}
COLORS={'cierna':'BK','azurova':'C','purpurova':'M','zlta':'Y','black':'BK','cyan':'C','magenta':'M','yellow':'Y'}
def match_code(row,title):
 c=codes(title);ref=refs(row)
 if c&ref:return 'exact'
 # For explicitly colour-coded Canon toner families, supplier often omits
 # color suffix; accept only when the supplier expressly says same color.
 # Never strip H, X or XL capacity suffixes.
 col=COLORS.get(norm(row['color']).lower(),'')
 ts=norm(title);supcol=[k for k in ('BLACK','CYAN','MAGENTA','YELLOW') if k in ts]
 expected={'BK':'BLACK','C':'CYAN','M':'MAGENTA','Y':'YELLOW'}.get(col)
 if expected and supcol==[expected]:
  for s in ref:
   if s.startswith('CRG') and s.endswith(col) and s[:-len(col)] in c:return 'family_and_explicit_colour'
 return 'not_proven_from_supplier_title'
def pages(s):
 # Anchored capacity unit; don't accidentally parse preceding OEM digits.
 a=re.findall(r'(?<![A-Za-z0-9])([0-9]{1,3}(?:[ .\u00a0,][0-9]{3})+|[0-9]+)\s*(?:strán|str\.|kópií|pages)(?![A-Za-z])',s,re.I)
 return [int(re.sub(r'\D','',x)) for x in a]
def analyse(groups,rows):
 byid={r['id']:r for r in rows};out=[];cards=[]
 for g in groups:
  items=[byid[i] for i in g['ids'].split(' | ')]
  src={r['source_control'].get('abix_title_v9','') for r in items}
  title=next(iter(src)) if len(src)==1 else ''
  title=title or ''
  sets=[{norm(m) for m in r['models'] if norm(m)} for r in items]
  if not all(sets):rel='missing_models'
  elif all(m==sets[0] for m in sets):rel='identical'
  elif all(not x&y for x,y in combinations(sets,2)):rel='disjoint'
  else:rel='overlap'
  mismatch=[k for k in ('type','material','brand','color','capacity','chip','chip_limitation','restriction','condition','pack_contents','gtin','mpn') if len({norm(r[k]) for r in items})>1]
  supplier_yield=pages(title)
  yield_mismatch=[r['id'] for r in items if len(supplier_yield)==1 and len(pages(r['capacity']))==1 and supplier_yield!=pages(r['capacity'])]
  equal_commercial=len({(r['price'],tuple(sorted(r['google']['destinations']))) for r in items})==1
  matches=[match_code(r,title) for r in items]
  if mismatch or yield_mismatch:decision='fact_conflict_review'
  elif rel=='identical' and equal_commercial and all(m!='not_proven_from_supplier_title' for m in matches):decision='likely_duplicate_review_google_only'
  elif rel=='disjoint':decision='preserve_distinct_compatibility_review'
  elif rel=='overlap':decision='preserve_overlap_review'
  else:decision='review_missing_evidence'
  # Stable synced parent is only a recommendation for review, never a removal.
  childparents={r['source_control'].get('synced_parent_id') for r in items if r['source_control'].get('synced_parent_id')}
  possible=[r['id'] for r in items if r['id'] in childparents]
  winner=possible[0] if decision=='likely_duplicate_review_google_only' and len(possible)==1 else ''
  out.append(dict(group=g['group'],ids=g['ids'],cards=len(items),supplier_title=title,model_relation=rel,physical_differences=' | '.join(mismatch),supplier_pages=str(supplier_yield[0]) if len(supplier_yield)==1 else '',supplier_yield_mismatch_ids=' | '.join(yield_mismatch),exact_or_family_matches=sum(m!='not_proven_from_supplier_title' for m in matches),unproved_aliases=sum(m=='not_proven_from_supplier_title' for m in matches),recommendation=decision,proposed_google_primary=winner,paid_unchanged='yes',action='preserve_all_ids; no publication'))
  for r,m in zip(items,matches):
   cards.append(dict(group=g['group'],id=r['id'],sku=r['sku'],title=r['title'],oem=r['oem_references'],capacity=r['capacity'],color=r['color'],supplier_oem_match=m,model_relation=rel,models=' | '.join(r['models']),url=r['url'],status=decision))
 return out,cards
def write(groups,rows,out):
 gs,cs=analyse(groups,rows)
 if gs:
  p.csvwrite(out/'google-supplier-evidence-v9.csv',gs,list(gs[0]))
  p.csvwrite(out/'google-supplier-cards-v9.csv',cs,list(cs[0]))
 return {'groups':len(gs),'cards':len(cs),'decisions':dict(Counter(g['recommendation'] for g in gs)),'model_relations':dict(Counter(g['model_relation'] for g in gs)),'supplier_alias_unproved_cards':sum(g['unproved_aliases'] for g in gs),'supplier_yield_mismatch_cards':sum(len(g['supplier_yield_mismatch_ids'].split(' | ')) for g in gs if g['supplier_yield_mismatch_ids']),'suggested_primary_only':sum(bool(g['proposed_google_primary']) for g in gs),'automatic_merges':0}
