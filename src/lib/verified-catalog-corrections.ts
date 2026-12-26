import type { TmProduct } from "./tm-products-cache.ts";

// Audited 20 Dec 2026. Manufacturer's exact retail references, not compatible
// printer codes or a single cartridge code reused for a multipack. Supplier SKU
// and unchanged catalogue name guard against future import identity changes.
// Source register: docs/updates/google-audit-recovery-2026-12-20.md.
// CRG-075/075H: audited 21 Dec 2026 against exact Canon retail codes and catalogue OEM attributes.
export const VERIFIED_CANON_PACKAGE_MPNS: Readonly<Record<string, { sku: string; name: string; mpn: string }>> = Object.freeze({
  "36908": {
    "sku": "020779",
    "name": "Canon CLI-551BK čierna originálna atramentová náplň",
    "mpn": "6508B001"
  },
  "36909": {
    "sku": "020782",
    "name": "Canon CLI-551BK XL čierna originálna atramentová náplň",
    "mpn": "6443B001"
  },
  "36912": {
    "sku": "020786",
    "name": "Canon CLI-551C azúrová originálna atramentová náplň",
    "mpn": "6509B001"
  },
  "36913": {
    "sku": "020787",
    "name": "Canon CLI-551C XL azúrová originálna atramentová náplň",
    "mpn": "6444B001"
  },
  "36914": {
    "sku": "020788",
    "name": "Canon CLI-551M purpurová originálna atramentová náplň",
    "mpn": "6510B001"
  },
  "36915": {
    "sku": "020789",
    "name": "Canon CLI-551M XL purpurová originálna atramentová náplň",
    "mpn": "6445B001"
  },
  "36916": {
    "sku": "020790",
    "name": "Canon CLI-551Y žltá originálna atramentová náplň",
    "mpn": "6511B001"
  },
  "36917": {
    "sku": "020791",
    "name": "Canon CLI-551Y XL žltá originálna atramentová náplň",
    "mpn": "6446B001"
  },
  "36910": {
    "sku": "020784",
    "name": "Canon CLI-551GY sivá originálna atramentová náplň",
    "mpn": "6512B001"
  },
  "36911": {
    "sku": "020785",
    "name": "Canon CLI-551GY XL sivá originálna atramentová náplň",
    "mpn": "6447B001"
  },
  "36906": {
    "sku": "020776",
    "name": "Canon PGI-550PGBK čierna originálna atramentová náplň",
    "mpn": "6496B001"
  },
  "36907": {
    "sku": "020777",
    "name": "Canon PGI-550PGBK XL čierna originálna atramentová náplň",
    "mpn": "6431B001"
  },
  "37083": {
    "sku": "039543",
    "name": "Canon CLI-581BK čierna originálna atramentová náplň",
    "mpn": "2106C001"
  },
  "37088": {
    "sku": "039550",
    "name": "Canon CLI-581BK XL čierna originálna atramentová náplň",
    "mpn": "2052C001"
  },
  "37104": {
    "sku": "039557",
    "name": "Canon CLI-581BK XXL čierna originálna atramentová náplň",
    "mpn": "1998C001"
  },
  "37084": {
    "sku": "039544",
    "name": "Canon CLI-581C azúrová originálna atramentová náplň",
    "mpn": "2103C001"
  },
  "37089": {
    "sku": "039551",
    "name": "Canon CLI-581C XL azúrová originálna atramentová náplň",
    "mpn": "2049C001"
  },
  "37100": {
    "sku": "039558",
    "name": "Canon CLI-581C XXL azúrová originálna atramentová náplň",
    "mpn": "1995C001"
  },
  "37085": {
    "sku": "039545",
    "name": "Canon CLI-581M purpurová originálna atramentová náplň",
    "mpn": "2104C001"
  },
  "37090": {
    "sku": "039552",
    "name": "Canon CLI-581M XL purpurová originálna atramentová náplň",
    "mpn": "2050C001"
  },
  "37105": {
    "sku": "039559",
    "name": "Canon CLI-581M XXL purpurová originálna atramentová náplň",
    "mpn": "1996C001"
  },
  "37086": {
    "sku": "039546",
    "name": "Canon CLI-581PB foto modrá originálna atramentová náplň",
    "mpn": "2107C001"
  },
  "37091": {
    "sku": "039553",
    "name": "Canon CLI-581PB XL foto modrá originálna atramentová náplň",
    "mpn": "2053C001"
  },
  "37101": {
    "sku": "039560",
    "name": "Canon CLI-581PB XXL foto modrá originálna atramentová náplň",
    "mpn": "1999C001"
  },
  "37087": {
    "sku": "039547",
    "name": "Canon CLI-581Y žltá originálna atramentová náplň",
    "mpn": "2105C001"
  },
  "37092": {
    "sku": "039554",
    "name": "Canon CLI-581Y XL žltá originálna atramentová náplň",
    "mpn": "2051C001"
  },
  "37102": {
    "sku": "039561",
    "name": "Canon CLI-581Y XXL žltá originálna atramentová náplň",
    "mpn": "1997C001"
  },
  "37093": {
    "sku": "039548",
    "name": "Canon PGI-580PGBK čierna originálna atramentová náplň",
    "mpn": "2078C001"
  },
  "37094": {
    "sku": "039555",
    "name": "Canon PGI-580PGBK XL čierna originálna atramentová náplň",
    "mpn": "2024C001"
  },
  "37081": {
    "sku": "039556",
    "name": "Canon PGI-580PGBK XXL čierna originálna atramentová náplň",
    "mpn": "1970C001"
  },
  "40068": {
    "sku": "010112",
    "name": "Canon CRG-718BK čierny originálny toner",
    "mpn": "2662B002"
  },
  "40038": {
    "sku": "017941",
    "name": "Canon CRG-718BK čierny originálny toner Twin Pack (2 ks)",
    "mpn": "2662B005"
  },
  "37119": {
    "sku": "055307",
    "name": "Canon PG-560XL/CL-561XL BK+CMY originálna sada náplní (2 ks) + GP-501",
    "mpn": "3712C008"
  },
  "54551": {
    "sku": "055266",
    "name": "Canon PG-560XL/CL-561XL BK+CMY originálna sada náplní (3 ks)",
    "mpn": "3712C009"
  },
  "37007": {
    "sku": "030319",
    "name": "Canon PGI-2500XLBK čierna originálna atramentová náplň",
    "mpn": "9254B001"
  },
  "36996": {
    "sku": "032670",
    "name": "Canon PGI-570XLPGBK čierna originálna atramentová náplň",
    "mpn": "0318C001"
  },
  "44166": {"sku":"058403","name":"Canon CRG-075 čierny originálny toner","mpn":"6365C002"},
  "44167": {"sku":"058404","name":"Canon CRG-075 azúrový originálny toner","mpn":"6364C002"},
  "44168": {"sku":"058405","name":"Canon CRG-075 purpurový originálny toner","mpn":"6363C002"},
  "44169": {"sku":"058406","name":"Canon CRG-075 žltý originálny toner","mpn":"6362C002"},
  "44170": {"sku":"058407","name":"Canon CRG-075H čierny originálny toner","mpn":"6369C002"},
  "44171": {"sku":"058408","name":"Canon CRG-075H azúrový originálny toner","mpn":"6368C002"},
  "44172": {"sku":"058409","name":"Canon CRG-075H purpurový originálny toner","mpn":"6367C002"},
  "44173": {"sku":"058410","name":"Canon CRG-075H žltý originálny toner","mpn":"6366C002"}
});

