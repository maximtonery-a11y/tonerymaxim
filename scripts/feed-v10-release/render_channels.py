#!/usr/bin/env python3
"""Read-only, offline prototype. Input: captured public catalogue and current
channel exports. No Woo credentials, no HTTP writes, no deploy. The channel
overrides imported during bootstrap represent existing mappings/approved
creative; the renderer itself reads ONLY the master snapshot."""
from __future__ import annotations
import argparse, csv, hashlib, json, os, re, shutil, tempfile, time, unicodedata
from collections import Counter, defaultdict
from copy import deepcopy
from decimal import Decimal
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

G="{http://base.google.com/ns/1.0}"
T="{https://www.tonerymaxim.sk/ns/product-feed/1.0}"
ET.register_namespace("g",G[1:-1]); ET.register_namespace("tm",T[1:-1])
ORIGIN="https://www.tonerymaxim.sk"
PLACEHOLDER=re.compile(r"placeholder|no-image|image-coming-soon",re.I)
SHOP=re.compile(r"nakupujete u |nakupujte u |doprava zadarmo|vernostn.{0,30}(?:bod|zľav)|overen[íýé] zákazníc|(?:tonery\s*maxim|color\s*iq)(?:\.sk|\.store)?\s+je\s+(?:slovensk|overen)",re.I)
CHIP=re.compile(r"\b(?:bez[ -]*čipu|no[ -]*chip|(?:oem|originálnym)[ -]*čip(?:om)?)\b",re.I)
ALT={"compatible","renovated"}
STATES={"in_stock","out_of_stock","pre_order","backorder","unknown"}

def f(x,k): return (x.findtext(k) or "").strip()
def clean(s): return re.sub(r"\s+"," ",str(s or "")).strip()
def norm(s): return re.sub(r"[^\w]+","",str(s or "").casefold())
def cents(s): return Decimal(str(s).split()[0]).quantize(Decimal("0.01"))
def money(s): return f"{cents(s):.2f} EUR"
def gtin_ok(s):
    return bool(re.fullmatch(r"\d{8}|\d{12}|\d{13}|\d{14}",s or "")) and any(c!="0" for c in s) and sum(int(c)*(3 if i%2 else 1) for i,c in enumerate(reversed(s)))%10==0
# Current public Heureka SK taxonomy. Keep the mapping local to Heureka.
HEUREKA_PRINTERS="Heureka.sk | Elektronika | Počítače a notebooky | Tlačiarne a príslušenstvo"
HEUREKA_CONSUMABLES=HEUREKA_PRINTERS+" | Náplne a farby do tlačiarní"
HEUREKA_OFFICE="Heureka.sk | Kancelária a papiernictvo"
def heureka_normalize(value):
    return unicodedata.normalize("NFKD",str(value or "")).encode("ascii","ignore").decode().casefold()

def heureka_category(r):
    title=heureka_normalize(r.get("title"))
    kind=heureka_normalize(r.get("source_control",{}).get("source_kind")).replace("-"," ")
    hay=kind+" "+title
    material=r.get("material")
    if re.search(r"odpadov|waste toner",hay):return HEUREKA_PRINTERS+" | Odpadové nádobky"
    if re.search(r"zapekac|fixacn|fuser",hay):return HEUREKA_PRINTERS+" | Zapekacie jednotky"
    if re.search(r"prenosov|transfer belt|udrzb|maintenance|cistiac|tlacov.*hlav|printhead|faxov",hay):return HEUREKA_PRINTERS
    if re.search(r"valec[ +]+developer",kind) or (re.search(r"developer|vyvojnic",hay) and re.search(r"optick|fotoval|drum",hay)):return HEUREKA_PRINTERS
    if re.search(r"vyvojnic|developer",hay):return HEUREKA_CONSUMABLES+" | Vývojnice"
    if material=="drum":return HEUREKA_CONSUMABLES+" | Zobrazovacie valce"
    if re.search(r"etiket|stitk|\btze[- ]?\d|\bdymo\b.*pask",hay):return HEUREKA_OFFICE+" | Etikety"
    if re.search(r"farbiac.*pask|ink ribbon|printer ribbon",hay):return HEUREKA_OFFICE+" | Farbiace pásky"
    if material=="component":return HEUREKA_PRINTERS
    if material=="ink" and re.search(r"flas|refill|plniac|\bbt[- ]?(?:5000|6000|d60)",hay):
        return HEUREKA_CONSUMABLES+" | Atramenty a refillkity"
    leaf={"original":"Náplne a tonery - originálne","compatible":"Náplne a tonery - kompatibilné","renovated":"Náplne a tonery - renovované"}.get(r.get("type"))
    return HEUREKA_CONSUMABLES+" | "+leaf if material in ("toner","ink") and leaf else HEUREKA_PRINTERS

def heureka_category_review(r):
    # The official bulk category XML was not accessible; uncertain paths are
    # non-blocking review, never a catalogue-wide release condition.
    path=heureka_category(r)
    return path==HEUREKA_PRINTERS or path.startswith(HEUREKA_OFFICE) or path.endswith(" - renovované")

def heureka_name(name,typ):
    name=str(name or "")[:200]
    checks={"original":("original","originál"),"compatible":("kompatibil|alternativ","kompatibilný"),"renovated":("renovovan","renovovaný")}
    if typ not in checks:return name
    pattern,label=checks[typ]
    if re.search(pattern,heureka_normalize(name)):return name
    suffix=" – "+label
    return name[:200-len(suffix)].rstrip()+suffix

def heureka_ean(gtin):
    # Heureka accepts EAN-13 only. A GTIN-12 has an equivalent 13-digit
    # representation with the implied leading zero; no new identifier is issued.
    if not gtin_ok(gtin):return ''
    return gtin if len(gtin)==13 else '0'+gtin if len(gtin)==12 else ''
def url_ok(s):
    try:
        p=urlsplit(s)
        return p.scheme=="https" and bool(p.hostname) and not p.username and not p.password
    except ValueError:return False
def image_ok(s):return url_ok(s) and not PLACEHOLDER.search(s)
def csvread(p):
    with p.open(encoding="utf-8-sig",newline="") as z:
        a=csv.DictReader(z); return list(a),a.fieldnames
def csvwrite(p, rows, columns):
    with p.open("w",encoding="utf-8",newline="") as z:
        w=csv.DictWriter(z,fieldnames=columns,extrasaction="ignore",lineterminator="\r\n");w.writeheader();w.writerows(rows)
def item_map(items,key):
    result={}
    for x in items:
        ident=key(x)
        if not ident or ident in result:raise ValueError(f"duplicate/blank source ID {ident}")
        result[ident]=x
    return result
def material(title,google):
    # Explicit name evidence outranks historic channel labels. Avoid classifying
    # a toner by the term cartridge in its URL, or drum from general prose.
    if re.search(r"optick[ýé].{0,12}val|fotoval|\bdrum\b|imaging unit",title,re.I):return "drum"
    if re.search(r"odpadov|waste toner|transfer belt|fuser|zapekac|prenosov|páska|ttr ",title,re.I):return "component"
    if re.search(r"toner",title,re.I):return "toner"
    if re.search(r"atrament|\bink\b",title,re.I):return "ink"
    return f(google,G+"custom_label_1") if google is not None else ""
