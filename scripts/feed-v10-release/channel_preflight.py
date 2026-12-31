"""Channel-specific local preflight. Technical preview is NOT platform acceptance.
Evidence holds are distinct from format, policy scope and hard data failures.
No network writes; no activation, no inference of manufacturer identifiers."""
import json,re
from collections import Counter
from xml.etree import ElementTree as ET
import render_channels as p
from image_review import generic_named

CHANNELS=('google','heureka','ai','gpt_direct','gpt_full','meta','microsoft','dsa')
PAID={'google','heureka','meta','microsoft','dsa'}
PUBLIC={'google','heureka','meta','microsoft','gpt_direct'}
FILES={
 'google':('google-test.xml','.//item','id'),
 'heureka':('heureka-test.xml','.//SHOPITEM','ITEM_ID'),
 'ai':('ai-test.xml','.//item','id'),
 'gpt_direct':('chatgpt-test.csv',None,'item_id'),
 'gpt_full':('ai-katalog-test.csv',None,'item_id'),
 'meta':('meta-test.csv',None,'id'),
 'microsoft':('microsoft-test.csv',None,'id'),
 'dsa':('dsa-test.csv',None,'Page URL'),
}
def serialized_warnings(channel,node):
    """Report real serialized schema defects independently for each channel.
    A warning never changes candidate selection or the release gate."""
    if channel=='heureka':
        fields=('ITEM_ID','PRODUCTNAME','DESCRIPTION','URL','IMGURL','PRICE_VAT','CATEGORYTEXT','DELIVERY_DATE')
        values={k:p.f(node,k) for k in fields}
    elif channel in ('google','ai'):
        fields=('id','title','description','link','image_link','price','availability','condition','brand')
        values={k:p.f(node,p.G+k) for k in fields}
        if channel=='google':
            for key in ('title','description'):
                values[key]=values[key] or p.f(node,p.G+'structured_'+key+'/'+p.G+'content')
        else:
            values['brand']=values['brand'] or p.f(node,p.T+'brand')
    elif channel=='gpt_direct':
        fields=('item_id','title','description','url','brand','seller_name','image_url','availability','price','target_countries')
        values={k:node.get(k,'') for k in fields}
    elif channel=='gpt_full':
        # Private-purpose full AI catalogue has its own existing schema. Do not
        # confuse price_eur/store_country with the direct merchant contract.
        fields=('item_id','title','description','url','brand','seller_name','image_url','availability','price_eur','store_country')
        values={k:node.get(k,'') for k in fields}
    elif channel in ('meta','microsoft'):
        fields=('id','title','description','link','image_link','availability','condition','price','brand')
        values={k:node.get(k,'') for k in fields}
    else:
        fields=('Page URL','Custom label')
        values={k:node.get(k,'') for k in fields}
    warnings=['serialized_'+k.lower().replace(' ','_')+'_missing' for k,v in values.items() if not str(v or '').strip()]
    if channel=='gpt_direct' and values['target_countries']:
        try:
            countries=json.loads(values['target_countries'])
            if not isinstance(countries,list) or not countries or not all(isinstance(c,str) and re.fullmatch(r'[A-Z]{2}',c) for c in countries):raise ValueError()
        except (ValueError,TypeError):warnings.append('serialized_invalid_target_countries')
    if channel in ('meta','microsoft') and values['availability'] and values['availability'] not in ('in stock','out of stock','preorder','available for order','discontinued'):
        warnings.append('serialized_invalid_availability')
    if channel=='gpt_direct' and values['availability'] and values['availability'] not in ('in_stock','out_of_stock','pre_order','backorder'):
        warnings.append('serialized_invalid_availability')
    if channel=='ai' and p.f(node,p.G+'brand') and p.f(node,p.T+'brand') and p.f(node,p.G+'brand')!=p.f(node,p.T+'brand'):
        warnings.append('serialized_ai_brand_conflict')
    if channel in ('gpt_direct','gpt_full') and 'product_category' in node and not node['product_category']:
        warnings.append('serialized_discovery_category_missing')
    if channel in ('meta','microsoft') and 'google_product_category' in node and not node['google_product_category']:
        warnings.append('serialized_product_category_missing')
    if channel=='dsa' and values['Custom label']:
        labels=[v.strip() for v in values['Custom label'].split(';')]
        if len(labels)>20 or any(not v for v in labels) or len(set(labels))!=len(labels):
            warnings.append('serialized_invalid_dsa_labels')
        if not p.url_ok(values['Page URL']) or '?' in values['Page URL'] or '#' in values['Page URL']:
            warnings.append('serialized_dsa_url_not_canonical')
    if channel=='heureka' and values['CATEGORYTEXT'] and not values['CATEGORYTEXT'].startswith('Heureka.sk | '):
        warnings.append('serialized_heureka_category_root_missing')
    return warnings

