import runpy
import unittest
from pathlib import Path
from xml.etree import ElementTree as ET


search = runpy.run_path(str(Path(__file__).with_name('search-feed-keywords.py')))
G = search['G']


def element(**fields):
    item = ET.Element('item')
    for key, value in fields.items():
        ET.SubElement(item, G + key).text = value
    return item


def add_reference(item, code):
    item.append(element(attribute_name='OEM kód náplne', attribute_value=code))
    item[-1].tag = G + 'product_detail'


class SearchReferences(unittest.TestCase):
    def test_numeric_code_in_either_order_and_with_structured_detail(self):
        item = element(description='OKI 46508712 čierny kompatibilný toner')
        title = 'Kompatibilný 46508712 pre OKI – čierny toner'

        def terms(name):
            return search['candidates'](item, 'OKI', name, 'toner', False, False, 'Čierna')

        previous = terms('OKI 46508712 čierny kompatibilný toner')
        self.assertIn('oki 46508712', previous)
        self.assertEqual(terms(title), previous)
        self.assertEqual(terms(title.replace('46508712', '46508713')), [])
        self.assertEqual(terms('Kompatibilný 46508712 pre Ricoh – čierny toner'), [])
        self.assertEqual(terms('Kompatibilný 1200 pre OKI – čierny toner'), [])
        add_reference(item, '46508712')
        self.assertEqual(terms(title), previous)

    def test_verified_brands_and_set_size(self):
        for brand, code in [('Ricoh', '407166'), ('Konica Minolta', '4152613'),
                            ('Canon', 'C-EXV 40'), ('Lexmark', '802')]:
            with self.subTest(brand=brand):
                title = f'Renovovaný {code} pre {brand} – toner čierny'
                item = element(description=f'Toner {brand} {code} čierny')
                self.assertEqual(search['leading_reference'](item, brand, title), code)
        item = element(description='Xerox Phaser 6510 / WorkCentre 6515 CMYK')
        title = 'Kompatibilné Phaser 6510 / WorkCentre 6515 pre Xerox – sada tonerov (4 ks)'
        terms = search['candidates'](item, 'Xerox', title, 'toner', True, False, 'CMYK')
        self.assertIn('sada xerox 6510', terms)
        self.assertTrue(all('sada' in t and 'xerox 4' not in t for t in terms))

    def test_organic_label_does_not_open_other_drum_routes(self):
        item = element(id='37507', title='Brother DR-2300 kompatibilný optický valec',
                       description='Brother DR-2300 12 000 strán Brother DCP-L2500D Brother HL-L2300D',
                       custom_label_0='compatible', custom_label_1='drum',
                       custom_label_2='organic-only', custom_label_3='oem-dr2300',
                       availability='in_stock', condition='new', color='Čierna', price='14.25 EUR',
                       link='https://www.tonerymaxim.sk/produkt/brother-dr-2300-cierny-kompatibilny-opticky-valec')
        drum = search['search_only_drum']
        expected = drum(item)
        self.assertEqual(expected['id'], '37507')
        item.find(G + 'custom_label_3').text = 'oem-organic'
        self.assertIsNone(drum(item))
        add_reference(item, 'DR-2300')
        self.assertEqual(drum(item), expected)
        for field, value in [('id', '37508'), ('custom_label_2', 'ads-standard'),
                             ('title', 'Brother DR-2305 optický valec'), ('price', '9.99 EUR')]:
            node = item.find(G + field)
            original = node.text
            node.text = value
            self.assertIsNone(drum(item))
            node.text = original
        add_reference(item, 'DR-2305')
        self.assertIsNone(drum(item))
