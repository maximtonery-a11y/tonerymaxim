"""Private deduplicated action queue. Do not merge physical identity conflicts or bundles."""
from collections import defaultdict, Counter

def group_key(r):
 s=r['source_control']
 facts=tuple(str(r.get(k,'')).casefold() for k in ('type','material','brand','color','capacity','chip','pack_contents'))
 if s.get('supplier') and s.get('supplier_item_id') and not s.get('is_bundle'):
  return (s['supplier'],s['supplier_item_id'],*facts)
 return ('WOO',r['id'],*facts)
def priority(r):
 q=r.get('google')
 if r['availability']=='in_stock' and q and 'Shopping_ads' not in q.get('destinations',[]):return 1
 return 2 if r['availability']=='in_stock' else 3
def build_worklist(rows,issues):
 by={r['id']:r for r in rows};groups=defaultdict(list)
 for issue in issues:
  r=by[issue['id']];groups[group_key(r)].append(issue)
 out=[]
 for key,items in groups.items():
  rs=[by[i] for i in sorted({i['id'] for i in items},key=str)]
  r=rs[0];sc=r['source_control']
  codes=sorted({x['reason'] for x in items})
  out.append({'priority':min(priority(x) for x in rs),'supplier':sc.get('supplier',''),'supplier_item_id':sc.get('supplier_item_id',''),'product_type':r['type'],'material':r['material'],'brand':r['brand'],'color':r['color'],'capacity':r['capacity'],'woo_cards':len(rs),'woo_ids':' | '.join(x['id'] for x in rs),'skus':' | '.join(x['sku'] for x in rs),'title':r['title'],'issue_codes':' | '.join(codes),'channels':' | '.join(sorted({x['channel'] for x in items})),'url':r['url']})
 out.sort(key=lambda x:(x['priority'],x['supplier'],x['supplier_item_id'],x['woo_ids']))
 return out
FIELDS=['priority','supplier','supplier_item_id','product_type','material','brand','color','capacity','woo_cards','woo_ids','skus','title','issue_codes','channels','url']
