#!/usr/bin/env python3
"""Offline, single-source feed compiler. Never publishes, never writes to Woo.
Input contract: catalog.jsonl + snapshot.json from one complete source generation.
Output: atomic local preview with diagnostics. Python stdlib only."""
import argparse, csv, hashlib, json, os, re, shutil, tempfile
from collections import Counter, defaultdict
from copy import deepcopy
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from xml.etree import ElementTree as ET
import render_channels as p
from review_worklist import build_worklist,FIELDS
from channel_preflight import build_preflight,evaluate
from image_review import build_image_review
from supplier_group_audit import write as write_supplier_audit

VERSION='10.0.0'
FINGERPRINT_VERSION=2
CHANNELS=('google','heureka','ai','gpt_direct','gpt_full','meta','microsoft','dsa')
NORM=p.norm
def write_json(path,o):path.write_text(json.dumps(o,ensure_ascii=False,indent=2),encoding='utf8')
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def load_snapshot(src,allow_fixture=False):
    m=json.loads((src/'snapshot.json').read_text())
    path=src/'catalog.jsonl'
    if m['snapshot_contract_version']!=1 or sha(path)!=m['source_catalog_sha256']:raise ValueError('Snapshot schema/hash mismatch')
    with path.open(encoding='utf8') as stream:rows=[json.loads(l) for l in stream]
    if len(rows)!=m['catalogue_count'] or not rows:raise ValueError('Incomplete catalogue')
    if m['fixture'] and not allow_fixture:raise ValueError('Fixture is not live input')
    if not m['fixture']:
        age=(datetime.now(timezone.utc)-parsedate_to_datetime(m['source_generation'])).total_seconds()
        if not -300<=age<=30*3600:raise ValueError('Source stale/future; no replacement')
        if m['woo_public_count']!=m['catalogue_count']+len(m['excluded_woo_ids']):raise ValueError('Unaccounted public Woo items')
    p.validate_master(rows)
    skus=set()
    for r in rows:
        sc=r['source_control']
        if not r['sku'] or r['sku'] in skus:raise ValueError('Missing or duplicate SKU: '+r['sku'])
        skus.add(r['sku'])
        if r['source_generation']!=m['source_generation'] or sc['woo_id']!=r['id'] or sc['woo_sku']!=r['sku'] or sc['published'] is not True:raise ValueError('Mixed generation/identity')
        if any(not str(r[k]).endswith(' EUR') for k in ('price','regular_price')) or (r['sale_price'] and not r['sale_price'].endswith(' EUR')):raise ValueError('Currency mismatch')
    return rows,m

