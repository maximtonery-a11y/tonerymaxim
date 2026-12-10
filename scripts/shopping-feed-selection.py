"""Read the paid selection from the same public RSS feed that Merchant Center imports."""

import json
import sys
import xml.etree.ElementTree as ET
from decimal import Decimal
from urllib.request import urlopen


def selection(xml_data):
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
        if (field('availability') != 'in_stock' or currency != 'EUR' or Decimal(price) <= 10
                or conditions.get(field('custom_label_0')) != field('condition')
                or 'Shopping_ads' in excluded):
            raise ValueError('Paid feed item is outside the agreed selection.')
        products[item_id] = label
    if len(set(products.values())) != 3:
        raise ValueError('The feed does not contain all three paid product groups.')
    return products


if __name__ == '__main__':
    with urlopen('https://www.tonerymaxim.sk/merchant-feed.xml', timeout=30) as response:
        products = selection(response.read())
    with open(sys.argv[1], 'x', encoding='utf-8') as output:
        json.dump(products, output)
