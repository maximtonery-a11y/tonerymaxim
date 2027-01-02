import { catalogQueryState, catalogSelectableTypeCounts, facetCounts, refineProducts } from "./catalog-choice.ts";
import { filterProducts, type TmProduct } from "./tm-products-cache.ts";

/** Single candidate set for first SSR, API, pagination and facet panel.
 * Keep type/stock/category/etc as selectable refinements of the same search
 * and printer scope, regardless of the legacy refine flag. */
export function catalogListQuery(products: TmProduct[], params: URLSearchParams) {
  const state = catalogQueryState(params);
  const base = filterProducts(products, { search: state.search, printer: state.printer });
  const choices = new URLSearchParams();
  for (const [key, values] of Object.entries(state.picks)) choices.set(key, values.join("|"));
  if (state.sort) choices.set("sort", state.sort);
  const filters = {
    search: state.search, printer: state.printer,
    brand: choices.get("brand") || "", category: choices.get("category") || "",
    type: choices.get("type") || "", color: choices.get("color") || "", stock: choices.get("stock") || "",
  };
  return { state, base, choices, filters };
}

export function catalogListSelection(query: ReturnType<typeof catalogListQuery>) {
  const selected = refineProducts(query.base, query.choices);
  const typeCounts = catalogSelectableTypeCounts(query.base, selected, query.choices, true);
  return { selected, typeCounts };
}

export function catalogListFacets(query: ReturnType<typeof catalogListQuery>) {
  // All available combinations within the search scope. The client evaluates
  // its selected/draft choices against these exact rows, including category.
  return facetCounts(query.base);
}
