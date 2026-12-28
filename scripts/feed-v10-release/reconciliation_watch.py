"""Read-only external processed-data monitor. No API write code, no upload.
An ingest manifest binds an independently obtained platform export to the exact
expected feed hash. Historical or unbound evidence is comparative, not a pass.
"""
from pathlib import Path
from datetime import datetime,timezone
from collections import Counter
import csv, json, os, tempfile, argparse
import hashlib, re
import xml.etree.ElementTree as ET
from automatic_data_check import FILES, actual, unique, digest, number, G, t

PROTECTED=('title','description','price','availability','url','image','brand','gtin','mpn','identifier_exists','condition','category','excluded','labels','shipping')
EXTERNAL={'google','heureka','meta','microsoft','gpt_direct','dsa'}
TECH={c:c+'-technical-NOT-FOR-IMPORT'+Path(n).suffix for c,n in FILES.items() if c in EXTERNAL}
def iso(value):
 d=datetime.fromisoformat(value.replace('Z','+00:00'))
 if not d.tzinfo:raise ValueError('capture time timezone missing')
 return d
def atomic(path,x):
 path.parent.mkdir(parents=True,exist_ok=True)
 fd,tmp=tempfile.mkstemp(prefix='.check-',dir=path.parent)
 try:
  with os.fdopen(fd,'w',encoding='utf-8') as f:json.dump(x,f,ensure_ascii=False,indent=2,default=str);f.flush();os.fsync(f.fileno())
  os.replace(tmp,path)
 finally:
  if os.path.exists(tmp):os.unlink(tmp)
def google_export(path):
 # Actual Czech Merchant Center download, complete offer-level processed data.
 # ID + product scope must be unique; never strip leading zeros.
 with path.open(encoding='utf-8-sig',newline='') as f:
  rd=csv.DictReader(f,delimiter='\t')
  shipping_col='doprava(cena dopravy:maximální doba zpracování:maximální_doba_přepravy:minimální doba zpracování:minimální_doba_přepravy:země:způsob dopravy)'
  structured_title='structured title(content:digital source type)';structured_description='structured description(content:digital source type)'
  needed={shipping_col,structured_title,structured_description,'id','název','popis','cena','dostupnost','url','url obrázku','značka','gtin','mpn','identifikátor existuje','stav','kategorie produktu google','vyloučená destinace','štítek zdroje','jazyk','kanál'}|{'vlastní štítek '+str(i) for i in range(5)}
  if not needed<=set(rd.fieldnames or []):raise ValueError('Incomplete Merchant export schema: '+str(sorted(needed-set(rd.fieldnames or []))))
  if len(rd.fieldnames)!=len(set(rd.fieldnames)):raise ValueError('duplicate Merchant columns')
  for x in rd:
   if x['štítek zdroje']!='SK' or x['jazyk']!='sk' or x['kanál']!='online':raise ValueError('unexpected country/language/channel')
   def content(plain,structured):
    if plain:return plain
    value=x[structured]
    return value.rsplit(':',1)[0] if value.endswith(':trained_algorithmic_media') or value.endswith(':default') else value
   yield x['id'],{'title':content(x['název'],structured_title),'description':content(x['popis'],structured_description),'price':number(x['cena']),'availability':{'skladem':'in_stock','není skladem':'out_of_stock','na objednávku':'backorder','předobjednávka':'pre_order'}.get(x['dostupnost'],x['dostupnost']),'url':x['url'],'image':x['url obrázku'],'brand':x['značka'],'gtin':x['gtin'],'mpn':x['mpn'],'identifier_exists':{'ano':'yes','ne':'no','yes':'yes','no':'no','':''}.get(x['identifikátor existuje'].lower(),x['identifikátor existuje']),'condition':{'nové':'new','repasované':'refurbished','použité':'used'}.get(x['stav'],x['stav']),'category':x['kategorie produktu google'],'excluded':tuple(sorted({'Reklamy v Nákupech Google':'Shopping_ads','Bezplatné záznamy':'Free_listings'}.get(v.strip(),v.strip()) for v in x['vyloučená destinace'].split(',') if v.strip())),'labels':tuple(x['vlastní štítek '+str(i)] for i in range(5)), 'shipping':tuple(v.split(':',1)[0] for v in x[shipping_col].split(',') if v.strip())}
