"""Read the paid selection from the same public RSS feed that Merchant Center imports."""

import hashlib
import json
import sys
import xml.etree.ElementTree as ET
from decimal import Decimal
from datetime import datetime
import re
from urllib.request import urlopen


def selection(xml_data, routing=None, all_labels=None, *, include_backorders=False):
    namespace = '{http://base.google.com/ns/1.0}'
    root = ET.fromstring(xml_data)
    products = {}
    seen = set()
    for item in root.findall('./channel/item'):
        def field(name):
            return item.findtext(namespace + name, default='').strip()
        item_id = field('id')
        if not item_id or item_id in seen:
            raise ValueError('Missing or duplicated feed ID.')
        seen.add(item_id)
        label = field('custom_label_2')
        if label == 'organic-only':
            continue
        if label not in ('ads-set', 'ads-premium', 'ads-standard'):
            raise ValueError('Unknown Shopping feed label.')
        price, currency = field('price').split()
        conditions = {'compatible': 'new', 'renovated': 'refurbished'}
        excluded = [node.text for node in item.findall(namespace + 'excluded_destination')]
        availability = field('availability')
        availability_date = field('availability_date')
        dated_backorder = availability == 'backorder' and bool(re.fullmatch(r'\d{4}-\d{2}-\d{2}T12:00Z', availability_date))
        if dated_backorder:
            try: datetime.fromisoformat(availability_date.replace('Z', '+00:00'))
            except ValueError: dated_backorder = False
        if ((availability != 'in_stock' and not dated_backorder) or currency != 'EUR' or Decimal(price) <= 10
                or conditions.get(field('custom_label_0')) != field('condition')
                or 'Shopping_ads' in excluded):
            raise ValueError('Paid feed item is outside the agreed selection.')
        # Search text campaigns retain their existing stock-only scope; Shopping
        # may bid on eligible, correctly dated orderable offers.
        if dated_backorder and not include_backorders:
            continue
        products[item_id] = label
        if routing is not None:
            routing[item_id] = [field(f'custom_label_{i}') for i in range(1, 5)]
        if all_labels is not None:
            labels = [field(f'custom_label_{i}') for i in range(5)]
            if not all(labels):
                raise ValueError(f'Missing paid custom label: {item_id}')
            all_labels[item_id] = labels
    if len(set(products.values())) != 3:
        raise ValueError('The feed does not contain all three paid product groups.')
    return products


if __name__ == '__main__':
    routing = {}
    all_labels = {}
    with urlopen('https://www.tonerymaxim.sk/merchant-feed.xml', timeout=30) as response:
        xml_data = response.read()
    products = selection(xml_data, routing, all_labels,include_backorders=True)
    print(json.dumps({'feedSHA256': hashlib.sha256(xml_data).hexdigest(), 'paidOffers': len(products)}))
    with open(sys.argv[1], 'x', encoding='utf-8') as output:
        json.dump(products, output)

    with open(sys.argv[1] + '.routing.json', 'x', encoding='utf-8') as output:
        json.dump(routing, output)

    with open(sys.argv[1] + '.all-labels.json', 'x', encoding='utf-8') as output:
        json.dump(all_labels, output)