def elem(x):return ET.tostring(x,encoding="unicode")
def add(x,k,v):
    if v is not None and str(v)!="":ET.SubElement(x,k).text=str(v)
def update(x,k,v):
    n=x.find(k)
    if n is not None:n.text=str(v)
    else:add(x,k,v)
def write_xml(path,root):ET.ElementTree(root).write(path,encoding="utf-8",xml_declaration=True)
def known_photo_status(s,dims):
    if not image_ok(s):return "missing_or_placeholder"
    if s not in dims:return "resolution_unverified"
    _,status,w,h,*_=dims[s]
    if status not in (200,206) or not w or not h:return "download_unverified"
    return "below_500" if min(w,h)<500 else "measured_500_plus"

def bootstrap(path,dims):
    ai=ET.parse(path/"ai-product-feed.xml").getroot()
    a=ai.find("channel"); assert a is not None
    google=ET.parse(path/"merchant-feed.xml").getroot().find("channel")
    he=ET.parse(path/"heureka.xml").getroot()
    direct,direct_cols=csvread(path/"chatgpt-product-feed.csv")
    full,full_cols=csvread(path/"chatgpt-product-feed-full.csv")
    dsa,dsa_cols=csvread(path/"api-dsa-page-feed.csv")
    gg=item_map(google.findall("item"),lambda x:f(x,G+"id"))
    hh=item_map(he.findall("SHOPITEM"),lambda x:f(x,"ITEM_ID"))
    dd=item_map(direct,lambda x:x["item_id"])
    ff=item_map(full,lambda x:x["item_id"])
    aa=item_map(a.findall("item"),lambda x:f(x,G+"id"))
    # Google IDs have historically been stable Woo IDs. Use URL reconciliation
    # to detect, not silently rewrite, any mismapping.
    gurls={f(x,G+"link"):x for x in gg.values()}
    hurls={f(x,"URL"):x for x in hh.values()}
    dsaurls={x["Page URL"]:x for x in dsa}
    rows=[]
    for id_,x in aa.items():
        url=f(x,G+"link"); g=gurls.get(url); h=hurls.get(url); d=dd.get(id_,{}); fullrow=ff.get(id_,{})
        typ=f(x,T+"product_type"); brand=f(x,T+"brand"); gb=f(g,G+"brand") if g is not None else ""
        title=f(x,G+"title"); chip=f(x,T+"chip")
        gtin=f(x,G+"gtin"); mpn=f(x,G+"mpn")
        # Catalog brand is distinct from verified third-party maker. For an
        # alternative, default storefront labels are NOT proof of identifiers.
        verified_brand=gb or (brand if typ=="original" or (brand and brand.casefold() not in {"tonerymaxim","abix","coloriq"} and re.search(r"(?<!\w)"+re.escape(brand)+r"(?!\w)",title,re.I)) else "")
        img=f(x,G+"image_link"); google_img=f(g,G+"image_link") if g is not None else ""
        blocked=("without_chip" if chip=="Bez čipu" or re.search(r"\b(?:bez[ -]*čipu|no[ -]*chip)\b",title,re.I) else "oem_chip") if typ in ALT and (chip in {"Bez čipu","S OEM čipom"} or CHIP.search(title)) else ""
        # Master pricing uses the actual payable price; regular price and sale
        # price are separate and only emitted when valid.
        price=f(x,G+"price"); regular=f(x,T+"regular_price") or price
        r={
          "id":id_,"sku":f(x,T+"sku"),"title":title,"url":url,"type":typ,"condition":f(x,G+"condition"),
          "material":material(title,g),"brand":brand,"verified_brand":verified_brand,
          "brand_evidence":"existing_google_or_named_catalogue_brand" if verified_brand else ("storefront_label_only" if brand else "missing"),
          "printer_brand":f(x,T+"printer_brand"),"oem_references":f(x,T+"oem_codes"),"search_codes":f(x,T+"search_codes"),
          "gtin":gtin if gtin_ok(gtin) else "","mpn":mpn,"gtin_raw":gtin,
          "color":f(x,T+"color"),"capacity":f(x,T+"capacity"),"warranty":f(x,T+"warranty"),"maxim_guarantee_version":f(x,T+"maxim_guarantee_version"),
          "chip":chip,"chip_limitation":f(x,T+"chip_limitation"),"restriction":f(x,T+"compatibility_restriction"),"pack_contents":f(x,T+"pack_contents"),
          "models":list(dict.fromkeys(clean(z.text) for z in x.findall(T+"compatible_printer") if clean(z.text))),
          "price":price,"regular_price":regular,"sale_price":f(x,T+"sale_price"),"availability":f(x,G+"availability"),
          "stock_quantity":f(x,T+"stock_quantity"),"stock_status":f(x,T+"stock_status"),
          "delivery_estimate":f(x,T+"delivery_estimate"),"dispatch":f(x,T+"estimated_dispatch_date"),"delivery_from":f(x,T+"estimated_delivery_from"),"delivery_to":f(x,T+"estimated_delivery_to"),
          "image":img,"photo_status":known_photo_status(img,dims),"google_photo_status":known_photo_status(google_img,dims) if google_img else "",
          "source_description":f(x,G+"description"),"blocked":blocked,
          "source_generation":a.findtext("lastBuildDate"),
          # Store only channel-specific mappings/approved fields (not a second
          # product source). Existing original platform IDs/labels are kept.
          "google":({"id":f(g,G+"id"),"title":f(g,G+"title"),"structured_title":f(g,G+"structured_title/"+G+"content"),
              "approved_description":f(g,G+"structured_description/"+G+"content"),
              "image_override":google_img if google_img!=img else "",
              "additional_images":[f(g0,".") for g0 in g.findall(G+"additional_image_link")],
              "category":f(g,G+"google_product_category"),"product_type":f(g,G+"product_type"),
              "condition":f(g,G+"condition"),"brand":gb,"gtin":f(g,G+"gtin"),"mpn":f(g,G+"mpn"),"identifier_exists":f(g,G+"identifier_exists"),
              "color":f(g,G+"color"),"destinations":[f(y,".") for y in g.findall(G+"excluded_destination")],
              "details":[elem(y) for y in g.findall(G+"product_detail")],"shipping":[elem(y) for y in g.findall(G+"shipping")],
              "labels":[f(g,G+f"custom_label_{i}") for i in range(5)]} if g is not None else None),
          "heureka":({"id":f(h,"ITEM_ID"),"name":f(h,"PRODUCTNAME"),"category":f(h,"CATEGORYTEXT"),"manufacturer":f(h,"MANUFACTURER"),"ean":f(h,"EAN"),
              "delivery_date":f(h,"DELIVERY_DATE"),"delivery":[elem(y) for y in h.findall("DELIVERY")],
              "parameters":[{"name":f(y,"PARAM_NAME"),"value":f(y,"VAL")} for y in h.findall("PARAM")],"item_type":f(h,"ITEM_TYPE")} if h is not None else None),
          "gpt_direct":bool(d),"gpt_full":bool(fullrow),"dsa":dsaurls.get(url,{}).get("Custom label",""),
          "type_label":f(x,T+"product_type_label"),
          "channel_disagreements":[],
        }
        for label,actual in [("google_price",f(g,G+"price") if g is not None else ""),("heureka_price",f(h,"PRICE_VAT") if h is not None else ""),("gpt_price",d.get("sale_price") or d.get("price","")),("gpt_full_price",fullrow.get("price_eur",""))]:
            if actual and cents(actual)!=cents(price):r["channel_disagreements"].append(label)
        if d and d.get("availability")!=r["availability"]:r["channel_disagreements"].append("gpt_availability")
        if g is not None and f(g,G+"availability")!=r["availability"]:r["channel_disagreements"].append("google_availability")
        if d and d.get("brand")!=brand:r["channel_disagreements"].append("gpt_brand")
        rows.append(r)
    seller=a.find(T+"seller")
    meta={"generation":a.findtext("lastBuildDate"),"seller_xml":elem(seller),"direct_cols":direct_cols,"full_cols":full_cols,"dsa_cols":dsa_cols,
          "source_counts":{"master":len(rows),"google":len(gg),"heureka":len(hh),"gpt_direct":len(dd),"gpt_full":len(ff),"dsa":len(dsa)},
          "source_sha256":{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in path.iterdir() if p.name in {"ai-product-feed.xml","merchant-feed.xml","heureka.xml","chatgpt-product-feed.csv","chatgpt-product-feed-full.csv","api-dsa-page-feed.csv"}}}
    return rows,meta

