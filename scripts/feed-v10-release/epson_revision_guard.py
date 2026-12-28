"""Exact, revision-neutral product data for two supplier articles.
Never changes Woo, guesses MPN/GTIN or releases an unverified photo.
"""
import re
PROPOSALS={
 '37330':{'sku':'011772','supplier_title':'EPSON Originál SX235W/SX420W/SX425W/SX525WD/SX620FW/BX305F/BX320FW magenta L - C13T1293401','reference':'T1293','volume':'7 ml','title':'Epson T1293 purpurová originálna atramentová náplň, 7 ml','description':'Originálna purpurová atramentová náplň Epson T1293 DURABrite Ultra s objemom 7 ml.','original_hold':'supplier_revision_and_capacity_conflict','evidence':['https://www.epson.eu/en_EU/products/ink-and-paper/ink-consumables/t1293-apple-durabrite-ultra-single-magenta-ink/p/20813','https://www.epson.eu/en_EU/products/ink-and-paper/ink-consumables/singlepack-magenta-t1293-durabrite-ultra-ink/p/10919','https://www.lamitec.sk/atramentove-kazety-epson/atramentova-napln-epson-t1293-magenta-c13t129340-pre-sx235wsx420wsx425w-485-str-ep011772']},
 '39666':{'sku':'042679','supplier_title':'EPSON Originál UltraChrome XD2 Magenta T40C340','reference':'T40C340','volume':'26 ml','title':'Epson T40C340 purpurová originálna atramentová náplň, 26 ml','description':'Originálna purpurová atramentová náplň Epson UltraChrome XD2 T40C340 s objemom 26 ml.','original_hold':'supplier_article_conflict','evidence':['https://www.epson.eu/en_EU/products/ink-and-paper/ink-consumables/singlepack-ultrachrome-xd2-magenta-t40c340%2826ml%29/p/42781','https://www.eurodata.sk/kazeta-epson-ultrachrome-xd2-magenta-t40c340-26ml-_d50522.html']}
}
def check_revision(r):
 p=PROPOSALS.get(r['id'])
 if not p:return
 s=r['source_control']
 identity=(r['sku']==p['sku'] and s.get('supplier')=='ABIX' and s.get('supplier_item_id')==p['sku'] and s.get('abix_title_v9')==p['supplier_title'] and r['type']=='original' and r['verified_brand']=='Epson' and r['color']=='Purpurová')
 # These are presentation codes, not a claim about a packaging/order revision.
 neutral=(r['title']==p['title'] and r['oem_references']==p['reference'] and r['capacity']==p['volume'] and p['description'] in r['source_description'] and not re.search(r'\bC13T\w+|\d+\s*(?:strán|pages|str\.)',r['source_description'],re.I))
 if not(identity and neutral):
  s['v6_conflict']=p['original_hold'];s['epson_revision_status']='awaiting_exact_neutral_source';return
 # No identifier is assigned by this rule. If the source supplied one,
 # require independent verification; the supplier XML lacks these fields.
 if r['gtin'] or r['mpn']:
  s['v6_conflict']=p['original_hold'];s['epson_revision_status']='identifier_requires_review';return
 s['epson_revision_status']='neutral_content_confirmed'
 if s.get('v6_conflict') not in (None,'',p['original_hold'],'epson_photo_requires_verification'):return
 if not(s.get('image_identity_confirmed') and r.get('photo_status')=='measured_500_plus' and r.get('google_photo_status')=='measured_500_plus' and not(s.get('visual_placeholder') or s.get('google_visual_placeholder') or s.get('photo_content_warning') or s.get('google_photo_content_warning'))):
  s['v6_conflict']='epson_photo_requires_verification'
 else:s.pop('v6_conflict',None)
