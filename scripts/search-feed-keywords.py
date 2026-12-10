"""Build exact Search terms and their product destinations from the paid SK feed."""
import argparse
import importlib.util
import json
import re
from pathlib import Path
from urllib.request import urlopen
import xml.etree.ElementTree as ET

spec = importlib.util.spec_from_file_location('shopping', Path(__file__).with_name('shopping-feed-selection.py'))
shopping = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shopping)
G = '{http://base.google.com/ns/1.0}'
BRANDS = re.compile(r'\b(Brother|Canon|Epson|HP|Konica Minolta|Dell|Kyocera|Lexmark|Samsung|Xerox|OKI|Ricoh|Pantum|IBM)\b', re.I)
PRODUCT = re.compile(r'https://www\.tonerymaxim\.sk/produkt/[a-zA-Z0-9%-]+/?$')


def candidates(item, brand, title, kind, is_set, refurbished):
    def clean(value):
        return ' '.join(re.findall(r'[^\W_]+', value.lower(), re.UNICODE))

    color = clean(item.findtext(G + 'color', ''))
    part = next((d.findtext(G + 'attribute_value', '') for d in item.findall(G + 'product_detail')
                 if d.findtext(G + 'attribute_name') == 'OEM kód náplne'), '')
    # The number in parentheses is often the cartridge part number for OKI or Xerox.
    codes = re.findall(r'\(\s*(\w*[0-9]\w{3,})\s*\)', title)
    if part:
        codes.append(part)
    if not codes:
        tail = BRANDS.split(title, maxsplit=1)[-1]
        codes += re.findall(r'\b(?:C-EXV\s+\d+|[\w-]*\d[\w-]*)\b', tail, re.I)[:1]
    if 'universal ink' in title.lower():
        codes = ['universal ink']
    noun = 'sada' if is_set else ('toner' if kind == 'toner' else 'náplň')
    if noun == 'toner':
        qualifier = 'renovovaný' if refurbished else 'kompatibilný'
        color = {'čierna': 'čierny', 'azúrová': 'azúrový', 'žltá': 'žltý',
                 'purpurová': 'purpurový', 'sivá': 'sivý', 'farebná': 'farebný',
                 'trojfarebná': 'trojfarebný'}.get(color, color)
    else:
        qualifier = 'renovovaná' if refurbished else 'kompatibilná'
    forms = []
    for code in codes:
        model = clean(code)
        if not model or (model.isdigit() and len(model) < 3):
            continue
        base = f'{brand} {model}'
        specific = ' '.join([noun, base])
        # Do not let a single-colour lookup land on a multipack.
        if not is_set:
            if not refurbished:
                forms.append(base)
            forms.append(f'{color} {specific}')
        forms += [specific, f'{color} {specific}', f'{qualifier} {specific} {color}']
        if 'premium' in title.lower():
            forms.append(f'{specific} {color} premium')
        if 'patent free' in title.lower():
            forms.append(f'{specific} {color} patent free')
        if 'hatona' in title.lower():
            forms.append(f'{specific} hatona')
        if 'oem čip' in title.lower():
            forms.append(f'{specific} s oem čipom')
        if 'čip' in title.lower():
            chip = 'bez čipu' if 'bez čip' in title.lower() else 's čipom' if 's čip' in title.lower() else ''
            if chip:
                forms.append(f'{specific} {color} {chip}')
    return list(dict.fromkeys(t for x in forms if (t := clean(x)) and len(t) <= 80 and len(t.split()) <= 10))


def catalog(xml):
    paid = shopping.selection(xml)
    rows = []
    for item in ET.fromstring(xml).findall('./channel/item'):
        identifier = item.findtext(G + 'id')
        if identifier not in paid:
            continue
        title = item.findtext(G + 'title') or item.findtext('title') or item.findtext(G + 'structured_title/' + G + 'content', '')
        url = item.findtext(G + 'link') or item.findtext('link', '')
        if not PRODUCT.fullmatch(url):
            raise ValueError(f'Unexpected product URL for {identifier}.')
        match = BRANDS.search(title)
        if not match:
            continue
        brand = match.group()
        kind = item.findtext(G + 'custom_label_1', '')
        if kind not in ('ink', 'toner'):
            continue
        is_set = paid[identifier] == 'ads-set'
        refurbished = item.findtext(G + 'custom_label_0') == 'renovated'
        terms = candidates(item, brand, title, kind, is_set, refurbished)
        rows.append(dict(id=identifier, url=url, brand=brand, kind=kind, isSet=is_set,
                         refurbished=refurbished, color=item.findtext(G + 'color', ''), terms=terms))
    if len({r['url'] for r in rows}) != len(rows):
        raise ValueError('Duplicate product destination in paid feed.')
    return dict(feedCount=len(paid), products=sorted(rows, key=lambda x: x['id']))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output')
    parser.add_argument('--fixture')
    args = parser.parse_args()
    if args.fixture:
        xml = Path(args.fixture).read_bytes()
    else:
        with urlopen('https://www.tonerymaxim.sk/merchant-feed.xml', timeout=45) as response:
            xml = response.read()
    manifest = catalog(xml)
    with open(args.output, 'x', encoding='utf-8') as file:
        json.dump(manifest, file, ensure_ascii=False)
