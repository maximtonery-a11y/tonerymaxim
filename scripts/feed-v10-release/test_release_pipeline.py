import json,tempfile,unittest,os,hashlib
from pathlib import Path
from datetime import datetime,timezone,timedelta
from email.utils import format_datetime
from v10_release.abix import refresh,current,parse,validate_url,digest
from v10_release.publish import review,publish,approval_digest,FILES
NOW=datetime(2026,12,28,10,tzinfo=timezone.utc)
URL='https://www.abix.sk/existing.xml'
def xml(count=6000,change='A'):
 return ('<SHOP>'+''.join(f'<SHOPITEM><ITEM_ID>{i}</ITEM_ID><PRODUCTNAME>{change if i==0 else "Toner"}</PRODUCTNAME><CATEGORYTEXT>Toner</CATEGORYTEXT></SHOPITEM>' for i in range(count))+'</SHOP>').encode()
def response(b,at=NOW,modified=None):
 h={'date':format_datetime(at)}
 if modified:h['last-modified']=format_datetime(modified)
 return lambda u:(b,h)
class AbixTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name)/'abix';self.base=Path(self.tmp.name)/'old.xml';self.base.write_bytes(xml())
 def tearDown(self):self.tmp.cleanup()
 def run_fetch(self,b,now=NOW,modified=None,baseline=None):return refresh(self.root,URL,baseline,clock=lambda:now,fetcher=response(b,now,modified))
 def test_current_diff_and_integrity(self):
  m=self.run_fetch(xml(change='B'),baseline=self.base);self.assertEqual(m['count'],6000);self.assertEqual(current(self.root,lambda:NOW)[1]['sha256'],m['sha256']);self.assertEqual(self.root.stat().st_mode&0o777,0o700)
 def test_same_body_without_evidence_then_retains(self):
  with self.assertRaises(ValueError):self.run_fetch(xml(),baseline=self.base)
  self.assertFalse((self.root/'current-abix.json').exists())
  self.run_fetch(xml(change='B'),baseline=self.base);old=(self.root/'current-abix.json').read_bytes()
  with self.assertRaises(ValueError):self.run_fetch(xml(change='B'),NOW+timedelta(hours=37))
  self.assertEqual((self.root/'current-abix.json').read_bytes(),old)
 def test_invalid_xml_duplicate_truncation_and_mass_loss(self):
  self.run_fetch(xml(change='B'),baseline=self.base);old=(self.root/'current-abix.json').read_bytes()
  for b in (b'<SHOP>',b'<!DOCTYPE SHOP><SHOP/>',xml(100),xml(6400),xml().replace(b'<ITEM_ID>1</ITEM_ID>',b'<ITEM_ID>0</ITEM_ID>',1)):
   with self.assertRaises(Exception):self.run_fetch(b)
   self.assertEqual((self.root/'current-abix.json').read_bytes(),old)
 def test_stale_headers_and_bad_origin(self):
  for u in ('http://www.abix.sk/','https://abix.sk.example.org/','https://user@abix.sk/'):
   with self.assertRaises(ValueError):validate_url(u)
  with self.assertRaises(ValueError):self.run_fetch(xml(change='B'),modified=NOW-timedelta(days=2),baseline=self.base)
  with self.assertRaises(ValueError):refresh(self.root,URL,self.base,clock=lambda:NOW,fetcher=response(xml(change='B'),NOW-timedelta(hours=2)))
 def test_corrupt_previous(self):
  m=self.run_fetch(xml(change='B'),baseline=self.base);(self.root/(m['sha256']+'.xml')).write_bytes(b'bad')
  with self.assertRaises(ValueError):current(self.root,lambda:NOW)
  with self.assertRaises(ValueError):self.run_fetch(xml(change='C'))

class PublishTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();r=Path(self.tmp.name);self.s=r/'supplier';self.p=r/'preview';self.n=r/'normalized';self.b=r/'baseline';self.state=r/'state';self.folder=self.p/'preview-20261228T100000000000-0123456789'
  for x in (self.folder,self.n,self.b):x.mkdir(parents=True)
  old=r/'old.xml';old.write_bytes(xml());self.supplier=refresh(self.s,URL,old,clock=lambda:NOW,fetcher=response(xml(change='B')))
  self.build()
 def tearDown(self):self.tmp.cleanup()
 def write(self,p,d):p.write_text(json.dumps(d));return digest(p.read_bytes())
 def build(self,id='1',fixture=False,errors=None):
  from xml.etree import ElementTree as E
  source=format_datetime(NOW,usegmt=True);(self.n/'catalog.jsonl').write_text('{}\n')
  m={'fixture':fixture,'source_generation':source,'supplier_evidence_sha256':self.supplier['sha256'],'source_catalog_sha256':digest((self.n/'catalog.jsonl').read_bytes()),'source_manifest_sha256':digest(b'woo'),'source_captured_at':NOW.isoformat()};md=self.write(self.n/'snapshot.json',m)
  hashes={};checks={};preflight={}
  for public,(ch,file) in FILES.items():
   def output(dest,ident):
    url='https://www.tonerymaxim.sk/produkt/test/'
    if ch=='gpt_direct':dest.write_text(f'item_id,url,price,sale_price,availability\n{ident},{url},10 EUR,,in_stock\n')
    elif ch=='heureka':dest.write_text(f'<SHOP><SHOPITEM><ITEM_ID>{ident}</ITEM_ID><URL>{url}</URL><PRICE_VAT>10</PRICE_VAT><DELIVERY_DATE>0</DELIVERY_DATE></SHOPITEM></SHOP>')
    else:dest.write_text(f'<rss xmlns:g="http://base.google.com/ns/1.0"><channel><item><g:id>{ident}</g:id><g:link>{url}</g:link><g:price>10 EUR</g:price><g:availability>in_stock</g:availability></item></channel></rss>')
   output(self.folder/file,id);output(self.b/public,'1');hashes[file]=digest((self.folder/file).read_bytes());checks[ch]={file:{'count':1,'expected':1}};preflight[ch]={'emitted_quality_review':0}
  report={'fixture':fixture,'source_simulation':False,'source_generation':source,'catalogue_count':1,'feed_sha256':hashes,'channel_preflight':preflight};p={'directory':self.folder.name,'generation':source,'source_manifest_sha256':md,'report_sha256':self.write(self.folder/'report.json',report),'registry_sha256':self.write(self.folder/'registry.json',{}),'automatic_check_sha256':self.write(self.folder/'automatic-data-check.json',{'errors':errors or [],'checked_master_rows':1,'checks':checks})};self.write(self.p/'current-preview.json',p)
 def review(self):return review(self.p,self.s,self.n,self.b,lambda:NOW)
 def publish(self,approval=None):return publish(self.p,self.s,self.n,self.b,self.state,approval,lambda:NOW)
 def test_exact_approval_and_unchanged(self):
  r=self.review();self.assertEqual(len(r['channels']),4)
  with self.assertRaises(ValueError):self.publish('wrong')
  self.assertFalse((self.state/'current-release.json').exists());res=self.publish(approval_digest(r));self.assertEqual(res['status'],'published');self.assertEqual(self.publish()['status'],'unchanged')
 def test_changed_export_same_input_publishes(self):
  self.publish(approval_digest(self.review())); file=FILES['merchant-feed.xml'][1]; f=self.folder/file; f.write_bytes(f.read_bytes().replace(b'<channel>',b'<channel><title>Production</title>')); report=self.folder/'report.json'; q=json.loads(report.read_text()); q['feed_sha256'][file]=digest(f.read_bytes()); ptr=self.p/'current-preview.json'; x=json.loads(ptr.read_text()); x['report_sha256']=self.write(report,q); self.write(ptr,x); result=self.publish();self.assertEqual(result['status'],'published');self.assertEqual(result['release']['files']['merchant-feed.xml'],digest(f.read_bytes()))
 def test_valid_url_change_is_reported_but_published(self):
  self.publish(approval_digest(self.review()))
  file=FILES['merchant-feed.xml'][1];f=self.folder/file
  f.write_bytes(f.read_bytes().replace(b'/produkt/test/',b'/produkt/current/'))
  report=self.folder/'report.json';q=json.loads(report.read_text());q['feed_sha256'][file]=digest(f.read_bytes())
  ptr=self.p/'current-preview.json';x=json.loads(ptr.read_text());x['report_sha256']=self.write(report,q);self.write(ptr,x)
  r=self.review()
  from v10_release.publish import channel_warnings
  self.assertIn('landing_url_changed',channel_warnings(r['channels']['merchant-feed.xml']))
  out=self.publish();self.assertEqual(out['status'],'published')
  self.assertIn(b'/produkt/current/',(self.state/out['release']['directory']/'merchant-feed.xml').read_bytes())

 def test_fixture_hard_fail_and_mutation(self):
  self.build(fixture=True)
  with self.assertRaises(ValueError):self.review()
  self.build(errors=['error'])
  with self.assertRaises(ValueError):self.review()
  self.build();old=self.review();f=self.folder/FILES['merchant-feed.xml'][1];f.write_text('broken')
  with self.assertRaises(ValueError):self.publish(approval_digest(old))
  self.assertFalse((self.state/'current-release.json').exists())
 def test_diff_needs_new_approval(self):
  old=self.review();self.build(id='2');r=self.review();self.assertEqual(r['channels']['merchant-feed.xml']['removed'],['1'])
  with self.assertRaises(ValueError):self.publish(approval_digest(old))
  self.assertFalse((self.state/'current-release.json').exists())

