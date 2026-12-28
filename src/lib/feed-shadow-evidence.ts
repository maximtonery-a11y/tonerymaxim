// Allowlisted metadata captured from the *same* authenticated Woo page as mapProduct.
// Kept in a private shadow snapshot, never attached to storefront product data.
export function collectFeedEvidence(raw: Record<string, any>) {
  const values = new Map<string,string>();
  for (const entry of Array.isArray(raw.meta_data) ? raw.meta_data : []) {
    if (typeof entry?.key !== 'string') continue;
    if (typeof entry.value === 'string' || typeof entry.value==='number') values.set(entry.key,String(entry.value).trim());
    else if(Array.isArray(entry.value) && ['tm_bundle_components','tm_bundle_component_ids'].includes(entry.key) && entry.value.length) values.set(entry.key,'present');
  }
  const attrs = new Map<string,string>();
  for (const attr of Array.isArray(raw.attributes) ? raw.attributes : []) {
    if(typeof attr?.name==='string' && Array.isArray(attr.options)) attrs.set(attr.name.toLocaleLowerCase('sk'),attr.options.map(String).join(', ').trim());
  }
  const meta=(key:string)=>values.get(key)||'';
  const attr=(name:string)=>attrs.get(name.toLocaleLowerCase('sk'))||'';
  return {
    id:String(raw.id??''),sku:String(raw.sku??''),published:raw.status==='publish',
    supplier:meta('tm_supplier'),supplier_item_id:meta('tm_supplier_item_id'),abix_supplier_id:meta('dodavatel_id'),
    synced_parent_id:meta('_ciq_synced_from_product_id'),synced_parent_sku:meta('_ciq_synced_from_sku'),
    bundle:Boolean(meta('tm_bundle_components')||meta('tm_bundle_component_ids')||/^SET-/i.test(String(raw.sku||''))||Number(attr('Počet kusov v balení'))>1||/\bsada\b/iu.test(String(raw.name||''))),
    woo_material:attr('Typ produktu')||meta('_ciq_product_kind'),
    woo_type:attr('Typ spotrebného materiálu')||meta('_ciq_product_type'),
    woo_oem:attr('OEM'),woo_brand:attr('Značka náplne')||meta('tm_cartridge_brand'),woo_taxonomy: (Array.isArray(raw.brands) ? raw.brands.map((x:any)=>String(x.name||'').trim()).filter(Boolean) : []),
    woo_mpn:attr('MPN')||meta('mpn')||meta('_mpn'),
    woo_capacity:attr('Výťažnosť')||attr('Kapacita')||attr('Objem')||attr('Objem atramentu'),
    woo_color:attr('Farba'),woo_models:attr('Model tlačiarne'),woo_pack:attr('Obsah balenia'),woo_printer_brand:attr('Výrobca tlačiarne'),
    modified:String(raw.date_modified_gmt||''),category_count:Array.isArray(raw.categories)?raw.categories.length:0,
    legacy_exclusion:meta('_ciq_exclude_reason'),
  };
}
export type FeedEvidence = ReturnType<typeof collectFeedEvidence>;