def refresh(r,new=False,sample=None):
    """Project authoritative values only. Old channel configuration supplies
    stable IDs, category and approved advertising controls, not product facts."""
    r=deepcopy(r);s=r['source_control']
    if s.get('manual_channel_exclusion'):r['blocked']='manual_channel_exclusion'
    if r['type'] in p.ALT and p.CHIP.search(' '.join([r['title'],r['chip'],r['chip_limitation']])):r['blocked']='forbidden_chip'
    # User's approved rule: no unmarked compatible HP toner without an installed chip.
    if r['type'] in p.ALT and r['material']=='toner' and r['printer_brand'].casefold()=='hp' and not r['chip'] and not r['blocked']:r['chip']='S čipom'
    if r['type'] not in p.ALT|{'original'} or not r['material']:r['blocked']=r['blocked'] or 'unresolved_product_classification'
    # Evidence is tied to the exact image URL; changed images re-enter QA.
    if s.get('photo_evidence_url')!=r['image']:r['photo_status']='resolution_unverified';s['image_identity_confirmed']=False
    if s.get('google_photo_evidence_url')!=((r['google'] or {}).get('image_override') or r['image']):r['google_photo_status']='resolution_unverified';s['image_identity_confirmed']=False
    # Do NOT pass OEM codes as manufacturer codes for an alternative.
    if not s.get('identifier_verified'):
        r['gtin']=r['mpn']=''
    if s.get('identifier_absence_confirmed') and (r['gtin'] or r['mpn']):raise ValueError('Contradictory identifier evidence: '+r['id'])
    if new and sample and not r['blocked']:
        p.initialize_new_product(r,sample,s.get('identifier_absence_confirmed',False))
    q=r['google']
    if q:
        q.update(brand=p.channel_brand(r),gtin=r['gtin'],mpn=r['mpn'],color=r['color'],condition=r['condition'],
                 identifier_exists=p.identifier_status(r))
        # Generated descriptions are rebuilt from current source, not stale channel copies.
        if q['structured_title']:
            q['approved_description']=p.description(r)
        else:
            q['approved_description']=''
        title=q['structured_title'] or q['title'] or r['title']
        prefix={'compatible':'Kompatibilný','renovated':'Renovovaný'}.get(r['type'])
        if prefix and not NORM(title).startswith(NORM(prefix)[:-1]):title=prefix+' '+title
        q['structured_title' if q['structured_title'] else 'title']=title[:150]
        q['labels'][0:2]=[r['type'],r['material']]
        q['labels'][4]='free-shipping' if p.cents(r['price'])>=29 else 'paid-shipping'
        if new and 'Shopping_ads' not in q['destinations']:q['destinations'].append('Shopping_ads')
        # Drop stale OEM product_detail values; rebuild from this row.
        q['details']=[]
        if r['oem_references']:
            node=ET.Element(p.G+'product_detail')
            for k,v in [('section_name','Kompatibilita'),('attribute_name','OEM referencia'),('attribute_value',r['oem_references'][:1000])]:p.add(node,p.G+k,v)
            q['details']=[p.elem(node)]
    q=r['heureka']
    if q:
        q['name']=r['title'][:200];q['manufacturer']=s.get('manufacturer','') # actual maker, not guessed brand
        # New goods are default (omit ITEM_TYPE). Do not mark the permitted renovated toner category bazar.
        if q['item_type']=='new':q['item_type']=''
        q['category']=p.heureka_category(r)
        q['delivery_date']='0' if r['availability']=='in_stock' else ''
        # Heureka requires explicit type in name; keep existing card IDs/URLs.
        if r['type'] in p.ALT and p.channel_brand(r) and NORM(p.channel_brand(r)) not in NORM(q['name']):
            q['name']=(p.channel_brand(r)+' '+q['name'])[:200]
        q['name']=p.heureka_name(q['name'],r['type'])
        q['ean']=p.heureka_ean(r['gtin'])
        q['parameters']=[{'name':k,'value':v} for k,v in [('Typ',{'toner':'Toner','ink':'Atramentová náplň','drum':'Optický valec','component':'Príslušenstvo'}.get(r['material'],'')),('Farba',r['color']),('Výťažnosť',r['capacity']),('Prevedenie',r['type_label']),('Značka',p.channel_brand(r))] if v]
    return r

def physical_key(r):
    s=r['source_control']
    if r['type'] not in p.ALT or s['is_bundle'] or not s['supplier'] or not s['supplier_item_id']:return ''
    return s['supplier'].upper()+':'+s['supplier_item_id']

def preserve_google(rows):
    """Preserve distinct cards and their exact landing-page facts.
    Shared supplier code is evidence for an audit, not permission to merge.
    Never change IDs, URLs, product compatibility, or advertising policy here."""
    offers=sorted((r for r in rows if p.candidate(r,'google')),key=lambda r:r['id'])
    assert len({r['google']['id'] for r in offers})==len(offers),'Duplicate Google offer ID'
    assert len({r['url'] for r in offers})==len(offers),'Duplicate Google landing URL'
    groups=defaultdict(list);audit=[]
    for r in offers:
        k=physical_key(r)
        if k:groups[k].append(r)
    for k,items in sorted(groups.items()):
        if len(items)<2:continue
        fields=('type','material','brand','color','capacity','chip','chip_limitation','restriction','condition','pack_contents','price','gtin','mpn')
        reasons=[key for key in fields if len({NORM(r[key]) for r in items})>1]
        if len({tuple(sorted(r['google']['destinations'])) for r in items})>1:reasons.append('destination_policy')
        # Shared supplier code, distinct landing pages, and possibly different
        # model-specific compatibility. Review duplicates and variant differences.
        audit.append(dict(group=k,status='preserved_individual_review',winner='',ids=' | '.join(r['id'] for r in items),reason='shared_supplier_item_review'+(' | '+' | '.join(reasons) if reasons else ''),models='',oem=''))
    return offers,audit