// Multiple Canon retail package codes exist for these exact descriptions.
// Never infer a package reference from the single-cartridge name.
const UNVERIFIED_CANON_PACKAGES: Readonly<Record<string, { sku: string; name: string }>> = Object.freeze({
  "37176": {
    "sku": "055299",
    "name": "Canon CLI-551 CMYK originálne atramentové náplne (4 ks)"
  },
  "37181": {
    "sku": "055275",
    "name": "Canon PGI-2500XLBK čierne originálne atramentové náplne (2 ks)"
  },
  "37118": {
    "sku": "055301",
    "name": "Canon PGI-550PGBK XL čierne originálne atramentové náplne (2 ks)"
  },
  "37127": {
    "sku": "055298",
    "name": "Canon PGI-570XLPGBK čierny originálny multipack (2 ks)"
  }
});
export function requiresExactCanonPackageMpn(product: TmProduct): boolean {
  const item = UNVERIFIED_CANON_PACKAGES[String(product.id || "")];
  return Boolean(item && product.product_type_key === "original" &&
    String(product.sku || "") === item.sku && sameName(product.name, item.name) &&
    /^canon$/i.test(String(product.product_brand || "")));
}

// Exact photos from the authorised supplier's ABIX export (Eurodata originals).
// Native files, no enlargement, generated content, watermark or dark framing.
export const VERIFIED_OKI_PHOTOS: Readonly<Record<string, { sku: string; name: string; old: string; image: string }>> = Object.freeze({
  "38385": {
    "sku": "031669",
    "name": "OKI 44844472 čierny originálny optický valec",
    "old": "https://www.coloriq.store/wp-content/uploads/2026/12/oki-44844472-original.jpg",
    "image": "https://www.tonerymaxim.sk/images/catalog-corrections/oki-44844472-verified.jpg"
  },
  "38386": {
    "sku": "031670",
    "name": "OKI 44844471 azúrový originálny optický valec",
    "old": "https://www.coloriq.store/wp-content/uploads/2026/12/oki-44844471-original.jpg",
    "image": "https://www.tonerymaxim.sk/images/catalog-corrections/oki-44844471-verified.jpg"
  },
  "38387": {
    "sku": "031671",
    "name": "OKI 44844470 purpurový originálny optický valec",
    "old": "https://www.coloriq.store/wp-content/uploads/2026/12/oki-44844470-original.jpg",
    "image": "https://www.tonerymaxim.sk/images/catalog-corrections/oki-44844470-verified.jpg"
  },
  "38388": {
    "sku": "031672",
    "name": "OKI 44844469 žltý originálny optický valec",
    "old": "https://www.coloriq.store/wp-content/uploads/2026/12/oki-44844469-original.jpg",
    "image": "https://www.tonerymaxim.sk/images/catalog-corrections/oki-44844469-verified.jpg"
  }
});