def expected(path,ch):
 a=unique(actual(path,ch))
 if ch=='google':
  for x in ET.parse(path).findall('.//item'):
   i=t(x,G+'id');a[i]['title']=t(x,G+'title') or t(x,G+'structured_title/'+G+'content');a[i]['description']=t(x,G+'description') or t(x,G+'structured_description/'+G+'content')
 return a

def normalized_json(path):
 # An explicit adapter to canonical processed export fields, not fabricated
 # response. Missing fields are kept absent and flagged, never imputed.
 data=json.loads(path.read_text())
 if not isinstance(data,list):raise ValueError('expected list of processed records')
 for row in data:
  if not isinstance(row,dict) or not isinstance(row.get('id'),str):raise ValueError('invalid normalized row ID')
  r={k:v for k,v in row.items() if k!='id'}
  for k in ('price','regular','sale'):
   if k in r and r[k] is not None:r[k]=number(r[k])
  for k in ('excluded','labels','shipping','models'):
   if k in r:r[k]=tuple(r[k])
  yield row['id'],r

def compare(exp,obs,ch):
 counts=Counter();details=[]
 for i in sorted(exp.keys()-obs.keys()):details.append({'id':i,'field':'id','expected':'present','observed':'missing','kind':'missing_offer'});counts['missing_offer']+=1
 for i in sorted(obs.keys()-exp.keys()):details.append({'id':i,'field':'id','expected':'excluded or not sent','observed':'present','kind':'unexpected_offer'});counts['unexpected_offer']+=1
 for i in sorted(exp.keys()&obs.keys()):
  a,b=exp[i],obs[i]
  for k,v in a.items():
   if k not in b:
    counts['unobserved_'+k]+=1;continue
   w=b[k]
   # When Google defaults omitted identifier flag, YES is not proof of an
   # assigned UPI. Never accept/produce NO for an unknown state.
   if ch=='google' and k=='identifier_exists' and v=='' and w in ('','yes'):continue
   if w!=v:
    counts[k]+=1;kind='value_difference'
    if k=='identifier_exists' and v=='' and w=='no':kind='unknown_overridden_to_no'
    if k=='identifier_exists' and v=='yes' and w=='no':kind='verified_identifier_ignored'
    details.append({'id':i,'field':k,'expected':str(v),'observed':str(w),'kind':kind})
 return dict(expected=len(exp),observed=len(obs),matched=len(exp.keys()&obs.keys()),differences=dict(counts),observed_difference_rows=len(details),unobserved_checks=sum(v for k,v in counts.items() if k.startswith('unobserved_'))),details

def simulate_rules(feed, observed_rules,desired_rules):
 exp=expected(feed,'google')
 def evaluate(r,rules,supp=None):
  result=dict(r)
  if rules['supplemental_precedence'] and supp:
   for k,v in supp.items():
    if v not in ('',None):result[k]=v
  if rules['missing_identifier_force_no'] and not result.get('identifier_exists'):result['identifier_exists']='no'
  return result
 current=Counter();fixed=Counter();stress=0
 for i,r in exp.items():
  current[evaluate(r,observed_rules).get('identifier_exists','')]+=1
  fixed[evaluate(r,desired_rules).get('identifier_exists','')]+=1
  hostile={k:'STALE' for k in ('title','description','brand','mpn','gtin','url','image','price','availability','condition','category','labels','excluded','shipping')};hostile['identifier_exists']='no'
  assert evaluate(r,desired_rules,hostile)==r
  if evaluate(r,observed_rules,hostile)!=r:stress+=1
 return {'offers':len(exp),'current_rule_on_candidate_without_raw_supplement':dict(current),'proposed_primary_only':dict(fixed),'unknown_forced_no_by_rule':sum(r['identifier_exists']=='' for r in exp.values()),'simulated_stale_overrides_blocked_for_all':stress,'actual_supplemental_rows_not_available':True,'applied_to_live_account':False}

