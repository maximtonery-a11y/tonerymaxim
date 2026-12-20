"""Build exact Search terms from the SK feed, including reviewed Search-only offers."""
from decimal import Decimal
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


def leading_reference(item, brand, title):
    """Recover the former Search reference when the title puts it before the brand."""
    formats = {
        'OKI': r'\d{8}',
        'Ricoh': r'\d{6}',
        'Konica Minolta': r'\d{7}',
        'Canon': r'C-EXV \d+',
        'Lexmark': r'\d{3}',
        'Xerox': r'(?:Phaser|WorkCentre) \d{4}(?: / (?:WorkCentre )?\d{4})*',
    }
    if brand not in formats:
        return None
    match = re.match(r'^(?:Kompatibiln[ýáé]|Renovovan[ýáé]) (' + formats[brand] +
                     r') pre ' + re.escape(brand) + r' – ', title)
    if not match:
        return None

    reference = match[1]
    description = item.findtext(G + 'description', '')
    if brand == 'Xerox':
        # Preserve the first model used by the legacy brand-first titles.
        model = reference.split()[1]
        if re.search(r'\bXerox (?:Phaser|WorkCentre) ' + model + r'(?:[A-Z]+)?\b', description):
            return model
    elif re.search(r'\b' + re.escape(brand + ' ' + reference) + r'\b', description):
        return reference
    elif brand == 'OKI' and re.search(r'\btoner ' + reference + r' pre OKI\b', description):
        return reference
    return None


def candidates(item, brand, title, kind, is_set, refurbished, color):
    def clean(value):
        return ' '.join(re.findall(r'[^\W_]+', value.lower(), re.UNICODE))

    color = clean(color)
    part = next((d.findtext(G + 'attribute_value', '') for d in item.findall(G + 'product_detail')
                 if d.findtext(G + 'attribute_name') == 'OEM kód náplne'), '')
    # The number in parentheses is often the cartridge part number for OKI or Xerox.
    codes = re.findall(r'\(\s*(\w*[0-9]\w{3,})\s*\)', title)
    if part:
        codes.append(part)
    if not codes:
        tail = BRANDS.split(title, maxsplit=1)[-1]
        codes += re.findall(r'\b(?:C-EXV\s+\d+|[\w-]*\d[\w-]*)\b', tail, re.I)[:1]
        if kind == 'toner' and (not codes or re.fullmatch(r'\d{1,2}', codes[0])):
            reference = leading_reference(item, brand, title)
            if reference:
                codes.append(reference)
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


def search_only_drum(item):
    # This item stays excluded from Shopping. Never import other organic-only offers.
    def field(name):
        return item.findtext(G + name, '').strip()

    expected = {
        'id': '37507', 'custom_label_0': 'compatible', 'custom_label_1': 'drum',
        'custom_label_2': 'organic-only',
        'availability': 'in_stock', 'condition': 'new', 'color': 'Čierna',
        'link': 'https://www.tonerymaxim.sk/produkt/brother-dr-2300-cierny-kompatibilny-opticky-valec',
    }
    if any(field(k) != v for k, v in expected.items()):
        return
    label = field('custom_label_3')
    if label == 'oem-organic':
        references = [d.findtext(G + 'attribute_value') for d in item.findall(G + 'product_detail')
                      if d.findtext(G + 'attribute_name') == 'OEM kód náplne']
        if references != ['DR-2300'] or not field('title').startswith('Brother DR-2300 '):
            return
    elif label != 'oem-dr2300':
        return
    if not re.fullmatch(r'\d+(?:\.\d{1,2})? EUR', field('price')) or Decimal(field('price')[:-4]) <= 10:
        return
    if not all(t in field('description') for t in ('Brother DR-2300', '12 000 strán', 'Brother DCP-L2500D', 'Brother HL-L2300D')):
        return
    return dict(id='37507', url=field('link'), brand='Brother', kind='drum', isSet=False,
                refurbished=False, color='Čierna', terms=['optický valec brother dr 2300'])


def catalog(xml):
    paid = shopping.selection(xml)
    rows = []
    for item in ET.fromstring(xml).findall('./channel/item'):
        identifier = item.findtext(G + 'id')
        if identifier not in paid:
            if identifier == '37507' and (drum := search_only_drum(item)):
                rows.append(drum)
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
        color = item.findtext(G + 'color', '')
        # A cached feed may still label a whole pack with the black cartridge's colour.
        if is_set and kind == 'ink' and not refurbished and color.strip().lower() == 'čierna':
            pack_color = re.search(r'(?<!\S)(CMYK|[2-9]-farebná)(?!\S)', title)
            if pack_color:
                color = pack_color.group(1)
        terms = candidates(item, brand, title, kind, is_set, refurbished, color)
        rows.append(dict(id=identifier, url=url, brand=brand, kind=kind, isSet=is_set,
                         refurbished=refurbished, color=color, terms=terms))
        if identifier in ('37635', '37650'):
            description = item.findtext(G + 'description', '')
            pages = re.search(r'Kapacita (1 600|5 000) strán', description)
            rows[-1]['reviewedYield'] = pages.group(1) if pages else ''
            rows[-1]['reviewedModels'] = re.findall(r'HP LaserJet Pro (?:MFP )?(M102[aw]|M130(?:a|fn|fw|nw))\b', description)
    if len({r['url'] for r in rows}) != len(rows):
        raise ValueError('Duplicate product destination in paid feed.')
    return dict(feedCount=len(paid) + sum(r['kind'] == 'drum' for r in rows), products=sorted(rows, key=lambda x: x['id']))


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