def validate_master(rows):
    if not rows:raise ValueError("empty master")
    ids=set();urls=set()
    for r in rows:
        if not r["id"] or r["id"] in ids:raise ValueError("duplicate or empty ID "+r["id"])
        if not url_ok(r["url"]) or urlsplit(r["url"]).hostname!="www.tonerymaxim.sk" or r["url"] in urls:raise ValueError("Invalid/duplicate URL "+r["id"])
        if not r["title"] or cents(r["price"])<=0 or r["availability"] not in STATES:raise ValueError("Invalid product "+r["id"])
        if r["sale_price"] and (cents(r["sale_price"])>=cents(r["regular_price"]) or cents(r["sale_price"])!=cents(r["price"])):raise ValueError("invalid sale "+r["id"])
        if r["gtin"] and not gtin_ok(r["gtin"]):raise ValueError("invalid GTIN "+r["id"])
        ids.add(r["id"]);urls.add(r["url"])

def extract_copy(r):
    # AI input is already a rendered technical summary followed by original
    # product prose; remove only known generated labels at its beginning.
    s=clean(r["source_description"])
    labels=["Nahrádza OEM","Označenie kazety alebo dielu","Kapacita","Čip","Verzia čipu","Obmedzenie čipu","HP+","Obsah sady","Záruka","Modely tlačiarní"]
    for _ in range(15):
        m=re.match(r"^(?:"+"|".join(re.escape(z) for z in labels)+r"):\s*.+?\.(?:\s+|$)",s)
        if not m:break
        s=s[m.end():]
    return s
def validated_discovery_policy(value):
    # Optional in older signed source manifests. No promotional facts inferred
    # when the website has not yet supplied the authoritative policy.
    if value is None:return None
    if not isinstance(value,dict) or value.get("schema")!=1:raise ValueError("Invalid discovery benefits schema")
    tiers=value.get("compatible_quantity_tiers")
    if not isinstance(tiers,list) or len(tiers)!=2 or [(t.get("min"),t.get("max")) for t in tiers]!=[(2,3),(4,None)]:raise ValueError("Invalid quantity tiers")
    if any(type(t.get("discount_percent")) is not int or not 0<t["discount_percent"]<100 for t in tiers) or tiers[0]["discount_percent"]>=tiers[1]["discount_percent"]:raise ValueError("Invalid quantity discount")
    if type(value.get("free_shipping_from_eur")) not in (int,float) or not 0<value["free_shipping_from_eur"]<10000:raise ValueError("Invalid free shipping threshold")
    if value.get("warranty_months")!=36 or value.get("guarantee_url")!="/garancia-kompatibility":raise ValueError("Unknown guarantee rules")
    for key,path in [("registration_url","/vyhody-registracie"),("loyalty_url","/vernostny-program"),("photo_search_url","/hladat-fotkou")]:
        if value.get(key)!=path:raise ValueError("Invalid discovery service URL")
    return value

def discovery_offer_facts(r):
    policy=r.get("discovery_benefits")
    if not policy:return []
    facts=[]
    if r.get("type")=="compatible":
        if r.get("maxim_guarantee_version") in {"maxim-36-v1","maxim-36-v2","maxim-36-v3"} and r.get("warranty")=="36 mesiacov" and not r.get("blocked"):
            facts.append("MAXIM Garancia kompatibility a predĺžená záruka 36 mesiacov podľa podmienok: "+ORIGIN+policy["guarantee_url"]+".")
        a,b=policy["compatible_quantity_tiers"]
        facts.append(f"Množstevná zľava na rovnaký produkt v košíku: {a['min']}–{a['max']} ks {a['discount_percent']} %, {b['min']} a viac ks {b['discount_percent']} %.")
    return facts

def discovery_description(r,limit=5000):
    # Keep the canonical price for one item; describe quantity conditions
    # factually, never as an unconditional sale price or competing price.
    facts=discovery_offer_facts(r)
    tail=" ".join(facts)
    return (description(r,limit-len(tail)-1 if tail else limit)+" "+tail).strip()

def discovery_seller(seller,policy):
    if not policy:return seller
    a,b=policy["compatible_quantity_tiers"]
    benefits=ET.SubElement(seller,T+"purchase_benefits")
    add(benefits,T+"quantity_discount_scope","same_compatible_product")
    for t in (a,b):
        tier=ET.SubElement(benefits,T+"quantity_discount")
        add(tier,T+"min_quantity",t["min"]);add(tier,T+"max_quantity",t["max"]);add(tier,T+"percent",t["discount_percent"])
    add(benefits,T+"free_shipping_from_eur",policy["free_shipping_from_eur"])
    add(benefits,T+"free_shipping_condition","Slovensko; po započítaní zliav.")
    for key in ("registration_url","loyalty_url","photo_search_url","guarantee_url"):
        add(benefits,T+key,ORIGIN+policy[key])
    return seller

