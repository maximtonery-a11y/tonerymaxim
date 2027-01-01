#!/usr/bin/env python3
"""Build a test-only catalog cache from an actual public ToneryMAXIM AI XML snapshot.

No Woo credentials, customer data or writes to the live shop. Use only in CI
with a temporary TM_CACHE_DIR; the XML source is not the private Woo export.
"""
import argparse
import email.utils
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET

def build(source: Path, output: Path):
    raw = source.read_bytes()
    root = ET.fromstring(raw)
    channel = root.find("channel")
    if channel is None:
        raise ValueError("Invalid public catalog XML")
    ns = {"g": "http://base.google.com/ns/1.0", "tm": "https://www.tonerymaxim.sk/ns/product-feed/1.0"}
    rows = []
    ids = set()
    missing_images = []
    for item in channel.findall("item"):
        def get(name):
            return item.findtext(name, default="", namespaces=ns)
        id_ = int(get("g:id"))
        link = urlsplit(get("link") or get("g:link"))
        if id_ in ids or link.hostname != "www.tonerymaxim.sk" or not link.path.startswith("/produkt/"):
            raise ValueError(f"Duplicate ID or invalid link: {id_}")
        ids.add(id_)
        price = get("g:price")
        amount, currency = price.split()
        if currency != "EUR" or float(amount) <= 0:
            raise ValueError(f"Invalid price: {id_}")
        models = [m.text or "" for m in item.findall("tm:compatible_printer", ns)]
        image = get("g:image_link").strip()
        if not image:
            missing_images.append(id_)
        row = {
            "id": id_, "sku": get("tm:sku"), "name": get("title") or get("g:title"),
            "slug": link.path.rstrip("/").rsplit("/", 1)[-1],
            "price": amount, "regular_price": (get("tm:regular_price") or price).split()[0],
            "sale_price": get("tm:sale_price").split()[0] if get("tm:sale_price") else "",
            "description": get("description") or get("g:description"),
            "image": image, "images": ([image] if image else []) + [e.text for e in item.findall("g:additional_image_link", ns) if e.text],
            "stock_status": get("tm:stock_status"), "stock_quantity": int(get("tm:stock_quantity")) if get("tm:stock_quantity") else None,
            "product_type_key": get("tm:product_type"), "product_type_label": get("tm:product_type_label"),
            "product_brand": get("tm:printer_brand") or get("tm:brand"),
            "cartridge_brand": get("tm:brand"), "color": get("tm:color"),
            "capacity": get("tm:capacity"), "warranty": get("tm:warranty"),
            "compatible_printers": models, "oem_codes": get("tm:oem_codes"),
            "gtin": get("g:gtin"), "mpn": get("g:mpn"),
            "chip": get("tm:chip"), "catalog_chip_evidence": {"value": get("tm:chip"), "limitation": get("tm:chip_limitation")},
        }
        rows.append(row)
    if not rows:
        raise ValueError("Empty catalog fixture")
    if len(rows) < 7000:
        print(f"WARNING: public catalog has {len(rows)} rows; continuing with actual data")
    if missing_images:
        print(f"WARNING: {len(missing_images)} products without primary images; retained IDs: {missing_images[:25]}")
    generated = email.utils.parsedate_to_datetime(channel.findtext("lastBuildDate")).isoformat()
    result = {"ok": True, "version": 4, "generated_at": generated, "total": len(rows), "products": rows}
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(f"CI public catalog: {len(rows)} rows; generated {generated}; XML SHA256 {hashlib.sha256(raw).hexdigest()}")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.source, args.output)
