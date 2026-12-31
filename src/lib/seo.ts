import { productDelivery } from './product-delivery.ts';
import { STORE_SERVICES as service } from './store-services.ts';
import { offerFacts, offerSummary, catalogPrinterSentence } from './catalog-offer-facts.ts';
import { productRating } from './product-presentation.ts';
import { catalogOfferAvailability } from "./product-availability.ts";
import { availableOptions } from "./ai-commerce/options.ts";
import { compactKey, stripHtml, type TmProduct } from './tm-products-cache.ts';
import { cleanGtin, cleanMpn, cleanProductBrand, gtinSchemaProperty } from './product-identifiers.ts';
import { buildProductSeo } from './catalog-seo-text.ts';
import { cartridgeIdentifiers, isAlternativeCartridge, storefrontBrand } from './product-publication-policy.ts';

export const SEO_SITE_NAME = 'ToneryMaxim.sk';
export const SEO_COMPANY = {
  name: 'Roman Babčan INkarus',
  brand: 'ToneryMaxim.sk',
  email: 'info@tonerymaxim.sk',
  phone: '+421917859206',
  street: 'Tajov 265',
  postalCode: '976 34',
  city: 'Tajov',
  country: 'SK',
  ico: '37328344',
  dic: '1020059920',
  icDph: 'SK1020059920',
};

export function absoluteUrl(origin: string, value: unknown): string {
  try { return new URL(String(value || '/'), origin).toString(); } catch { return origin; }
}

export function productDescription(product: TmProduct): string {
  const snippet = buildProductSeo(product).description;
  const compatibility = catalogPrinterSentence(product);
  const source = stripHtml(product.description || product.short_description_html || product.description_html);
  // Preserve reviewed metadata even when the underlying Woo description or
  // capacity is missing. Put declared facts before potentially long prose.
  if (!compatibility && !source) return snippet;
  const facts = offerSummary(product);
  return [snippet, facts, facts ? '' : compatibility, source].filter(Boolean).join(' ').slice(0, 5000);
}

export function organizationJsonLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'OnlineStore',
    '@id': `${origin}/#organization`,
    name: SEO_COMPANY.brand,
    legalName: SEO_COMPANY.name,
    description: 'Slovenský obchod s viac ako 17 rokmi skúseností s náplňami do tlačiarní. ' + service.advice,
    subjectOf: { '@type': 'AboutPage', url: origin + '/o-nas' },
    url: origin,
    sameAs: [
      'https://obchody.heureka.sk/tonerymaxim-sk/recenze/',
    ],
    logo: absoluteUrl(origin, '/favicon.svg'),
    email: SEO_COMPANY.email,
    telephone: SEO_COMPANY.phone,
    vatID: SEO_COMPANY.icDph,
    taxID: SEO_COMPANY.dic,
    address: {
      '@type': 'PostalAddress',
      streetAddress: SEO_COMPANY.street,
      postalCode: SEO_COMPANY.postalCode,
      addressLocality: SEO_COMPANY.city,
      addressCountry: SEO_COMPANY.country,
    },
    contactPoint: [{ '@type': 'ContactPoint', telephone: SEO_COMPANY.phone, email: SEO_COMPANY.email, contactType: 'customer service', url: origin + '/kontakt', description: service.email, availableLanguage: ['sk', 'cs'] }],
  };
}