def description(r,limit=5000,append_models=True):
    # Product identity, structured facts, and product-specific source sentences.
    # No seller slogans or synthetic claims. No hardcoded model count.
    source_sentences=[s.strip() for s in re.split(r"(?<=[.!?])\s+(?=[A-ZÁČĎÉÍĽŇÓÔŠŤÚÝŽ0-9])",extract_copy(r)) if s.strip()]
    refs=[norm(v) for v in re.split(r"[,;]",r["oem_references"]) if v.strip()]
    lead=r["title"].rstrip(".")+"."
    if source_sentences:
        first=source_sentences[0]
        if (len(first)<=350 and not SHOP.search(first) and re.search(r"toner|náplň|kazet|valec|páska",first,re.I)
                and any(len(code)>=3 and any(c.isdigit() for c in code) and code in norm(first) for code in refs)):
            lead=first.rstrip(".")+"."
            source_sentences=source_sentences[1:]
    parts=[lead]
    lead_key=norm(lead)
    if refs and not all(code in lead_key for code in refs):
        parts.append(("OEM označenie: " if r["type"]=="original" else "OEM referencia: ")+r["oem_references"].rstrip(".")+".")
    for label,key in [("Farba","color"),("Výťažnosť / kapacita","capacity"),("Čip","chip"),("Obmedzenie","chip_limitation"),("Kompatibilita","restriction"),("Obsah sady","pack_contents"),("Záruka","warranty")]:
        v=r[key]
        if not v:continue
        if key=="color":
            color=norm(v);stem={"čierna":"čiern","azúrová":"azúrov","purpurová":"purpurov","žltá":"žlt","sivá":"siv"}.get(color,color)
            if stem in lead_key:continue
        if norm(v) in lead_key:continue
        parts.append(("MAXIM záruka" if key=="warranty" and r.get("maxim_guarantee_version") else label)+": "+v.rstrip(".")+".")
    seen={norm(x) for x in parts}
    for s in source_sentences:
        if not s or SHOP.search(s) or norm(s) in seen:continue
        if r.get("maxim_guarantee_version") in {"maxim-36-v1","maxim-36-v2","maxim-36-v3"} and re.fullmatch(r"(?:MAXIM\s+)?Záruka\s*:?\s*(?:24|36)\s*mesiacov[.!]?",s,re.I):continue
        if any(re.match("^"+p+r"\s*:?\s*",s,re.I) and norm(re.sub("^"+p+r"\s*:?\s*","",s,flags=re.I))==norm(r[k]) for p,k in [("Výťažnosť","capacity"),("Kapacita","capacity"),("Záruka","warranty"),("Farba","color"),("Čip","chip")]):continue
        if s.startswith(("Modely tlačiarní:","Určené pre tlačiarne ","Medzi uvedené modely tlačiarní patria:")):continue
        if norm(s)==norm(r["title"]):continue
        if len(" ".join(parts))+len(s)+2>min(limit,2000):continue
        parts.append(s.rstrip(".")+".");seen.add(norm(s))
    text=" ".join(parts)
    if append_models and r["models"]:
        prefix=" Kompatibilné tlačiarne: "; selected=[]
        for m in r["models"]:
            if len(text)+len(prefix)+len(", ".join(selected+[m]))+1>limit:break
            selected.append(m)
        if selected:text+=prefix+", ".join(selected)+"."
    return text if len(text)<=limit else r["title"][:limit]

def xml_from(s):return ET.fromstring(s)
def create_item(record,channel):
    r=record; x=ET.Element("item" if channel in ("google","ai") else "SHOPITEM")
    if channel=="ai":
        for k,v in [("id",r["id"]),("title",r["title"]),("description",discovery_description(r,10000)),("link",r["url"]),("image_link",r["image"]),("price",money(r["price"])),("condition",r["condition"]),("availability",r["availability"]),("gtin",r["gtin"]),("mpn",r["mpn"])]:add(x,G+k,v)
        for k,v in [("sku",r["sku"]),("product_type",r["type"]),("product_type_label",r["type_label"]),("brand",r["brand"]),("printer_brand",r["printer_brand"]),("oem_codes",r["oem_references"]),("search_codes",r["search_codes"]),("color",r["color"]),("capacity",r["capacity"]),("warranty",r["warranty"]),("chip",r["chip"]),("chip_limitation",r["chip_limitation"]),("compatibility_restriction",r["restriction"]),("pack_contents",r["pack_contents"]),("stock_status",r["stock_status"]),("stock_quantity",r["stock_quantity"]),("delivery_estimate",r["delivery_estimate"]),("estimated_dispatch_date",r["dispatch"]),("estimated_delivery_from",r["delivery_from"]),("estimated_delivery_to",r["delivery_to"]),("regular_price",r["regular_price"] if r["sale_price"] else ""),("sale_price",r["sale_price"])]:add(x,T+k,v)
        if r.get("maxim_guarantee_version"):
            add(x,T+"maxim_guarantee_version",r["maxim_guarantee_version"])
            add(x,T+"maxim_guarantee_url",ORIGIN+"/garancia-kompatibility")
        if r.get("type")=="compatible" and r.get("discovery_benefits"):
            for t in r["discovery_benefits"]["compatible_quantity_tiers"]:
                tier=ET.SubElement(x,T+"quantity_discount");add(tier,T+"min_quantity",t["min"]);add(tier,T+"max_quantity",t["max"]);add(tier,T+"percent",t["discount_percent"])
        for model in r["models"]:add(x,T+"compatible_printer",model)
    elif channel=="google":
        q=r["google"];assert q
        add(x,G+"id",q["id"])
        if q["structured_title"]:
            for name,value in [("structured_title",q["structured_title"]),("structured_description",q["approved_description"])]:
                y=ET.SubElement(x,G+name);add(y,G+"digital_source_type","trained_algorithmic_media");add(y,G+"content",value)
        else:
            add(x,G+"title",q["title"]);add(x,G+"description",description(r))
        for k,v in [("link",r["url"]),("image_link",q["image_override"] or r["image"]),("availability",r["availability"]),("condition",q["condition"]),("price",money(r["price"])),("google_product_category",q["category"]),("product_type",q["product_type"]),("brand",q["brand"]),("gtin",q["gtin"]),("mpn",q["mpn"]),("identifier_exists",q["identifier_exists"]),("color",q["color"]),("ships_from_country","SK")]:add(x,G+k,v)
        if r["availability"]=="backorder":
            availability_date=google_backorder_date(r)
            if not availability_date:raise ValueError("Google backorder without matching date")
            add(x,G+"availability_date",availability_date)
        for im in q["additional_images"]:
            if image_ok(im):add(x,G+"additional_image_link",im)
        for d in q["destinations"]:add(x,G+"excluded_destination",d)
        for y in q["details"]:x.append(xml_from(y))
        for y in q["shipping"]:
            node=xml_from(y);update(node,G+"price","0.00 EUR" if cents(r["price"])>=29 else "3.90 EUR");x.append(node)
        for label,key in [("Výťažnosť / kapacita","capacity"),("Čip","chip"),("Záruka","warranty"),("Obsah sady","pack_contents")]:
            if r[key]:
                node=ET.SubElement(x,G+"product_detail");add(node,G+"section_name","Technické údaje");add(node,G+"attribute_name",label);add(node,G+"attribute_value",r[key][:1000])
        for i,v in enumerate(q["labels"]):add(x,G+f"custom_label_{i}",("free-shipping" if cents(r["price"])>=29 else "paid-shipping") if i==4 else v)
    else:
        q=r["heureka"];assert q
        for k,v in [("ITEM_ID",q["id"]),("PRODUCTNAME",heureka_name(q["name"],r["type"])),("PRODUCT",heureka_name(q["name"],r["type"])),("DESCRIPTION",description(r,10000)),("URL",r["url"]),("IMGURL",r["image"] if image_ok(r["image"]) else ""),("PRICE_VAT",f"{cents(r['price']):.2f}"),("VAT","23%"),("ITEM_TYPE",q["item_type"]),("MANUFACTURER",q["manufacturer"]),("CATEGORYTEXT",heureka_category(r)),("EAN",q["ean"]),("DELIVERY_DATE",q["delivery_date"])]:add(x,k,v)
        for y in q["delivery"]:
            node=xml_from(y);carrier=f(node,"DELIVERY_ID")
            tariff=Decimal("0") if cents(r["price"])>=29 else Decimal("2.90") if carrier in ("DPD_PICKUP","GLS_PARCELSHOP") else Decimal("3.90")
            update(node,"DELIVERY_PRICE",f"{tariff:.2f}");update(node,"DELIVERY_PRICE_COD",f"{tariff+Decimal('1.20'):.2f}");x.append(node)
        for p in q["parameters"]:
            v=p["value"]
            if p["name"]=="Typ" and r["material"] in ("toner","ink","drum"):v={"toner":"Toner","ink":"Atramentová náplň","drum":"Optický valec"}[r["material"]]
            y=ET.SubElement(x,"PARAM");add(y,"PARAM_NAME",p["name"]);add(y,"VAL",v)
    return x