def evaluate(r,ch,emitted,alias=False,conflict=False,merged=False):
    """Return one decision per product/channel; no cross-channel UPI dependency."""
    s=r['source_control'];q=r['google'] or {};h=r['heureka'] or {}
    hard=[];qa=[];warnings=[];scope=[]
    if r['blocked']:hard.append(r['blocked'])
    if not r['brand']:hard.append('catalogue_brand_missing')
    if ch=='gpt_direct' and not p.channel_brand(r):hard.append('required_real_product_brand_missing')
    if s.get('pack_quantity_mismatch_review'):hard.append('pack_quantity_mismatch_review')
    if s.get('v6_conflict'):hard.append(s['v6_conflict'])
    if s.get('refill_kit_category_review'):qa.append('refill_kit_category_review')
    if s.get('gtin_v5_conflict_hold'):qa.append('new_gtin_conflicts_with_existing_product')
    if conflict:hard.append('physical_identity_conflict')
    if alias:scope.append('same_supplier_item_google_alias')
    if ch in PAID and r['availability']!='in_stock':scope.append('stock_policy')
    # Existing channel scopes are preserved; never silently expand campaigns.
    if ch=='dsa' and not r['dsa']:scope.append('no_approved_dsa_label')
    if ch=='google' and not q:scope.append('no_google_mapping')
    if ch=='heureka' and not h:scope.append('no_heureka_mapping')
    if ch in ('meta','microsoft') and not p.channel_brand(r):qa.append('brand_evidence_missing')
    if not emitted and not (scope or hard):scope.append('not_in_candidate_export')
    if ch in PUBLIC:
        img=(q.get('image_override') or r['image']) if ch=='google' else r['image']
        ps=r['google_photo_status'] if ch=='google' else r['photo_status']
        if generic_named(img):qa.append('generic_image_filename_review')
        if not p.image_ok(img) or (s.get('visual_placeholder') and img==r['image']) or (ch=='google' and s.get('google_visual_placeholder')):hard.append('missing_or_placeholder_image')
        elif ps=='below_500':
            # 500 px is our local quality target, not a universal platform minimum.
            qa.append('image_below_local_500px_target')
        elif ps!='measured_500_plus':qa.append('image_resolution_or_download_unverified')
        if s.get('google_photo_content_warning' if ch=='google' else 'photo_content_warning'):qa.append('image_content_review')
        if not s.get('image_identity_confirmed') or (ch=='google' and q.get('image_override') and not s.get('google_image_identity_confirmed')):qa.append('image_identity_unverified')
        if not p.channel_brand(r):qa.append('brand_evidence_missing')
        if r['condition'] not in ('new','refurbished','used'):hard.append('unknown_condition')
    if ch in ('google','microsoft'):
        # Missing metadata are not evidence that the maker assigned nothing.
        if not p.identifier_status(r):
            warnings.append('identifier_evidence_missing')
            qa.append('identifier_assignment_unknown')
        if ch=='microsoft' and not p.identifier_status(r):warnings.append('microsoft_missing_upi_platform_validation_needed')
        if ch=='google' and q and not p.channel_category(r):hard.append('google_category_missing')
        if ch=='google' and any(m.casefold() not in p.description(r).casefold() for m in r['models']):qa.append('compatibility_description_incomplete')
        if r['material']=='component':qa.append('exact_component_category_review')
        if r['material']=='drum' and ch=='google' and p.channel_category(r)!='5259':qa.append('drum_category_review')
    if ch=='heureka':
        if h and not h.get('category'):hard.append('heureka_category_missing')
        if r['type']=='renovated' and r['material']!='toner':hard.append('heureka_renovation_not_permitted_category')
        if h.get('item_type')=='bazar':hard.append('heureka_bazar_not_catalogued')
        if p.heureka_category_review(r):warnings.append('heureka_exact_category_mapping_needs_platform_confirmation')
        if not r['gtin']:warnings.append('ean_not_available_pairing_may_be_harder')
        if not s.get('manufacturer'):warnings.append('actual_manufacturer_unknown_filter_missing')
        if h and r['availability']=='in_stock' and h['delivery_date']!='0':hard.append('heureka_stock_delivery_mismatch')
    if ch in ('meta','gpt_direct') and not (r['gtin'] or r['mpn']):
        warnings.append('identifiers_not_available')
    if ch in ('google','heureka','meta','microsoft','gpt_direct'):
        if r['availability']=='unknown':hard.append('unknown_availability')
        if s.get('supplier_identity_changed'):qa.append('supplier_identity_changed')
        if r['type']=='renovated' and not s.get('refurbished_condition_confirmed'):qa.append('renovation_vs_refill_unverified')
        if r['material'] in ('toner','ink','drum'):
            if not r['capacity']:qa.append('capacity_missing')
            if not r['models']:qa.append('compatibility_missing')
        if r['material'] in ('toner','ink') and not r['color']:qa.append('colour_missing')
    if ch in PUBLIC and (s.get('gtin_identity_conflict') or s.get('gtin_conflict_with_original') or s.get('alt_mpn_equals_oem')):
        # Sanitized unsafe fields are omitted, but unresolved physical ID conflict
        # is still not silently passed to external channels.
        qa.append('conflicting_identifier_source')
    if ch=='google' and merged:qa.append('same_supplier_article_review')
    if ch=='google' and q and 'Shopping_ads' in q.get('destinations',[]):warnings.append('shopping_ads_excluded')
    if ch in ('meta','microsoft','gpt_direct'):
        warnings.append('external_account_schema_import_not_tested')
    if ch in ('ai','gpt_full'):
        if r['photo_status']!='measured_500_plus':warnings.append('source_image_quality_unverified')
        if not p.image_ok(r['image']) or s.get('visual_placeholder'):warnings.append('source_placeholder_image_preserved_review_only')
    if r.get('restriction') and 'hp+' in r['restriction'].casefold():
        warnings.append('woo_hp_plus_restriction_preserved_review_only')
    if ch=='dsa':warnings.append('landing_page_and_campaign_import_not_tested')
    hard=sorted(set(hard));qa=sorted(set(qa));warnings=sorted(set(warnings));scope=sorted(set(scope))
    # Scope/known exclusion is not a data defect. An emitted product always
    # returns a real hard/QA decision; no missing-ID errors counted for stock exclusions.
    status='outside_scope' if scope and not emitted and not r['blocked'] and not conflict else 'blocked' if hard else 'evidence_review' if qa else 'technical_pass'
    if not emitted and status in ('evidence_review','technical_pass'):status='outside_scope'
    return status,hard,qa,warnings,scope