def google_issues(r,merged):
    s=r['source_control'];q=r['google'];issues=[]
    if not p.channel_brand(r):issues.append('brand_label_evidence_missing')
    if s.get('supplier_identity_changed'):issues.append('supplier_identity_changed_requires_review')
    if not q['identifier_exists']:issues.append('identifier_status_unknown')
    if s.get('alt_mpn_equals_oem'):issues.append('alternative_mpn_matches_original_oem')
    if s.get('gtin_identity_conflict') or s.get('gtin_conflict_with_original'):issues.append('gtin_identity_conflict')
    if s.get('google_photo_content_warning'):issues.append('image_content_padding_or_placeholder_review')
    if r['google_photo_status']!='measured_500_plus':issues.append('image_'+r['google_photo_status'])
    if not s.get('image_identity_confirmed') or (q['image_override'] and not s.get('google_image_identity_confirmed')):issues.append('image_product_identity_unverified')
    if r['type']=='renovated' and not s.get('refurbished_condition_confirmed'):issues.append('renovation_vs_refill_unverified')
    if r['material'] in ('toner','ink','drum') and not r['capacity']:issues.append('capacity_missing')
    if r['material'] in ('toner','ink') and not r['color']:issues.append('color_missing')
    if not r['models'] and r['material'] in ('toner','ink','drum'):issues.append('compatibility_missing')
    if r['id'] in merged:issues.append('same_supplier_article_review')
    desc=p.description(r)
    if any(m.casefold() not in desc.casefold() for m in r['models']):issues.append('compatibility_description_incomplete')
    return issues

def google_xml(rows,meta,path):
    root=ET.Element('rss',{'version':'2.0'});par=ET.SubElement(root,'channel')
    for k,v in [('title','ToneryMAXIM – offline test'),('link',p.ORIGIN),('description','Nepublikovať – test'),('lastBuildDate',meta['generation'])]:p.add(par,k,v)
    for r in rows:par.append(p.create_item(r,'google'))
    p.write_xml(path,root)

def verify(rows,grows,out,stats):
    ids={r['id']:r for r in rows};urls={r['url']:r for r in rows};gids={r['google']['id']:r for r in grows}
    checks=[]
    for ch,path,tag in [('google','google-test.xml','.//item'),('heureka','heureka-test.xml','.//SHOPITEM'),('ai','ai-test.xml','.//item')]:
        xx=ET.parse(out/path).findall(tag);seen=set()
        assert len(xx)==stats[ch]
        for x in xx:
            g=ch=='google';h=ch=='heureka';i=p.f(x,'ITEM_ID' if h else p.G+'id');r=gids[i] if g else urls[p.f(x,'URL' if h else p.G+'link')]
            assert i not in seen;seen.add(i);assert not r['blocked']
            assert p.cents(p.f(x,'PRICE_VAT' if h else p.G+'price'))==p.cents(r['price'])
            if g:
                assert p.f(x,p.G+'brand')==p.channel_brand(r) and p.f(x,p.G+'identifier_exists')==r['google']['identifier_exists']
                assert p.f(x,p.G+'gtin')==r['gtin'] and p.f(x,p.G+'mpn')==r['mpn']
                assert p.f(x,p.G+'availability')==r['availability']
                assert p.f(x,p.G+'google_product_category')==p.channel_category(r)
                assert p.f(x,p.G+'link')==ids[r['id']]['url'] and r['models']==ids[r['id']]['models'] and r['oem_references']==ids[r['id']]['oem_references']
                assert (x.find(p.G+'identifier_exists') is None)==(not p.identifier_status(r))
                assert p.f(x,p.G+'identifier_exists')==p.identifier_status(r)
            elif h:assert p.f(x,'MANUFACTURER')==r['source_control'].get('manufacturer','')
            else:
                assert p.f(x,p.T+'brand')==p.f(x,p.G+'brand')==r['brand'] and p.f(x,p.G+'availability')==r['availability'] and [z.text for z in x.findall(p.T+'compatible_printer')]==r['models']
                assert p.f(x,p.G+'google_product_category')==p.channel_category(r)
                assert p.f(x,p.G+'product_type')==p.discovery_category(r)
                assert p.f(x,p.G+'color')==p.channel_color(r)
                assert [z.text for z in x.findall(p.G+'additional_image_link')]==p.channel_additional_images(r)
        checks.append(ch+': parsed, unique IDs, correct price and source facts')
    for ch,path in [('gpt_direct','chatgpt-test.csv'),('gpt_full','ai-katalog-test.csv'),('meta','meta-test.csv'),('microsoft','microsoft-test.csv')]:
        xx,_=p.csvread(out/path);seen=set();assert len(xx)==stats[ch]
        for x in xx:
            i=x.get('item_id') or x['id'];r=ids[i];assert i not in seen and not r['blocked'];seen.add(i)
            assert p.cents(x.get('price_eur') or x.get('sale_price') or x['price'])==p.cents(r['price'])
            assert x['brand']==(r['brand'] if ch=='gpt_full' else p.channel_brand(r)) and x['gtin']==r['gtin'] and x['mpn']==r['mpn']
            if ch in ('gpt_direct','gpt_full'):
                assert x['product_category']==p.discovery_category(r)
                assert x['additional_image_urls']==','.join(im.replace(',','%2C') for im in p.channel_additional_images(r))
                if ch=='gpt_direct':assert x['color']==p.channel_color(r)
                else:assert x['oem_references']==r['oem_references']
            else:
                assert x['google_product_category']==p.channel_category(r)
                assert x['color']==p.channel_color(r)
            if ch=="microsoft":assert x["identifier_exists"]=={"yes":"TRUE","no":"FALSE","":""}[p.identifier_status(r)]
        checks.append(ch+': parsed, unique IDs, correct price/brand/identifiers')
    xx,_=p.csvread(out/'dsa-test.csv');assert len(xx)==stats['dsa'] and len({x['Page URL'] for x in xx})==len(xx)
    assert all(not urls[x['Page URL']]['blocked'] and x['Custom label'] for x in xx);checks.append('dsa: unique eligible URLs')
    assert len(gids)==len(grows)==sum(p.candidate(r,'google') for r in rows)
    checks.append('Google: every eligible catalogue card keeps exact offer ID, landing, models and OEM; shared articles reviewed; no ID invented')
    return checks