def channel_brand(r):
    """Use explicit maker or the owner-approved commercial brand rule.
    This is not manufacturer/GTIN/MPN evidence; conflicts remain held."""
    if str(r.get('brand_evidence','')).startswith('conflict_'):return ''
    if r.get('verified_brand'):return r['verified_brand']
    expected={'compatible':'toneryMAXIM','renovated':'Abix'}.get(r.get('type'))
    if expected and r.get('brand')==expected and r.get('brand_evidence')=='approved_catalogue_rule_not_explicit_woo_brand':
        return expected
    return ''

def gpt_description(r,full=False):
    if not full and r.get("availability")=="backorder" and r.get("delivery_estimate"):
        facts="Na objednávku. "+r["delivery_estimate"].rstrip(".")+"."
        return (facts+" "+discovery_description(r,5000-len(facts)-1))[:5000]
    return discovery_description(r,10000 if full else 5000)

def row_gpt(r,full=False):
    title=r["title"] if full else r.get("listing_overrides",{}).get("gpt_direct",{}).get("title",r["title"][:150])
    base={"item_id":r["id"],"title":title,"description":gpt_description(r,full),"url":r["url"],"brand":r["brand"] if full else channel_brand(r),"seller_name":"ToneryMAXIM.sk","image_url":r["image"],"availability":r["availability"],"price":money(r["regular_price"]),"target_countries":'["SK"]',"store_country":"SK","sale_price":money(r["sale_price"]) if r["sale_price"] else "","condition":r["condition"],"seller_url":ORIGIN+"/o-nas","accepts_returns":"true","return_deadline_in_days":"14","return_policy":ORIGIN+"/odstupenie-od-zmluvy","gtin":r["gtin"],"mpn":r["mpn"]}
    if full:base.update({"maxim_guarantee_version":r.get("maxim_guarantee_version",""),"maxim_guarantee_url":ORIGIN+"/garancia-kompatibility" if r.get("maxim_guarantee_version") else "","quantity_discount":json.dumps(r["discovery_benefits"]["compatible_quantity_tiers"],separators=(",",":")) if r.get("type")=="compatible" and r.get("discovery_benefits") else "","sku":r["sku"],"product_type":r["type"],"printer_brand":r["printer_brand"],"search_codes":r["search_codes"],"color":r["color"],"capacity":r["capacity"],"price_eur":f"{cents(r['price']):.2f}","stock_quantity":r["stock_quantity"],"delivery_estimate":r["delivery_estimate"],"compatible_printers":" | ".join(r["models"]),"printer_count":len(r["models"]),"image_is_placeholder":str(not image_ok(r["image"]) or bool(r["source_control"].get("visual_placeholder"))).lower(),"warranty":r["warranty"],"shipping":ORIGIN+"/doprava-a-platba","claims":ORIGIN+"/reklamacia-online","as_of":r["source_generation"],"email_response_hours":24,"delivery_options":"DPD, GLS – kuriér, výdajné miesta a boxy","chip":r["chip"],"chip_limitation":r["chip_limitation"],"compatibility_restriction":r["restriction"],"pack_contents":r["pack_contents"],"estimated_dispatch_date":r["dispatch"],"estimated_delivery_from":r["delivery_from"],"estimated_delivery_to":r["delivery_to"],"support_help":ORIGIN+"/poradna/kategoria/riesenie-problemov","store_reviews":"https://obchody.heureka.sk/tonerymaxim-sk/recenze/"})
    return base

def identifier_status(r):
    """Tri-state: verified real UPI, documented absence, or unknown/omit.
    Missing supplier fields are not proof that the manufacturer assigned none."""
    sc=r['source_control']
    if sc.get('identifier_absence_confirmed'):
        if r['gtin'] or r['mpn']:raise ValueError('Contradictory identifier evidence: '+r['id'])
        return 'no'
    if sc.get('identifier_verified') and (r['gtin'] or (r['mpn'] and r['verified_brand'])):return 'yes'
    return ''

def google_backorder_date(r):
    # The only date authority is the calendar projection in the same Woo shadow
    # generation. Do not invent dates in the worker or reuse historic mappings.
    day=r.get("dispatch","")
    if r.get("availability")!="backorder" or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",day):return ""
    try:date.fromisoformat(day)
    except ValueError:return ""
    estimate=r.get("delivery_estimate","")
    if "3–10 pracovných dní" not in estimate or "odhad odoslania "+day not in estimate:return ""
    return day+"T12:00Z"

def initialize_orderable_google(r,policy_sample):
    # Existing mapping, identity/advertising holds and manual exclusions win.
    # This initialization is Google-only, independent of Heureka/other channels.
    if r.get("google") or not google_backorder_date(r) or r.get("blocked") or not channel_brand(r):return
    if r.get("type") not in ("original","compatible","renovated") or not image_ok(r.get("image","")):return
    sc=r.get("source_control",{})
    if sc.get("manual_channel_exclusion") or sc.get("woo_legacy_exclude_reason"):return
    category={"toner":"356","ink":"356","drum":"5259"}.get(r.get("material"))
    if not category or not policy_sample or not policy_sample.get("google"):return
    paid=(r["type"] in ALT and r["material"] in ("toner","ink") and cents(r["price"])>10 and not sc.get("supplier_identity_changed"))
    label=("ads-set" if sc.get("is_bundle") else "ads-premium" if cents(r["price"])>=25 else "ads-standard") if paid else "organic-only"
    qualifier={"compatible":"Kompatibilný","renovated":"Renovovaný","original":""}[r["type"]]
    title=(qualifier+" "+r["title"]).strip()[:150]
    r["google"]={"id":r["id"],"title":title,"structured_title":"","approved_description":"","image_override":"","additional_images":[],"category":category,"product_type":r["type"]+" > "+r["material"],"condition":r["condition"],"brand":channel_brand(r),"gtin":r["gtin"],"mpn":r["mpn"],"identifier_exists":identifier_status(r),"color":r["color"],"destinations":[] if paid else ["Shopping_ads"],"details":[],"shipping":deepcopy(policy_sample["google"]["shipping"]),"labels":[r["type"],r["material"],label,"oem-other","free-shipping" if cents(r["price"])>=29 else "paid-shipping"]}