def run(folder,observations,out,now=None):
 folder=Path(folder); observations=Path(observations);out=Path(out)
 now=now or datetime.now(timezone.utc)
 report={'schema':1,'checked_at':now.isoformat(),'release_allowed':False,'channels':{}}
 for ch in sorted(EXTERNAL):
  e=folder/TECH[ch];entry={'expected_file':e.name,'expected_sha256':digest(e),'status':'unobserved'}
  mp=observations/(ch+'.json')
  if not mp.is_file():report['channels'][ch]=entry;continue
  try:
   m=json.loads(mp.read_text());name=m['file']
   if not isinstance(name,str) or Path(name).name!=name:raise ValueError('invalid export filename')
   path=observations/name
   if digest(path)!=m['sha256']:raise ValueError('external export checksum mismatch')
   at=iso(m['captured_at']);age=(now-at).total_seconds()
   if age< -300:raise ValueError('export dated in future')
   # historical comparison can detect known mismatch; only precise, fresh,
   # independently attested processed generation can be a validation result.
   binding=m.get('expected_sha256')==entry['expected_sha256'] and m.get('processed_generation_confirmed') is True
   observed=unique(google_export(path) if ch=='google' and m['format']=='google_cz_tsv' else normalized_json(path) if m['format']=='normalized_processed_json' else (_ for _ in ()).throw(ValueError('unsupported processed export format')))
   if m.get('record_count')!=len(observed) or not observed:raise ValueError('incomplete/empty external export')
   summary,details=compare(expected(e,ch),observed,ch)
   entry.update(summary,differences_sha256=hashlib.sha256(json.dumps(details,sort_keys=True,ensure_ascii=False).encode()).hexdigest(),captured_at=at.isoformat(),bound_to_expected_generation=binding,source=m.get('source',''),
                status='historical_or_unbound' if not binding else 'stale' if age>36*3600 else 'differences_detected' if summary['observed_difference_rows'] else 'incomplete_fields' if summary['unobserved_checks'] else 'compared_no_differences')
   # Keep detailed rows private and use deterministic order.
   atomic(out/(ch+'-differences.json'),details)
  except (ValueError,TypeError,KeyError,OSError,ET.ParseError,ArithmeticError) as exc:entry.update(status='invalid_export',error=str(exc)[:240])
  report['channels'][ch]=entry
 # A fresh rules observation is a separate control; an offer export alone
 # cannot prove the absence of other feed sources that will overwrite tomorrow.
 rm=observations/'google-rules.json'
 rules={'status':'unobserved'}
 if rm.is_file():
  try:
   value=json.loads(rm.read_text())
   if value.get('account_id')!='9068319' or value.get('primary_source_id')!='184359826':raise ValueError('rules for wrong account or feed')
   at=iso(value['observed_at']);age=(now-at).total_seconds()
   if age < -300:raise ValueError('rules observation in future')
   flags=value['observed']
   if any(type(flags.get(k)) is not bool for k in ('supplemental_precedence','missing_identifier_force_no')):raise ValueError('unknown rule state')
   rules={'status':'conflict_detected' if any(flags.values()) else 'stale_or_unconfirmed' if age>36*3600 or not value.get('verified_capture_time') else 'observed_no_listed_conflict','observed':flags,'source':value.get('source','')}
  except (ValueError,TypeError,KeyError,OSError) as exc:rules={'status':'invalid_rule_observation','error':str(exc)[:160]}
 report['google_source_rules']=rules
 signature={ch:{k:v for k,v in e.items() if k not in ('captured_at','expected_sha256','expected_file')} for ch,e in report['channels'].items()}
 signature['google_source_rules']=rules
 report['state_sha256']=hashlib.sha256(json.dumps(signature,sort_keys=True,default=str).encode()).hexdigest()
 last=out/'latest.json'
 try:previous=json.loads(last.read_text())
 except FileNotFoundError:previous={}
 report['changed_since_last_check']=previous.get('state_sha256')!=report['state_sha256']
 atomic(last,report)
 return report

if __name__=='__main__':
 a=argparse.ArgumentParser(description=__doc__);a.add_argument('--preview',type=Path,required=True);a.add_argument('--observations',type=Path,required=True);a.add_argument('--out',type=Path,required=True);args=a.parse_args()
 print(json.dumps(run(args.preview,args.observations,args.out),ensure_ascii=False,indent=2,default=str))