class RetentionTests(unittest.TestCase):
 def test_prune_keeps_current_three_recent_input_and_symlink(self):
  from v10_release.retention import prune
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);names=[digest(str(i).encode())+'.xml' for i in range(6)]
   for i,n in enumerate(names):
    p=root/n;p.write_text('derived');os.utime(p,(100+i,100+i))
   (root/'source.xml').write_text('input');(root/(digest(b'link')+'.xml')).symlink_to(root/'source.xml')
   self.assertEqual(prune(root,r'[0-9a-f]{64}\.xml',{names[0]},now=9999999),2)
   self.assertTrue((root/names[0]).exists());self.assertTrue(all((root/n).exists() for n in names[3:]));self.assertTrue((root/'source.xml').exists())

class ApprovedCommercialBrandTests(unittest.TestCase):
 def test_approved_commercial_brand_is_not_identifier_evidence(self):
  from render_channels import channel_brand,identifier_status
  for typ,brand in [('compatible','toneryMAXIM'),('renovated','Abix')]:
   r={'type':typ,'brand':brand,'verified_brand':'','brand_evidence':'approved_catalogue_rule_not_explicit_woo_brand','gtin':'','mpn':'','source_control':{}}
   self.assertEqual(channel_brand(r),brand);self.assertEqual(identifier_status(r),'')
   self.assertEqual(channel_brand(dict(r,brand_evidence='conflict_explicit_woo_brand')),'')
   self.assertEqual(channel_brand(dict(r,brand_evidence='storefront_label_only')),'')
   self.assertEqual(channel_brand(dict(r,type='original')),'')
 def test_other_brands_require_actual_source_evidence(self):
  from render_channels import channel_brand
  for brand in ('Hatona','ORINK','HP'):
   self.assertEqual(channel_brand({'brand':brand,'verified_brand':brand}),brand)
   self.assertEqual(channel_brand({'brand':brand,'verified_brand':'','type':'compatible','brand_evidence':'approved_catalogue_rule_not_explicit_woo_brand'}),'')

class ProductionMetadataTests(unittest.TestCase):
 def test_no_test_title_or_description(self):
  from xml.etree import ElementTree as E
  from channel_preflight import set_channel_metadata
  for ch in ('google','ai'):
   root=E.fromstring('<channel><title>offline test</title><description>Nepublikovať</description><item><id>123</id></item></channel>'); item=E.tostring(root.find('item'))
   set_channel_metadata(root,ch);self.assertEqual(E.tostring(root.find('item')),item);self.assertNotIn('test',root.findtext('title'));self.assertNotIn('Nepublikovať',root.findtext('description'))

class WooOnlyReleaseTests(PublishTests):
 def test_woo_only_does_not_read_supplier_and_updates_prior_release(self):
  self.publish(approval_digest(self.review()))
  m=json.loads((self.n/'snapshot.json').read_text());m['supplier_evidence_sha256']=None
  md=self.write(self.n/'snapshot.json',m);q=json.loads((self.p/'current-preview.json').read_text());q['source_manifest_sha256']=md;self.write(self.p/'current-preview.json',q)
  import shutil
  shutil.rmtree(self.s)
  r=review(self.p,None,self.n,self.b,lambda:NOW);self.assertEqual(r['source_kind'],'woo_only')
  result=publish(self.p,None,self.n,self.b,self.state,None,lambda:NOW);self.assertEqual(result['status'],'published');self.assertEqual(result['release']['schema'],2)
  self.assertEqual(publish(self.p,None,self.n,self.b,self.state,None,lambda:NOW)['status'],'unchanged')
  with self.assertRaises(ValueError):review(self.p,None,self.n,self.b,lambda:NOW+timedelta(hours=37))
 def test_woo_only_rejects_supplier_bound_snapshot(self):
  with self.assertRaises(ValueError):review(self.p,None,self.n,self.b,lambda:NOW)