def compile_preview(source,output,previous=None,allow_fixture=False):
    rows,meta=load_snapshot(source,allow_fixture)
    prev=json.loads((previous/'registry.json').read_text()) if previous else {}
    ids={r['id'] for r in rows};old=set(prev.get('ids',[]))
    # A complete, current Woo snapshot is authoritative even after a large catalogue change.
    catalogue_warnings=['catalogue_ids_removed_over_5_percent'] if old and len(old-ids)>0.05*len(old) else []
    added=ids-old if old else set()
    sample=next((r for r in rows if r['google'] and r['heureka']),meta.get('policy_sample'))
    rows=[refresh(r,r['id'] in added,sample) for r in rows]
    grows,groups=preserve_google(rows)
    conflicts=set();selected={};merged={i for g in groups for i in g['ids'].split(' | ')}
    google_before=sum(p.candidate(r,'google') for r in rows)
    stage=Path(tempfile.mkdtemp(prefix='.feed-stage-',dir=output.parent))
    try:
        # Distinct source cards, no alias collapse.
        stats=p.render(rows,meta,stage);google_xml(grows,meta,stage/'google-test.xml');stats['google']=len(grows)
        issues=[];ready=[];counts=Counter()
        def issue(r,code,ch):
            issues.append({'id':r['id'],'sku':r['sku'],'title':r['title'],'channel':ch,'reason':code,'url':r['url']});counts[code]+=1
        for r in rows:
            if r['blocked']:issue(r,r['blocked'],'all')
            if r['source_control'].get('supplier_identity_changed'):issue(r,'supplier_identity_changed_requires_review','all')
            if not r['blocked'] and not r['verified_brand']:issue(r,'catalogue_brand_not_independently_verified','all')
            if not r['blocked'] and r['gtin_raw'] and not r['gtin']:issue(r,'invalid_or_unverified_gtin','all')
            if r['source_control'].get('alt_mpn_equals_oem'):issue(r,'alternative_mpn_matches_original_oem','all')
            if r['source_control'].get('gtin_identity_conflict') or r['source_control'].get('gtin_conflict_with_original'):issue(r,'gtin_identity_conflict','all')
            if not r['blocked'] and r['photo_status'] in ('missing_or_placeholder','below_500'):issue(r,'source_image_'+r['photo_status'],'all')
            if not r['source_control'].get('manufacturer') and p.candidate(r,'heureka'):issue(r,'actual_manufacturer_unknown','heureka')
            if r['id'] in conflicts:issue(r,'physical_group_conflict','google')
        for r in grows:
            flags=google_issues(r,merged)
            for x in flags:issue(r,x,'google')
            status,hard,qa,_,_=evaluate(r,'google',True,False,False,r['id'] in merged)
            if status=='technical_pass':ready.append(r)
            for reason in set(hard+qa)-set(flags):issue(r,reason,'google')
        google_xml(ready,meta,stage/'google-ready-preview.xml')
        checks=verify(rows,grows,stage,stats)
        preflight=build_preflight(rows,grows,groups,conflicts,stage,stats)
        assert len(ready)==preflight['google']['no_local_evidence_hold']
        # Actual Microsoft native tab-delimited text format (CSV is a review copy).
        for name in ('microsoft-test','microsoft-technical-NOT-FOR-IMPORT','microsoft-ready-NOT-FOR-IMPORT'):
            mrows,cols=p.csvread(stage/(name+'.csv'))
            if any(any(c in str(v) for c in ('\t','\r','\n')) for r in mrows for v in r.values()):raise ValueError('Microsoft field contains control whitespace')
            with (stage/(name+'.txt')).open('w',encoding='utf-8',newline='') as stream:
                writer=csv.DictWriter(stream,fieldnames=cols,delimiter='\t',quoting=csv.QUOTE_NONE,quotechar=None,lineterminator='\n')
                writer.writeheader();writer.writerows(mrows)
            with (stage/(name+'.txt')).open(encoding='utf-8',newline='') as stream:assert list(csv.DictReader(stream,delimiter='\t',quoting=csv.QUOTE_NONE))==mrows
        checks.append('Microsoft: native tab-delimited TXT, exact rows and TRUE/FALSE/blank identifier field')
        image_review=build_image_review(rows,grows,stage)
        supplier_group_review=write_supplier_audit(groups,grows,stage)
        p.csvwrite(stage/'review-queue.csv',issues,['id','sku','title','channel','reason','url'])
        works=build_worklist(rows,issues)
        p.csvwrite(stage/'review-worklist.csv',works,FIELDS)
        p.csvwrite(stage/'google-identity-groups.csv',groups,['group','status','winner','ids','reason','models','oem'])
        # Daily timing/delivery dates do not constitute a product-data correction.
        # Compare actual business facts and channel routing, not generation/date fields.
        def product_fingerprint(r):
            stable={k:v for k,v in r.items() if k not in ('source_generation','dispatch','delivery_from','delivery_to','delivery_estimate')}
            return hashlib.sha256(json.dumps(stable,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
        current={r['id']:product_fingerprint(r) for r in rows}
        issue_keys=sorted({f"{x['id']}|{x['channel']}|{x['reason']}" for x in issues})
        previous_issues=set(prev.get('issues',[]));current_issues=set(issue_keys)
        comparable=prev.get('fingerprint_version')==FINGERPRINT_VERSION
        modified=[i for i in current if comparable and i in prev.get('fingerprints',{}) and current[i]!=prev['fingerprints'][i]]
        issue_delta={'new':len(current_issues-previous_issues),'resolved':len(previous_issues-current_issues),'unchanged':len(current_issues&previous_issues),'first_baseline':not comparable}
        write_json(stage/'issue-delta.json',{'counts':issue_delta,'new':sorted(current_issues-previous_issues),'resolved':sorted(previous_issues-current_issues)})
        report={'engine_version':VERSION,'catalogue_warnings':catalogue_warnings,'fixture':meta['fixture'],'source_generation':meta['source_generation'],'catalogue_count':len(rows),'woo_public_count':meta['woo_public_count'],'public_woo_not_in_snapshot':meta['woo_public_count']-len(rows),'output_counts':stats,'google_before_dedup':google_before,'google_merged_groups':0,'google_shared_supplier_groups_review':len(groups),'google_shared_supplier_offers_review':len(merged),'google_conflict_groups':sum(g['status']=='conflict_hold' for g in groups),'google_conflict_offers':len(conflicts),'google_strict_ready_preview':len(ready),'google_merged_aliases':google_before-len(grows)-len(conflicts),'issue_counts':dict(counts),'worklist_groups':len(works),'new_products':len(added),'removed_products':len(old-ids),'changed_products':len(modified),'change_baseline_reset':not comparable,'issue_delta':issue_delta,'release_allowed':False,'channel_preflight':preflight,'image_review':image_review,'supplier_group_review':supplier_group_review,'source_simulation':meta.get('v9_simulation',False),'checks':checks,'feed_sha256':{f.name:sha(f) for f in stage.iterdir() if f.name.endswith(('.xml','.csv','.txt')) and f.name not in ('review-queue.csv','review-worklist.csv','google-identity-groups.csv')}}
        write_json(stage/'report.json',report);write_json(stage/'registry.json',{'ids':sorted(ids),'google_winners':selected,'fingerprints':current,'fingerprint_version':FINGERPRINT_VERSION,'issues':issue_keys})
        from automatic_data_check import check_local
        checked=check_local(rows,stage,report)
        write_json(stage/'automatic-data-check.json',checked)
        if checked['errors']:raise ValueError('Automatic data check failed: '+str(checked['errors'][:3]))
        if output.exists():raise FileExistsError(output)
        os.replace(stage,output)
        return report
    finally:
        if stage.exists():shutil.rmtree(stage)

if __name__=='__main__':
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('--source',type=Path,required=True);a.add_argument('--out',type=Path,required=True);a.add_argument('--previous',type=Path);a.add_argument('--allow-fixture',action='store_true');v=a.parse_args()
    v.out.parent.mkdir(parents=True,exist_ok=True)
    print(json.dumps(compile_preview(v.source,v.out,v.previous,v.allow_fixture),ensure_ascii=False,indent=2))