// Source: Eurodata's exact manufacturer, part number, EAN and supplier SKU:
// https://www.eurodata.sk/valec-oki-mc853-mc873-mc883-black_d35159.html
// https://www.eurodata.sk/valec-oki-mc853-mc873-mc883-cyan_d35160.html
// https://www.eurodata.sk/valec-oki-mc853-mc873-mc883-magenta_d35161.html
// https://www.eurodata.sk/valec-oki-mc853-mc873-mc883-yellow_d35162.html
// Identity is guarded by the matching ID/SKU/name/original/OKI photo record above.
export const VERIFIED_OKI_IDENTIFIERS: Readonly<Record<string, { mpn: string; gtin: string }>> = Object.freeze({
  "38385": { mpn: "44844472", gtin: "5031713064039" },
  "38386": { mpn: "44844471", gtin: "5031713064022" },
  "38387": { mpn: "44844470", gtin: "5031713064015" },
  "38388": { mpn: "44844469", gtin: "5031713064008" },
});

function sameName(left: unknown, right: string): boolean {
  const normalize = (v: unknown) => String(v || "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("sk");
  return normalize(left) === normalize(right);
}

/** Public cache correction only. New supplier facts are not overwritten. */
export function applyVerifiedCatalogCorrections(product: TmProduct): TmProduct {
  if (product.product_type_key !== "original") return product;
  const id = String(product.id || ""), sku = String(product.sku || "");
  const canon = VERIFIED_CANON_PACKAGE_MPNS[id];
  if (canon && sku === canon.sku && sameName(product.name, canon.name) && /^canon$/i.test(String(product.product_brand || "")) && !String(product.mpn || "").trim()) {
    return { ...product, mpn: canon.mpn };
  }
  const oki = VERIFIED_OKI_PHOTOS[id];
  if (!oki || sku !== oki.sku || !sameName(product.name, oki.name) || !/^oki$/i.test(String(product.product_brand || ""))) return product;
  // Exact original retail identifiers from Eurodata, independently verified
  // 26 Dec 2026. Preserve current supplier identifiers and skip this
  // identifier fallback if either incoming value conflicts with the record.
  const identifiers = VERIFIED_OKI_IDENTIFIERS[id];
  const mpn = String(product.mpn || "").trim();
  const gtin = String(product.gtin || "").trim();
  const globalGtin = String(product.global_unique_id || "").trim();
  let corrected = product;
  if (identifiers && (!mpn || mpn === identifiers.mpn) && (!gtin || gtin === identifiers.gtin) && (!globalGtin || globalGtin === identifiers.gtin)) {
    if (!String(product.mpn || "").trim()) corrected = { ...corrected, mpn: identifiers.mpn };
    if (!String(product.gtin || "").trim()) corrected = { ...corrected, gtin: identifiers.gtin };
  }
  // Retire only the photo fallback if Woo supplies a new primary picture.
  const primary = String(product.image || product.images?.[0] || "");
  if (primary !== oki.old) return corrected;
  return { ...corrected, image: oki.image, images: [oki.image, ...(product.images || []).filter((image: string) => image !== oki.old && image !== oki.image)] };
}