class WooIdentityTests(unittest.TestCase):
 def test_proof_scope_excludes_only_dynamic_offer_values(self):
  from woo_snapshot import woo_identity_digest
  from copy import deepcopy
  x={'record':{'id':1,'sku':'a','title':'original toner','price':10,'availability':'in_stock','stockQuantity':1,'color':'black','compatibility':['P1102']},'e':{'supplier':'ABIX','supplier_item_id':'5','modified':'a'},'rawGtin':''}
  base=woo_identity_digest(x);y=deepcopy(x);y['record'].update(price=12,availability='out_of_stock',stockQuantity=0);y['e']['modified']='b';self.assertEqual(woo_identity_digest(y),base)
  for key,val in [('sku','b'),('title','other'),('color','cyan'),('compatibility',['P1002'])]:
   y=deepcopy(x);y['record'][key]=val;self.assertNotEqual(woo_identity_digest(y),base)
  y=deepcopy(x);y['e']['supplier_item_id']='6';self.assertNotEqual(woo_identity_digest(y),base)

class ExtraReleaseTests(PublishTests):
 def prepare_extra(self):
  from v10_release.publish import EXTRA_FILES
  self.build()
  m=json.loads((self.n/'snapshot.json').read_text());m['supplier_evidence_sha256']=None
  md=self.write(self.n/'snapshot.json',m)
  report=json.loads((self.folder/'report.json').read_text());check=json.loads((self.folder/'automatic-data-check.json').read_text())
  url='https://www.tonerymaxim.sk/produkt/test/'
  content={'gpt_full':f'item_id,url,price_eur,availability\n1,{url},10.00,in_stock\n','meta':f'id,link,price,sale_price,availability\n1,{url},10 EUR,,in stock\n','microsoft':f'id\tlink\tprice\tsale_price\tavailability\n1\t{url}\t10 EUR\t\tin stock\n','dsa':f'Page URL,Custom label\n{url},approved;toner\n'}
  for public,(ch,file) in EXTRA_FILES.items():
   (self.folder/file).write_text(content[ch]);report['feed_sha256'][file]=digest((self.folder/file).read_bytes());check['checks'][ch]={file:{'count':1,'expected':1}};report['channel_preflight'][ch]={'emitted_quality_review':0}
  q=json.loads((self.p/'current-preview.json').read_text());q.update(source_manifest_sha256=md,report_sha256=self.write(self.folder/'report.json',report),automatic_check_sha256=self.write(self.folder/'automatic-data-check.json',check));self.write(self.p/'current-preview.json',q)
  self.extra=Path(self.tmp.name)/'extras';self.eb=Path(self.tmp.name)/'extra-baseline';self.eb.mkdir()
  return EXTRA_FILES
 def test_extra_requires_exact_approval_and_public_baselines(self):
  files=self.prepare_extra()
  rev=lambda:review(self.p,None,self.n,self.eb,lambda:NOW,files=files,allow_new=True)
  pub=lambda a:publish(self.p,None,self.n,self.eb,self.extra,a,lambda:NOW,files=files,allow_new=True)
  r=rev();self.assertEqual(len(r['channels']),4);self.assertIsNone(r['channels']['meta-feed.csv']['baseline_sha256'])
  with self.assertRaises(ValueError):pub(approval_digest(r))
  self.assertFalse((self.extra/'current-release.json').exists())
  for n in ('chatgpt-product-feed-full.csv','dsa-page-feed.csv'):
   (self.eb/n).write_bytes((self.folder/files[n][1]).read_bytes())
  r=rev()
  with self.assertRaises(ValueError):pub('wrong')
  out=pub(approval_digest(r));self.assertEqual(out['status'],'published');self.assertEqual(set(out['release']['files']),set(files))
  self.assertEqual(pub(None)['status'],'unchanged')
  self.assertFalse((self.state/'current-release.json').exists())
 def test_extra_hash_mismatch_fails_closed(self):
  files=self.prepare_extra();(self.folder/files['meta-feed.csv'][1]).write_text('invalid')
  with self.assertRaises(ValueError):review(self.p,None,self.n,self.eb,lambda:NOW,files=files,allow_new=True)