def initialize_new_product(r,policy_sample,identifier_absence_confirmed=False):
    """Prepare a fresh product's channel mapping automatically from verified
    master fields. No live campaign enrollment. The production integration
    must establish that an item is newly added (not previously excluded)."""
    if r["blocked"] or not r["material"] or not r["brand"]:
        return r
    if not image_ok(r["image"]) or r["type"] not in ("original","compatible","renovated"):return r
    # Narrow categories only. A generic component is not automatically a consumable.
    category={"toner":"356","ink":"356","drum":"5259"}.get(r["material"])
    if not r["google"] and category and channel_brand(r) and r["availability"]=="in_stock":
        qualifier={"compatible":"Kompatibilný","renovated":"Renovovaný","original":""}[r["type"]]
        title=(qualifier+" "+r["title"]).strip()[:150]
        # Both listing and Google receive values from the same initializer.
        r.setdefault("listing",{"title":listing_title(r,title),"category":category,
                                "product_type":r["type"]+" > "+r["material"]})
        r["google"]={"id":r["id"],"title":title,"structured_title":"","approved_description":"","image_override":"","additional_images":[],"category":category,"product_type":r["type"]+" > "+r["material"],"condition":r["condition"],"brand":r["brand"],"gtin":r["gtin"],"mpn":r["mpn"],"identifier_exists":identifier_status(r),"color":r["color"],"destinations":["Shopping_ads"],"details":[],"shipping":deepcopy(policy_sample["google"]["shipping"]),"labels":[r["type"],r["material"],"organic-only","oem-other","free-shipping" if cents(r["price"])>=29 else "paid-shipping"]}
    # Heureka is INDEPENDENT of Google UPI: match by category and exact name.
    # Only map known toner/ink classes; do not guess component subcategories.
    if not r["heureka"] and r["material"] in ("toner","ink") and (r["type"]!="renovated" or r["material"]=="toner"):
        r["heureka"]={"id":r["id"],"name":r["title"][:200],"category":heureka_category(r),"manufacturer":r["source_control"].get("manufacturer",""),"ean":heureka_ean(r["gtin"]),"delivery_date":"0" if r["availability"]=="in_stock" else "","delivery":deepcopy(policy_sample["heureka"]["delivery"]),"parameters":[{"name":k,"value":v} for k,v in [("Značka",r["brand"]),("Farba",r["color"]),("Výťažnosť",r["capacity"])] if v],"item_type":""}
    return r

def candidate(r,channel):
    # Hold unidentified items in the offline MASTER audit, not outbound previews.
    if r["blocked"] or not r["brand"]:return False
    if channel in ("ai","gpt_full"):return True
    if channel=="gpt_direct":return bool(channel_brand(r) and image_ok(r["image"]) and r["availability"]!="unknown")
    if channel=="google":return bool(r["google"] and (r["availability"]=="in_stock" or google_backorder_date(r)) and image_ok(r["google"]["image_override"] or r["image"]))
    if channel=="heureka":return bool(r["heureka"] and r["availability"]=="in_stock" and image_ok(r["image"]))
    if channel in ("meta","microsoft"):return bool(r["availability"]=="in_stock" and image_ok(r["image"]) and channel_brand(r) and r["material"])
    if channel=="dsa":return bool(r["dsa"] and r["availability"]=="in_stock")
    raise ValueError(channel)

def listing_title(row, title):
    """Preserve the historical qualifier and length of a mapped listing."""
    prefix={"compatible":"Kompatibilný","renovated":"Renovovaný"}.get(row["type"])
    if prefix and not norm(title).startswith(norm(prefix)[:-1]):
        title=prefix+" "+title
    return title[:150]

def default_listing(row):
    # For unmapped components use the original card title without a qualifier.
    return {"title":row["title"][:150],
            "category":{"toner":"356","ink":"356","drum":"5259"}.get(row["material"],""),
            "product_type":row["material"]}

def listing_for(row,channel):
    # No mutable Google mapping or other output is an input to a CSV.
    if channel not in ("meta","microsoft"):
        raise ValueError("Unsupported CSV channel")
    fields=row.get("listing") or default_listing(row)
    patch=row.get("listing_overrides",{}).get(channel,{})
    return {**fields,**patch}

def channel_csv(r,channel):
    fields=listing_for(r,channel)
    title=fields["title"]
    result={"id":r["id"],"title":title[:150],"description":description(r),"link":r["url"],"image_link":r["image"],"availability":"in stock","condition":r["condition"],"price":money(r["regular_price"]),"sale_price":money(r["sale_price"]) if r["sale_price"] else "","brand":channel_brand(r),"gtin":r["gtin"],"mpn":r["mpn"],"google_product_category":fields["category"],"product_type":fields["product_type"]}
    if channel=="microsoft":result["identifier_exists"]={"yes":"TRUE","no":"FALSE","":""}[identifier_status(r)]
    return result

def render(rows,meta,out):
    validate_master(rows);out.mkdir(parents=True,exist_ok=True)
    stats={}
    for channel,filename in [("google","google-test.xml"),("heureka","heureka-test.xml"),("ai","ai-test.xml")]:
        rr=[r for r in rows if candidate(r,channel)];stats[channel]=len(rr)
        root=ET.Element("SHOP" if channel=="heureka" else "rss",{} if channel=="heureka" else {"version":"2.0"})
        if channel=="heureka":parent=root
        else:
            parent=ET.SubElement(root,"channel");add(parent,"title","ToneryMAXIM – testovací feed");add(parent,"link",ORIGIN);add(parent,"description","Offline testovací výstup – nepublikovať");add(parent,"lastBuildDate",meta["generation"])
            if channel=="ai":parent.append(discovery_seller(xml_from(meta["seller_xml"]),meta.get("discovery_benefits")))
        for r in rr:parent.append(create_item(r,channel))
        write_xml(out/filename,root)
    for channel,filename,cols in [("gpt_direct","chatgpt-test.csv",meta["direct_cols"]),("gpt_full","ai-katalog-test.csv",meta["full_cols"])]:
        rr=[row_gpt(r,channel=="gpt_full") for r in rows if candidate(r,channel)];stats[channel]=len(rr)
        if channel=="gpt_full" and meta.get("discovery_benefits"):cols=list(dict.fromkeys([*cols,"maxim_guarantee_version","maxim_guarantee_url","quantity_discount"]))
        csvwrite(out/filename,rr,cols)
    for channel in ("meta","microsoft"):
        rr=[channel_csv(r,channel) for r in rows if candidate(r,channel)];stats[channel]=len(rr)
        cols=["id","title","description","link","image_link","availability","condition","price","sale_price","brand","gtin","mpn","google_product_category","product_type"]
        if channel=="microsoft":cols.append("identifier_exists")
        csvwrite(out/(channel+"-test.csv"),rr,cols)
    rr=[{"Page URL":r["url"],"Custom label":r["dsa"]} for r in rows if candidate(r,"dsa")];stats["dsa"]=len(rr);csvwrite(out/"dsa-test.csv",rr,meta["dsa_cols"])
    return stats