export function websiteJsonLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    name: SEO_SITE_NAME,
    url: origin,
    publisher: { '@id': `${origin}/#organization` },
    inLanguage: 'sk-SK',
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${origin}/produkty?s={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

function productDetailUrl(origin: string, product: TmProduct): string {
  const raw = String(product.detail_url || '').trim();
  const fallback = `/produkt/${encodeURIComponent(String(product.slug || product.id || ''))}`;

  if (!raw || raw === '#') {
    return absoluteUrl(origin, fallback);
  }

  try {
    const parsed = new URL(raw, origin);
    const pathname = parsed.pathname.replace(/^\/novy(?=\/|$)/, '') || '/';

    if (pathname.startsWith('/produkt/')) {
      return new URL(`${pathname}${parsed.search}${parsed.hash}`, origin).toString();
    }

    if (!/^https?:/i.test(raw)) {
      return new URL(`${pathname}${parsed.search}${parsed.hash}`, origin).toString();
    }
  } catch {
    // Neplatnú alebo starú URL nahradíme finálnou produktovou URL.
  }

  return absoluteUrl(origin, fallback);
}

function productBrandName(product: TmProduct): string | undefined {
  const brand = isAlternativeCartridge(product) || product.product_type_key === 'original' ? storefrontBrand(product) : '';
  if (brand || isAlternativeCartridge(product)) return brand || undefined;
  const eligibleBrand = (value: unknown) => cleanProductBrand(value) || undefined;
  const taxonomyBrand = Array.isArray(product.brands)
    ? product.brands.find((brand: any) => brand?.name)?.name
    : '';
  const cleanDirect = eligibleBrand(product.product_brand) || eligibleBrand(product.manufacturer_brand) || eligibleBrand(taxonomyBrand);
  if (cleanDirect) return cleanDirect;

  const attributes = Array.isArray(product.attributes_all)
    ? product.attributes_all
    : Array.isArray(product.attributes)
      ? product.attributes
      : [];
  const brandAttribute = attributes.find((attribute: any) => {
    const name = compactKey(attribute?.name || attribute?.slug || '');
    return [
      'znackaproduktu',
      'vyrobcaproduktu',
      'productbrand',
      'productmanufacturer',
    ].includes(name);
  });
  const value = brandAttribute?.value
    || brandAttribute?.option
    || (Array.isArray(brandAttribute?.values) ? brandAttribute.values[0] : '')
    || (Array.isArray(brandAttribute?.options) ? brandAttribute.options[0] : '');
  return eligibleBrand(value);
}

function shippingDays(minValue: number, maxValue: number) {
  return { '@type': 'QuantitativeValue', minValue, maxValue, unitCode: 'DAY' };
}

export function productJsonLd(origin: string, product: TmProduct, generatedAt?: string) {
  const url = productDetailUrl(origin, product);
  const image = (Array.isArray(product.images) ? product.images : [product.image]).filter(Boolean).map((v) => absoluteUrl(origin, v));
  const stock = catalogOfferAvailability(product);
  const availability = {
    in_stock: "https://schema.org/InStock",
    backorder: "https://schema.org/BackOrder",
    pre_order: "https://schema.org/PreOrder",
    unknown: undefined,
  }[stock];
  const price = Number(product.price || 0);
  const brand = productBrandName(product);
  const ownIds = isAlternativeCartridge(product) ? cartridgeIdentifiers(product) : undefined;
  const gtin = ownIds ? ownIds.gtin : cleanGtin(product.gtin);
  const gtinProperty = gtinSchemaProperty(gtin);
  const mpn = ownIds ? ownIds.mpn : cleanMpn(product.mpn);
  const rating = productRating(product);
  const facts = offerFacts(product);
  const delivery = productDelivery(product, undefined, generatedAt);
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    ...(rating ? { aggregateRating: { '@type':'AggregateRating', ratingValue:rating.average, ratingCount:rating.count } } : {}),
    '@id': `${url}#product`,
    name: product.name,
    description: productDescription(product),
    ...(facts.length ? { additionalProperty: facts.map(fact => ({ '@type': 'PropertyValue', ...fact })) } : {}),
    sku: product.sku || undefined,
    image,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    isPartOf: { '@id': `${origin}/#website` },
    brand: brand ? { '@type': 'Brand', name: brand } : undefined,
    ...(gtinProperty ? { [gtinProperty]: gtin } : {}),
    mpn: mpn || undefined,
    category: Array.isArray(product.categories) ? product.categories.map((c: any) => c.name).filter(Boolean).join(' > ') : undefined,
    offers: price > 0 ? {
      '@type': 'Offer',
      url,
      priceCurrency: 'EUR',
      price: price.toFixed(2),
      availability,
      ...(stock === "backorder" && delivery.dispatchDate ? { availabilityStarts: delivery.dispatchDate + "T12:00Z" } : {}),
      ...(delivery.deliveryEstimate ? { description: delivery.deliveryEstimate } : {}),
      itemCondition: product.product_type_key === 'renovated'
        ? 'https://schema.org/RefurbishedCondition'
        : 'https://schema.org/NewCondition',
      seller: { '@id': `${origin}/#organization` },
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'SK' },
        shippingRate: { '@type': 'MonetaryAmount', currency: 'EUR', value: availableOptions('SK', price, 'dpd_courier').selectedShipping?.price },
        ...((stock === 'in_stock' || stock === 'backorder') ? { deliveryTime: {
          '@type': 'ShippingDeliveryTime',
          // The product page's 3–10 days for non-stock orders already include 1–2 days in transit.
          handlingTime: stock === 'in_stock' ? shippingDays(0, 1) : shippingDays(2, 8),
          transitTime: shippingDays(1, 2),
        } } : {}),
        shippingSettingsLink: origin + '/doprava-a-platba',
      },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'SK',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: 14,
        returnMethod: 'https://schema.org/ReturnByMail',
        returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
        merchantReturnLink: origin + '/odstupenie-od-zmluvy',
      },
    } : undefined,
  };
  return data;
}

export function breadcrumbJsonLd(origin: string, items: Array<{ name: string; path: string }>) {
  const pageUrl = absoluteUrl(origin, items.at(-1)?.path || '/');
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    '@id': `${pageUrl}#breadcrumb`,
    itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, name: item.name, item: absoluteUrl(origin, item.path) })),
  };
}