def set_channel_metadata(parent,ch):
    """Neutral metadata for the technical XML candidate later certified by the release gate."""
    if ch not in ('google','ai'):return
    for tag,value in [('title','ToneryMAXIM – produktový feed'),('description','Aktuálne produktové údaje e-shopu ToneryMAXIM.sk')]:
        n=parent.find(tag)
        if n is None:n=ET.SubElement(parent,tag)
        n.text=value

def build_preflight(rows,grows,groups,conflicts,out,stats):
    canonical={r['id']:r for r in grows}
    aliases={i for g in groups if g['winner'] for i in g['ids'].split(' | ') if i!=g['winner']}
    merged={i for g in groups if g['status']=='preserved_individual_review' for i in g['ids'].split(' | ')}
    records=[];summary={};ids={r['id']:r for r in rows}
    for ch,(name,tag,key) in FILES.items():
        path=out/name
        # Index real serialized feed rows, not projected counts; preserve IDs.
        if tag:
            tree=ET.parse(path);nodes=tree.findall(tag)
            indexed={p.f(x,key if ch=='heureka' else p.G+key):x for x in nodes}
            logical={(r['google']['id'] if ch=='google' else r['heureka']['id'] if ch=='heureka' else r['id']):r['id'] for r in (grows if ch=='google' else rows) if ch!='heureka' or r['heureka']}
        else:
            nodes,cols=p.csvread(path);indexed={x[key]:x for x in nodes}
            logical={r['url'] if ch=='dsa' else r['id']:r['id'] for r in rows}
        assert len(indexed)==len(nodes)==stats[ch]
        actual={logical[k]:k for k in indexed}
        assert len(actual)==len(indexed)
        counts=Counter();active_hard=Counter();active_qa=Counter();active_warnings=Counter();passids=set();technicalids=set()
        for row in rows:
            i=row['id'];r=canonical.get(i,row) if ch=='google' else row
            status,hard,qa,warnings,scope=evaluate(r,ch,i in actual,ch=='google' and i in aliases,ch=='google' and i in conflicts,ch=='google' and i in merged)
            counts[status]+=1
            if i in actual:
                warnings=sorted(set(warnings)|set(serialized_warnings(ch,indexed[actual[i]])))
                active_hard.update(hard);active_qa.update(qa);active_warnings.update(warnings)
                if status in ('technical_pass','evidence_review'):technicalids.add(actual[i])
                if status=='technical_pass':passids.add(actual[i])
            records.append(dict(channel=ch,id=i,sku=r['sku'],title=r['title'],exported='yes' if i in actual else 'no',status=status,hard=' | '.join(hard),evidence_review=' | '.join(qa),warnings=' | '.join(warnings),scope=' | '.join(scope),url=r['url']))
        assert sum(counts.values())==len(rows)
        # Separate local artifact after hard-failure filtering. QA issues still
        # disallow release; filename is explicit and pointer never publishes.
        target=out/(ch+'-technical-NOT-FOR-IMPORT'+path.suffix)
        if tag:
            parent=tree.getroot() if ch=='heureka' else tree.getroot().find('channel')
            for k,x in indexed.items():
                if k not in technicalids:parent.remove(x)
            set_channel_metadata(parent,ch)
            tree.write(target,encoding='utf-8',xml_declaration=True)
            assert len(ET.parse(target).findall(tag))==len(technicalids)
        else:
            p.csvwrite(target,[x for k,x in indexed.items() if k in technicalids],cols)
            assert len(p.csvread(target)[0])==len(technicalids)
        # Strict local preview: independently filter original nodes, not the technical subset.
        strict=out/(ch+'-ready-NOT-FOR-IMPORT'+path.suffix)
        if tag:
            for k,x in indexed.items():
                if k in technicalids and k not in passids:parent.remove(x)
            tree.write(strict,encoding='utf-8',xml_declaration=True)
            assert len(ET.parse(strict).findall(tag))==len(passids)
        else:
            p.csvwrite(strict,[x for k,x in indexed.items() if k in passids],cols)
            assert len(p.csvread(strict)[0])==len(passids)
        summary[ch]={'exported_candidates':len(actual),'technical_preview_count':len(technicalids),'no_local_evidence_hold':len(passids),'emitted_hard_held':len(actual)-len(technicalids),'emitted_quality_review':len(technicalids)-len(passids),'all_catalogue_status':dict(counts),'candidate_hard_reasons':dict(active_hard),'candidate_evidence_reasons':dict(active_qa),'candidate_warning_reasons':dict(active_warnings),'release_allowed':False}
    p.csvwrite(out/'channel-decisions.csv',records,['channel','id','sku','title','exported','status','hard','evidence_review','warnings','scope','url'])
    (out/'channel-preflight-summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf8')
    return summary