def audit(rows,out):
    flags=[]; counts=Counter(); photos=Counter(); report=[]
    for r in rows:
        issues=[]
        def issue(code,priority):
            issues.append(code);flags.append({"id":r["id"],"sku":r["sku"],"title":r["title"],"type":r["type"],"availability":r["availability"],"issue":code,"priority":priority,"url":r["url"]});counts[code]+=1
        if r["blocked"]:issue(r["blocked"],"P1 – vylúčiť")
        if not r["brand"]:issue("missing_catalog_brand","P1")
        elif not r["verified_brand"]:issue("manufacturer_evidence_missing","P2 – overiť")
        if not r["gtin"]:issue("gtin_not_available_in_source","P2 – overiť, nevymýšľať")
        if r["gtin_raw"] and not r["gtin"]:issue("invalid_gtin","P1")
        if not r["mpn"]:issue("mpn_not_available_in_source","P2 – overiť, nevymýšľať")
        if r["google"] and r["google"]["mpn"] and not r["mpn"]:issue("google_only_mpn_needs_evidence","P2")
        if r["google"] and not r["google"]["brand"]:issue("google_brand_blank","P2")
        if r["google"] and r["google"]["identifier_exists"]=="no":issue("google_identifier_no_review","P2")
        if r["google"] and r["google"]["approved_description"] and r["models"] and not any(m.casefold() in r["google"]["approved_description"].casefold() for m in r["models"]):issue("approved_google_description_missing_exact_model","P2")
        if not r["sku"]:issue("missing_sku","P2")
        if not r["material"]:issue("material_unknown","P2")
        if r["type"] in ALT|{"original"}:
            if not r["oem_references"]:issue("oem_reference_missing","P2")
            if not r["models"]:issue("no_compatibility_models","P2 – overiť podľa typu")
        if r["material"] in ("toner","ink","drum"):
            if not r["capacity"]:issue("capacity_missing","P2")
            if not r["color"] and r["material"]!="drum":issue("color_missing","P2")
        if not r["warranty"]:issue("warranty_missing","P2")
        if r["availability"]=="unknown":issue("availability_unknown","P1")
        if r["availability"]=="in_stock" and not r["dispatch"]:issue("dispatch_unknown","P1")
        photos[r["photo_status"]]+=1
        if r["photo_status"]!="measured_500_plus":issue("image_"+r["photo_status"],"P1" if r["photo_status"] in ("below_500","missing_or_placeholder") else "P3 – overiť")
        if r["google_photo_status"]=="below_500" and r["photo_status"]!="below_500":issue("google_image_below_500","P1")
        if len(r["source_description"])<40:issue("description_short_review","P2")
        for d in r["channel_disagreements"]:issue(d,"P1")
        if r["availability"]=="in_stock" and not r["blocked"] and not r["google"] and image_ok(r["image"]):issue("google_mapping_missing","P2")
        report.append({"id":r["id"],"sku":r["sku"],"title":r["title"],"url":r["url"],"type":r["type"],"material":r["material"],"brand":r["brand"],"verified_brand":r["verified_brand"],"gtin":r["gtin"],"mpn":r["mpn"],"google_mpn":(r["google"] or {}).get("mpn",""),"capacity":r["capacity"],"color":r["color"],"chip":r["chip"],"warranty":r["warranty"],"compatibility_models":len(r["models"]),"availability":r["availability"],"price":r["price"],"photo":r["photo_status"],"image":r["image"],"blocked":r["blocked"],"issues":" | ".join(issues)})
    csvwrite(out/"chyby-podla-produktu.csv",report,list(report[0]));csvwrite(out/"vsetky-zistenia.csv",flags,list(flags[0]))
    return {"issues":dict(counts.most_common()),"image_status":dict(photos),"affected_products":sum(bool(r["issues"]) for r in report)}

