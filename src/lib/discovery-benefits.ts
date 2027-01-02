// Public discovery facts derived from the same pricing and guarantee rules used
// by storefront checkout. No eligibility inference from a brand or search term.
import { quantityDiscount } from "./ai-commerce/pricing.ts";
import { availableOptions } from "./ai-commerce/options.ts";
import { MAXIM_GUARANTEE_CURRENT } from "./maxim-guarantee-copy.ts";
import { maximGuaranteeEligible } from "./maxim-guarantee.ts";
type Offer = Record<string, any>;

export const DISCOVERY_BENEFITS = {
  schema: 1,
  compatible_quantity_tiers: [
    { min: 2, max: 3, discount_percent: quantityDiscount("compatible", 2) },
    { min: 4, max: null, discount_percent: quantityDiscount("compatible", 4) },
  ],
  free_shipping_from_eur: availableOptions("SK", 0).freeShippingThreshold,
  guarantee_url: MAXIM_GUARANTEE_CURRENT.path,
  warranty_months: MAXIM_GUARANTEE_CURRENT.warrantyMonths,
  registration_url: "/vyhody-registracie",
  loyalty_url: "/vernostny-program",
  photo_search_url: "/hladat-fotkou",
} as const;

export function discoveryHasMaxim(product: Offer): boolean {
  return product.product_type_key === "compatible"
    && product.maxim_guarantee_version === MAXIM_GUARANTEE_CURRENT.version
    && maximGuaranteeEligible(product);
}

export function discoveryBenefitFacts(products: Offer[]) {
  const hasCompatible = products.some(p => p.product_type_key === "compatible");
  const hasMaxim = products.some(discoveryHasMaxim);
  const [first, second] = DISCOVERY_BENEFITS.compatible_quantity_tiers;
  const months = DISCOVERY_BENEFITS.warranty_months;
  return {
    hasCompatible, hasMaxim,
    maxim: hasMaxim ? `Označené kompatibilné produkty majú MAXIM garanciu a ${months}-mesačnú záruku.` : "",
    quantity: hasCompatible ? `Od ${second.min} rovnakých kompatibilných kusov zľava ${second.discount_percent} %.` : "",
    quantityFull: hasCompatible ? `Pri nákupe ${first.min}–${first.max} rovnakých kompatibilných kusov získate zľavu ${first.discount_percent} %, pri ${second.min} a viac kusoch ${second.discount_percent} %. Zľava sa uplatní v košíku na rovnaký produkt.` : "",
    shipping: `Doprava zdarma od ${DISCOVERY_BENEFITS.free_shipping_from_eur} € po zľavách.`,
  };
}

// A snippet is made of whole facts. Optional clauses never cut a model ID,
// number or warranty statement in the middle.
export function completeDiscoveryDescription(identity: string, facts: string[], limit = 158) {
  let text = identity.trim();
  if (text.length > limit) return "";
  for (const fact of facts) {
    if (fact && text.length + 1 + fact.length <= limit) text += (text ? " " : "") + fact;
  }
  return text;
}