class WooCompatibilityFidelityTests(unittest.TestCase):
 def setUp(self):
  self.models=['HP OfficeJet Pro 8122','HP OfficeJet Pro 8122e','HP LaserJet Pro 4002dwe','HP Photosmart B110e']
  self.restriction='Pri aktívnej službe HP+ použite originálnu náplň HP.'
  self.raw=[{'record':{'id':1,'compatibility':list(self.models),'restriction':self.restriction},'e':{'woo_models':''}}]
  self.row={'id':'1','models':list(self.models),'restriction':self.restriction}
 def test_source_exact_match_no_hp_plus_exception(self):
  from woo_snapshot import validate_source_compatibility
  validate_source_compatibility(self.raw,[self.row])
  for models in (self.models[:-1],self.models+['HP invented'],list(reversed(self.models))):
   with self.assertRaises(ValueError):validate_source_compatibility(self.raw,[dict(self.row,models=models)])
  with self.assertRaises(ValueError):validate_source_compatibility(self.raw,[dict(self.row,restriction='')])
 def test_existing_woo_attribute_fallback_is_not_an_inference(self):
  from woo_snapshot import validate_source_compatibility
  self.raw[0]['record']['compatibility']=[]
  self.raw[0]['e']['woo_models']=', '.join(self.models)
  validate_source_compatibility(self.raw,[self.row])
  with self.assertRaises(ValueError):validate_source_compatibility(self.raw,[dict(self.row,models=[])])
 def test_hp_plus_description_preserves_complete_source(self):
  from render_channels import description
  r={**self.row,'title':'HP 924e kompatibilný atrament','type':'compatible','oem_references':'HP 924E','source_description':'Vhodné pre HP OfficeJet Pro 8122e.','color':'','capacity':'','chip':'','chip_limitation':'','pack_contents':'','warranty':''}
  d=description(r)
  for model in self.models:self.assertIn(model,d)
  self.assertIn(self.restriction,d)
  self.assertIn(r['source_description'],d)

if __name__=='__main__':unittest.main()


class AvailabilityFirstTests(unittest.TestCase):
 def test_8000_product_ci_fixture_with_missing_primary_image(self):
  import importlib.util,contextlib,io
  script=Path(__file__).resolve().parents[1]/'prepare-public-catalog-ci-fixture.py'
  spec=importlib.util.spec_from_file_location('ci_fixture',script)
  fixture=importlib.util.module_from_spec(spec);spec.loader.exec_module(fixture)
  with tempfile.TemporaryDirectory() as d:
   src=Path(d)/'source.xml';dest=Path(d)/'cache.json'
   rows=''.join(f'<item><g:id>{i}</g:id><g:link>https://www.tonerymaxim.sk/produkt/test-{i}/</g:link><g:price>10.00 EUR</g:price>'+('' if i==51299 else '<g:image_link>https://www.tonerymaxim.sk/test.jpg</g:image_link>')+'</item>' for i in range(50000,58000))
   src.write_text('<rss xmlns:g="http://base.google.com/ns/1.0"><channel><lastBuildDate>Tue, 29 Dec 2026 07:00:00 GMT</lastBuildDate>'+rows+'</channel></rss>')
   log=io.StringIO()
   with contextlib.redirect_stdout(log):fixture.build(src,dest)
   result=json.loads(dest.read_text());self.assertEqual(result['total'],8000)
   self.assertEqual(len(result['products']),8000)
   missing=next(r for r in result['products'] if r['id']==51299)
   self.assertEqual(missing['image'],'');self.assertEqual(missing['images'],[])
   self.assertEqual(sum(bool(r['image']) for r in result['products']),7999)
   self.assertIn('51299',log.getvalue())
   # Product remains available for informational channels; photo-required
   # channels isolate the card rather than invalidating the catalogue.
   import render_channels as p
   r={'blocked':'','brand':'toneryMAXIM','type':'compatible','brand_evidence':'approved_catalogue_rule_not_explicit_woo_brand','verified_brand':'','availability':'in_stock','image':'','material':'toner','google':{'image_override':''},'heureka':{'id':'51299'},'dsa':'approved'}
   for ch in ('ai','gpt_full','dsa'):self.assertTrue(p.candidate(r,ch),ch)
   for ch in ('google','heureka','meta','microsoft','gpt_direct'):self.assertFalse(p.candidate(r,ch),ch)
   r['image']='https://www.tonerymaxim.sk/test.jpg'
   for ch in ('google','heureka','ai','gpt_direct','gpt_full','meta','microsoft','dsa'):self.assertTrue(p.candidate(r,ch),ch)

 def test_continuity_changes_are_alerts_not_holds(self):
  from continuity_guard import check
  old={'generation':format_datetime(NOW,usegmt=True),'rows':{str(i):{'sku':str(i),'price':'10','availability':'in_stock'} for i in range(1000)}}
  new={'generation':format_datetime(NOW+timedelta(hours=1),usegmt=True),'rows':{str(i):{'sku':'new'+str(i),'price':'20','availability':'out_of_stock'} for i in range(100,1100)}}
  result=check(old,new)
  self.assertEqual(set(result['warnings']),{'catalogue_churn','sku_changes','large_price_changes','stock_drops'})
  self.assertEqual(result['removed'],100)
  with self.assertRaises(ValueError):check(new,old)