def validate_outputs(rows,out,stats):
    checks=[];byurl={r["url"]:r for r in rows};byid={r["id"]:r for r in rows}
    def check(name,condition):
        if not condition:raise AssertionError(name)
        checks.append(name)
    for channel,filename,tag in [("google","google-test.xml",".//item"),("heureka","heureka-test.xml",".//SHOPITEM"),("ai","ai-test.xml",".//item")]:
        rr=ET.parse(out/filename).findall(tag)
        check(channel+" count",len(rr)==stats[channel]);ids=[];missing_models=0
        for x in rr:
            k="URL" if channel=="heureka" else G+"link";r=byurl[f(x,k)]
            ids.append(f(x,"ITEM_ID" if channel=="heureka" else G+"id"))
            assert candidate(r,channel) and not r["blocked"]
            assert cents(f(x,"PRICE_VAT" if channel=="heureka" else G+"price"))==cents(r["price"])
            if channel=="google":
                q=r["google"];assert f(x,G+"id")==q["id"];assert f(x,G+"mpn")==q["mpn"];assert f(x,G+"brand")==q["brand"]
                assert all(f(x,G+f"custom_label_{i}")==q["labels"][i] for i in range(5))
                assert f(x,G+"title")==q["title"] and f(x,G+"structured_title/"+G+"content")==q["structured_title"]
                assert f(x,G+"structured_description/"+G+"content")==q["approved_description"]
                desc=f(x,G+"description") or f(x,G+"structured_description/"+G+"content")
                assert len(desc)<=5000
            elif channel=="ai":
                assert [z.text for z in x.findall(T+"compatible_printer")]==r["models"]
                assert f(x,G+"gtin")==r["gtin"] and f(x,G+"mpn")==r["mpn"]
                desc=f(x,G+"description")
            else:
                assert f(x,"ITEM_ID")==r["heureka"]["id"]
                desc=f(x,"DESCRIPTION")
            assert desc
            if r["models"] and not any(m.casefold() in desc.casefold() for m in r["models"]):missing_models+=1
        check(channel+" unique IDs",len(set(ids))==len(ids))
        check(channel+" exact prices, channel IDs, no forbidden variants",True)
        check(channel+" descriptions and XML parse",True)
        checks.append(channel+" rows without any exact declared model: "+str(missing_models))
    for channel,filename in [("gpt_direct","chatgpt-test.csv"),("gpt_full","ai-katalog-test.csv"),("meta","meta-test.csv"),("microsoft","microsoft-test.csv")]:
        rr,cols=csvread(out/filename);check(channel+" count",len(rr)==stats[channel])
        ids=set()
        for x in rr:
            id_=x.get("item_id") or x["id"];r=byid[id_];assert id_ not in ids;ids.add(id_)
            assert candidate(r,channel)
            current=x.get("price_eur") or x.get("sale_price") or x["price"]
            assert cents(current)==cents(r["price"])
            assert x["description"].strip() and x["title"].strip()
            if channel!="gpt_full":
                assert len(x["title"])<=150 and len(x["description"])<=5000
                assert image_ok(x.get("image_url") or x.get("image_link"))
                assert x["brand"]
            assert x.get("gtin","")==r["gtin"] and x.get("mpn","")==r["mpn"]
            if channel=="gpt_direct":
                assert json.loads(x["target_countries"])==["SK"] and x["seller_name"]=="ToneryMAXIM.sk"
                assert x["availability"]==r["availability"]
        check(channel+" IDs/prices/required fields/identifiers",True)
    rr,_=csvread(out/"dsa-test.csv");check("DSA count",len(rr)==stats["dsa"])
    check("DSA valid URLs/labels",all(candidate(byurl[r["Page URL"]],"dsa") and r["Custom label"] for r in rr))

    r=next(r for r in rows if r["id"]=="43964")
    check("CE285X capacity / chip / versioned warranty",r["capacity"]=="3 000 strán" and r["chip"]=="S čipom" and r["warranty"]==("36 mesiacov" if r.get("maxim_guarantee_version") in {"maxim-36-v1","maxim-36-v2","maxim-36-v3"} else "24 mesiacov"))
    # Future stock/price changes: mutate one master record, not four channels.
    x=deepcopy(r); x["price"]="19.99 EUR";x["regular_price"]="19.99 EUR";x["sale_price"]=""
    for ch in ("google","heureka","ai"):
        z=create_item(x,ch);check("price refresh "+ch,cents(f(z,"PRICE_VAT" if ch=="heureka" else G+"price"))==Decimal("19.99"))
    check("price refresh GPT",row_gpt(x)["price"]=="19.99 EUR")
    x["price"]=x["regular_price"]="30.00 EUR"
    check("shipping recalculated above 29 EUR",f(create_item(x,"google"),G+"shipping/"+G+"price")=="0.00 EUR" and all(f(y,"DELIVERY_PRICE")=="0.00" for y in create_item(x,"heureka").findall("DELIVERY")))
    x["availability"]="backorder"
    x["dispatch"]="";x["delivery_estimate"]="Predpokladané dodanie 3–10 pracovných dní"
    check("undated backorder excluded from Google, stock-only destinations unchanged",not candidate(x,"google") and not candidate(x,"heureka") and not candidate(x,"meta") and not candidate(x,"microsoft"))
    x["dispatch"]="2027-01-11";x["delivery_estimate"]+="; odhad odoslania 2027-01-11"
    check("dated backorder Google only",candidate(x,"google") and f(create_item(x,"google"),G+"availability_date")=="2027-01-11T12:00Z" and not candidate(x,"heureka") and not candidate(x,"meta") and not candidate(x,"microsoft"))
    check("backorder retained for discovery",candidate(x,"gpt_direct") and row_gpt(x)["availability"]=="backorder")
    # A newly imported verified product requires no hand-edit of any channel.
    new=deepcopy(r);new.update({"id":"TEST-NEW","url":ORIGIN+"/produkt/test-new","google":None,"heureka":None,"verified_brand":"TEST-MAKER","mpn":"TEST-MPN","blocked":"","availability":"in_stock"})
    initialize_new_product(new,r)
    check("new verified item automatically mapped; not enrolled in paid ads",candidate(new,"google") and candidate(new,"heureka") and candidate(new,"gpt_direct") and "Shopping_ads" in new["google"]["destinations"])
    for mode in ("without_chip","oem_chip"):
        x["blocked"]=mode;check("all channels blocked "+mode,all(not candidate(x,k) for k in ("google","heureka","ai","gpt_direct","gpt_full","meta","microsoft","dsa")))
    for mode in ("duplicate","invalid_price"):
        bad=[deepcopy(r),deepcopy(r)] if mode=="duplicate" else [{**r,"price":"0.00 EUR"}]
        try:validate_master(bad)
        except ValueError:check("safety guard rejects "+mode,True)
        else:raise AssertionError("guard failed "+mode)
    return checks
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--input",type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--dimensions",type=Path,nargs="*",default=[])
    args=parser.parse_args()
    dims={}
    for path in args.dimensions:
        if path.is_dir(): sources=path.glob("*.json")
        else:sources=[path]
        for p in sources:
            try:
                raw=json.loads(p.read_text())
                for d in (raw if raw and isinstance(raw[0],list) else [raw]):
                    if len(d)>=5:dims[d[0]]=d
            except Exception:continue
    start=time.monotonic()
    rows,meta=bootstrap(args.input,dims)
    validate_master(rows)
    # staged output: no partial version published if validation fails. Refuse
    # to overwrite an existing output. All paths strictly local to this run.
    if args.out.exists():raise FileExistsError(args.out)
    args.out.parent.mkdir(parents=True,exist_ok=True)
    temp=Path(tempfile.mkdtemp(prefix=".feed-stage-",dir=args.out.parent))
    try:
        master=temp/"master.jsonl"
        with master.open("w",encoding="utf-8") as z:
            for r in rows:z.write(json.dumps(r,ensure_ascii=False,separators=(",",":"))+"\n")
        (temp/"master-meta.json").write_text(json.dumps(meta,ensure_ascii=False,indent=2))
        # Rendering deliberately reads from the one master file, never the source
        # channel inputs. A production generator would bootstrap direct from Woo.
        with master.open(encoding="utf-8") as z: rows=[json.loads(line) for line in z]
        stats=render(rows,meta,temp)
        checks=validate_outputs(rows,temp,stats)
        report=audit(rows,temp)
        # Rebuild from identical input and compare hashes: stable deterministic
        # bytes without a newly fetched source or manual per-channel adjustment.
        repeat=temp/"repeat";rerun=render(rows,meta,repeat)
        files=[p.name for p in repeat.iterdir() if p.is_file()]
        assert stats==rerun
        for name in files:assert hashlib.sha256((temp/name).read_bytes()).digest()==hashlib.sha256((repeat/name).read_bytes()).digest(),name
        shutil.rmtree(repeat);checks.append("repeat build: all 8 feed files identical")
        result={"source_counts":meta["source_counts"],"generation":meta["generation"],"output_counts":stats,**report,"checks":checks,"seconds":round(time.monotonic()-start,2)}
        (temp/"report.json").write_text(json.dumps(result,ensure_ascii=False,indent=2))
        os.replace(temp,args.out)
        print(json.dumps(result,ensure_ascii=False,indent=2))
    except BaseException:
        shutil.rmtree(temp,ignore_errors=True)
        raise
if __name__=="__main__":main()
