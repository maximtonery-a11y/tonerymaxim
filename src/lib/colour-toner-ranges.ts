import type { TmProduct } from './tm-products-cache.ts';

// Woo identities only. Order is black, cyan, magenta, yellow (HP 2 is yellow).
// These are cartridge references for compatibility, never GTIN or manufacturer IDs.
export type Range = {
  family: string; brand: string; series: string; setId: number; sku: string;
  parts: [number, string, string][];
};
export const ranges: Range[] = [
  { family: 'Canon CRG-075', brand: 'Canon', series: 'CRG-075', setId: 52853, sku: 'SET-CAN-CRG-075-KOM-4PK',
    parts: [[44142, '14068', 'CRG-075BK'], [44143, '14069', 'CRG-075C'], [44144, '14070', 'CRG-075M'], [44145, '14071', 'CRG-075Y']] },
  { family: 'Canon CRG-075', brand: 'Canon', series: 'CRG-075H', setId: 52854, sku: 'SET-CAN-CRG-075H-KOM-4PK',
    parts: [[44146, '14072', 'CRG-075HBK'], [44147, '14073', 'CRG-075HC'], [44148, '14074', 'CRG-075HM'], [44149, '14075', 'CRG-075HY']] },
  { family: 'HP 219A', brand: 'HP', series: '219A', setId: 52661, sku: 'SET-HP-219A-KOM-CIP',
    parts: [[37708, '13319', 'W2190A'], [37709, '13320', 'W2191A'], [37711, '13322', 'W2193A'], [37710, '13321', 'W2192A']] },
  { family: 'HP 219A', brand: 'HP', series: '219X', setId: 52662, sku: 'SET-HP-219X-KOM-CIP',
    parts: [[37718, '13314', 'W2190X'], [37719, '13315', 'W2191X'], [37721, '13317', 'W2193X'], [37720, '13316', 'W2192X']] },
  { family: 'Canon CRG-069', brand: 'Canon', series: 'CRG-069', setId: 52851, sku: 'SET-CAN-CRG-069-KOM-4PK',
    parts: [[37547, '14044', 'CRG-069BK'], [37548, '14045', 'CRG-069C'], [37549, '14046', 'CRG-069M'], [37550, '14047', 'CRG-069Y']] },
  { family: 'Canon CRG-069', brand: 'Canon', series: 'CRG-069H', setId: 52852, sku: 'SET-CAN-CRG-069H-KOM-4PK',
    parts: [[37551, '14040', 'CRG-069HBK'], [37552, '14041', 'CRG-069HC'], [37553, '14042', 'CRG-069HM'], [37554, '14043', 'CRG-069HY']] },
  { family: 'Brother TN-248XL', brand: 'Brother', series: 'TN-248XL', setId: 51893, sku: 'SET-BRO-TN-248XL-KOM',
    parts: [[37517, '15101', 'TN-248XLBK'], [37518, '15102', 'TN-248XLC'], [37519, '15103', 'TN-248XLM'], [37520, '15104', 'TN-248XLY']] },
  { family: 'Brother TN-423', brand: 'Brother', series: 'TN-423', setId: 51897, sku: 'SET-BRO-TN-423-KOM',
    parts: [[37510, '15042', 'TN-423BK'], [37511, '15043', 'TN-423C'], [37512, '15044', 'TN-423M'], [37513, '15045', 'TN-423Y']] },
  { family: 'Canon CRG-067', brand: 'Canon', series: 'CRG-067', setId: 52847, sku: 'SET-CAN-CRG-067-KOM-4PK',
    parts: [[37538, '14049', 'CRG-067BK'], [37539, '14050', 'CRG-067C'], [37540, '14051', 'CRG-067M'], [37541, '14052', 'CRG-067Y']] },
  { family: 'Canon CRG-067', brand: 'Canon', series: 'CRG-067H', setId: 52849, sku: 'SET-CAN-CRG-067H-KOM-4PK',
    parts: [[37534, '14053', 'CRG-067HBK'], [37535, '14054', 'CRG-067HC'], [37536, '14055', 'CRG-067HM'], [37537, '14056', 'CRG-067HY']] },
  { family: 'Canon CRG-064H', brand: 'Canon', series: 'CRG-064H', setId: 52845, sku: 'SET-CAN-CRG-064H-KOM-4PK',
    parts: [[39942, '14060', 'CRG-064HBK'], [37555, '14061', 'CRG-064HC'], [39943, '14062', 'CRG-064HM'], [39944, '14063', 'CRG-064HY']] },
];

const byId = new Map<number, Range>();
for (const range of ranges) {
  byId.set(range.setId, range);
  for (const [id] of range.parts) byId.set(id, range);
}
const colours = ['Čierna', 'Azúrová', 'Purpurová', 'Žltá'];
export function rangeFor(p: TmProduct) {
  const id = Number(p.id);
  const range = byId.get(id);
  if (!range || p.product_type_key !== 'compatible') return;
  const [brand, ref] = String(p.name || '').toUpperCase().split(/\s+/);
  if (brand !== range.brand.toUpperCase() || !/\b(?:toner(?:ov)?|sada)\b/i.test(p.name)) return;
  if (id === range.setId) {
    if (p.sku === range.sku && ref === range.series && p.color === 'CMYK' && /\bsada\b/i.test(p.name)) return range;
    return;
  }
  const pos = range.parts.findIndex(([partId]) => id === partId);
  const [, sku, code] = range.parts[pos];
  if (String(p.sku) === sku && p.color === colours[pos] &&
      (ref === code || (ref === range.series && range.brand === 'Canon'))) return range;
}

// Three verified sets use a family reference in place of four colour codes.
// Require the exact declaration, including all four numeric aliases on CRG-064H.
export function verifiedSetCodes(p: TmProduct, codes: string[]) {
  const range = rangeFor(p);
  if (!range || Number(p.id) !== range.setId) return;
  const allowed = range.setId === 52845 ? [range.series, '4938C001', '4936C001', '4934C001', '4932C001']
    : [51893, 51897].includes(range.setId) ? [range.series] : [];
  const declared = new Set(codes.flatMap(c => c.toUpperCase().split(/[,;|\s]+/)).filter(Boolean));
  if (allowed.length && declared.size === allowed.length && allowed.every(c => declared.has(c)))
    return range.parts.map(part => part[2]);
}