class HeurekaChannelTests(unittest.TestCase):
 def test_taxonomy_by_product_material(self):
  import render_channels as p
  cases=[
   ('HP 59A toner','toner','original','toner','Náplne a tonery - originálne',False),
   ('Canon CRG-067 kompatibilný toner','toner','compatible','toner','Náplne a tonery - kompatibilné',False),
   ('Hatona renovovaný toner','toner','renovated','toner','Náplne a tonery - renovované',True),
   ('Brother DR-1030 optický valec','drum','compatible','opticky-valec','Zobrazovacie valce',False),
   ('Brother BT-5000C atrament','ink','compatible','atrament','Atramenty a refillkity',False),
   ('Brother LC-3237BK náplň','ink','original','atramentova-napln','Náplne a tonery - originálne',False),
   ('Konica Minolta vývojnica','component','original','developer','Vývojnice',False),
   ('HP odpadová nádobka tonera','component','original','odpadova-nadobka','Odpadové nádobky',False),
   ('Canon fixačná jednotka','component','original','fixacna-jednotka','Zapekacie jednotky',False),
   ('Brother TZe-131 páska','component','compatible','paska','Etikety',True),
   ('Epson farbiaca páska','component','compatible','farbiaca-paska','Farbiace pásky',True),
   ('HP prenosový pás','component','original','prenosovy-pas','Tlačiarne a príslušenstvo',True),
   ('OKI optický valec + developer','component','original','valec+developer','Tlačiarne a príslušenstvo',True),
  ]
  for title,material,typ,kind,leaf,review in cases:
   with self.subTest(title=title):
    row={'title':title,'material':material,'type':typ,'source_control':{'source_kind':kind}}
    self.assertTrue(p.heureka_category(row).startswith('Heureka.sk | '));self.assertTrue(p.heureka_category(row).endswith(' | '+leaf))
    self.assertEqual(p.heureka_category_review(row),review)
 def test_qualifier_preserves_existing_name(self):
  import render_channels as p
  self.assertEqual(p.heureka_name('Canon CRG-067 kompatibilný toner','compatible'),'Canon CRG-067 kompatibilný toner')
  self.assertTrue(p.heureka_name('Canon CRG-067','original').endswith('originál'))
  self.assertTrue(p.heureka_name('A'*200,'renovated').endswith('renovovaný'));self.assertLessEqual(len(p.heureka_name('A'*200,'renovated')),200)
 def test_actual_serialized_warnings_are_channel_local(self):
  from channel_preflight import serialized_warnings
  from xml.etree import ElementTree as E
  import render_channels as p
  x=E.Element('item')
  for key in ('id','link','image_link','price','availability','condition','brand'):p.add(x,p.G+key,'value')
  for key in ('title','description'):
   node=E.SubElement(x,p.G+'structured_'+key);p.add(node,p.G+'content','value')
  self.assertEqual(serialized_warnings('google',x),[])
  self.assertEqual(sorted(serialized_warnings('ai',x)),['serialized_description_missing','serialized_title_missing'])
  he=E.fromstring('<SHOPITEM><ITEM_ID>1</ITEM_ID><PRODUCTNAME>test</PRODUCTNAME><DESCRIPTION>test</DESCRIPTION><URL>https://x.sk/p</URL><IMGURL>https://x.sk/i</IMGURL><PRICE_VAT>10</PRICE_VAT><CATEGORYTEXT>Old</CATEGORYTEXT><DELIVERY_DATE>0</DELIVERY_DATE></SHOPITEM>')
  self.assertEqual(serialized_warnings('heureka',he),['serialized_heureka_category_root_missing'])
  row={k:'value' for k in ('id','title','description','link','image_link','availability','condition','price','brand')}
  row['availability']='in stock';self.assertEqual(serialized_warnings('meta',row),[]);self.assertEqual(serialized_warnings('microsoft',row),[])
  row['image_link']='';self.assertEqual(serialized_warnings('meta',row),['serialized_image_link_missing'])
  self.assertEqual(serialized_warnings('dsa',{'Page URL':'https://x.sk/p','Custom label':'approved'}),[])
  gpt={k:'value' for k in ('item_id','title','description','url','brand','seller_name','image_url','availability','price','target_countries')}
  gpt.update(availability='backorder',target_countries='["SK"]');self.assertEqual(serialized_warnings('gpt_direct',gpt),[])
  gpt['target_countries']='SK';self.assertEqual(serialized_warnings('gpt_direct',gpt),['serialized_invalid_target_countries'])
  full={k:'value' for k in ('item_id','title','description','url','brand','seller_name','image_url','availability','price_eur','store_country')}
  full.update(price_eur='10.00',store_country='SK',availability='backorder')
  self.assertEqual(serialized_warnings('gpt_full',full),[])


class ChannelEnrichmentTests(unittest.TestCase):
 def record(self):
  import render_channels as p
  r={k:'' for k in ('sku','printer_brand','search_codes','capacity','chip','chip_limitation','restriction','pack_contents','stock_status','stock_quantity','delivery_estimate','dispatch','delivery_from','delivery_to','warranty')}
  r.update(id='123',sku='internal-123',title='Brother DR-248 CMYK kompatibilná sada optických valcov (4 ks)',url=p.ORIGIN+'/produkt/test-123',
           type='compatible',type_label='Kompatibilné',material='component',brand='toneryMAXIM',verified_brand='toneryMAXIM',brand_evidence='woo',
           source_control={'source_kind':'valec','identifier_verified':False},oem_references='DR-248',color='CMYK',capacity='10 000 strán',
           source_description='Sada štyroch optických valcov.',models=['Brother MFC-L3760CDW'],condition='new',gtin='',mpn='',
           price='25.00 EUR',regular_price='30.00 EUR',sale_price='25.00 EUR',availability='in_stock',image=p.ORIGIN+'/main.jpg',
           blocked='',source_generation=format_datetime(NOW,usegmt=True),gpt_direct=True,gpt_full=True,dsa='compatible;in-stock',
           google={'id':'123','title':'Sada DR-248','structured_title':'','approved_description':'','category':'5258','product_type':'ToneryMaxim > Kompatibilné > valce','brand':'toneryMAXIM','mpn':'','gtin':'','color':'CMYK','condition':'new','identifier_exists':'','image_override':'','additional_images':[p.ORIGIN+'/main.jpg',p.ORIGIN+'/view,2.jpg',p.ORIGIN+'/view,2.jpg','https://x.sk/placeholder.jpg','not-a-url'],'destinations':['Shopping_ads'],'details':[],'shipping':[],'labels':['compatible','component','organic-only','oem-other','paid-shipping']},
           heureka={'id':'H123','name':'Sada DR-248','manufacturer':'','ean':'','item_type':'','category':'','delivery_date':'0','delivery':[],'parameters':[]})
  return r

 def test_explicit_taxonomy_not_generic_or_invented(self):
  import render_channels as p
  cases=[
   ('Epson ERC-30 farbiaca páska','component','farbiaca-paska','5258','5260'),
   ('Sada optických valcov (4 ks)','component','valec','5258','5259'),
   ('Ricoh odpadová nádobka tonera','component','odpadova-nadobka','','5258'),
   ('HP toner','toner','toner','356','356'),
   ('Canon PGI náplň','ink','atramentova-napln','356','356'),
   ('Epson refill atrament','ink','atrament','356','7362'),
   ('Canon tlačová hlava','component','tlacova-hlava','5258','5261'),
   ('HP sada na údržbu','component','sada-na-udrzbu','5258','5262'),
   ('OKI optický valec + developer','component','valec+developer','5258','5258'),
   ('Neurčený komponent','component','prislusenstvo','','')]
  for title,material,kind,old,expected in cases:
   with self.subTest(title=title):
    row={'title':title,'material':material,'source_control':{'source_kind':kind},'google':{'category':old}}
    self.assertEqual(p.channel_category(row),expected)

 def test_all_channel_fields_with_exact_identity_price_and_stock(self):
  import render_channels as p
  r=self.record()
  x=p.create_item(r,'google');self.assertEqual(p.f(x,p.G+'google_product_category'),'5259')
  self.assertEqual(p.f(x,p.G+'id'),'123');self.assertEqual(p.f(x,p.G+'link'),r['url'])
  self.assertEqual(p.f(x,p.G+'price'),'25.00 EUR');self.assertEqual(p.f(x,p.G+'availability'),'in_stock')
  self.assertEqual([z.text for z in x.findall(p.G+'excluded_destination')],['Shopping_ads'])
  self.assertEqual(p.f(x,p.G+'product_type'),r['google']['product_type'])
  ai=p.create_item(r,'ai');self.assertEqual(p.f(ai,p.G+'brand'),p.f(ai,p.T+'brand'))
  self.assertEqual(p.f(ai,p.G+'color'),'CMYK');self.assertEqual(p.f(ai,p.G+'google_product_category'),'5259')
  self.assertEqual([z.text for z in ai.findall(p.T+'compatible_printer')],r['models'])
  self.assertEqual([z.text for z in ai.findall(p.G+'additional_image_link')],[p.ORIGIN+'/view,2.jpg'])
  direct=p.row_gpt(r);full=p.row_gpt(r,True)
  self.assertEqual(direct['product_category'],'Tlačiarne a príslušenstvo > Optické valce a sady valcov')
  self.assertEqual(direct['color'],'CMYK');self.assertEqual(direct['additional_image_urls'],p.ORIGIN+'/view%2C2.jpg')
  self.assertEqual(direct['price'],'30.00 EUR');self.assertEqual(direct['sale_price'],'25.00 EUR')
  self.assertEqual(full['oem_references'],'DR-248');self.assertEqual(full['price_eur'],'25.00')
  for ch in ('meta','microsoft'):
   row=p.channel_csv(r,ch);self.assertEqual(row['color'],'CMYK');self.assertEqual(row['google_product_category'],'5259')
   self.assertEqual(row['id'],'123');self.assertEqual(row['link'],r['url']);self.assertEqual(row['sale_price'],'25.00 EUR')
   self.assertEqual(row['gtin'],'');self.assertEqual(row['mpn'],'')
  self.assertEqual(p.channel_csv(r,'microsoft')['identifier_exists'],'')
  r['availability']='backorder'
  self.assertTrue(p.candidate(r,'gpt_direct'));self.assertTrue(p.candidate(r,'ai'))
  for ch in ('google','meta','microsoft','dsa'):self.assertFalse(p.candidate(r,ch))

 def test_render_serialized_schema_and_preserve_existing_columns(self):
  import render_channels as p
  from channel_preflight import serialized_warnings
  r=self.record()
  meta={'generation':r['source_generation'],'seller_xml':'<seller/>','direct_cols':['item_id','title','description','url','brand','seller_name','image_url','availability','price','target_countries'],
        'full_cols':['item_id','price_eur','color'],'dsa_cols':['Page URL','Custom label']}
  with tempfile.TemporaryDirectory() as d:
   out=Path(d);stats=p.render([r],meta,out)
   self.assertTrue(all(v==1 for v in stats.values()))
   for file,old,extra in [('chatgpt-test.csv',meta['direct_cols'],['product_category','color','additional_image_urls']),
                          ('ai-katalog-test.csv',meta['full_cols'],['product_category','oem_references','additional_image_urls'])]:
    rows,cols=p.csvread(out/file);self.assertEqual(cols,old+extra);self.assertEqual(rows[0]['item_id'],'123')
   for file in ('meta-test.csv','microsoft-test.csv'):
    rows,cols=p.csvread(out/file);self.assertEqual(cols[-1],'color');self.assertEqual(rows[0]['color'],'CMYK')
   rows,cols=p.csvread(out/'dsa-test.csv');self.assertEqual(rows,[{'Page URL':r['url'],'Custom label':r['dsa']}])
   self.assertEqual(serialized_warnings('dsa',rows[0]),[])
   self.assertIn('serialized_invalid_dsa_labels',serialized_warnings('dsa',{'Page URL':r['url'],'Custom label':'x;x'}))
   self.assertIn('serialized_invalid_dsa_labels',serialized_warnings('dsa',{'Page URL':r['url'],'Custom label':';'.join(map(str,range(21)))}))
   self.assertIn('serialized_dsa_url_not_canonical',serialized_warnings('dsa',{'Page URL':r['url']+'?tracking=1','Custom label':'x'}))

 def test_optional_unknown_values_no_placeholders(self):
  import render_channels as p
  r=self.record();r.update(color='',google=None,material='component',title='Neurčený komponent')
  direct=p.row_gpt(r)
  self.assertEqual(direct['color'],'');self.assertEqual(direct['additional_image_urls'],'')
  self.assertEqual(p.channel_category(r),'');self.assertEqual(p.channel_csv(r,'meta')['google_product_category'],'')
