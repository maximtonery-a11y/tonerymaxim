import assert from "node:assert/strict";
import test from "node:test";
import { toAdsProduct } from "../src/lib/ads-products.ts";
import { buildProductSeo } from "../src/lib/catalog-seo-text.ts";
import { toMerchantProduct } from "../src/lib/merchant-products.ts";

const origin = "https://www.tonerymaxim.sk";
const pack = {
  id: 53690,
  name: "HP 201X / CF400-1-2-3X CMYK – kompatibilná sada (4 ks)",
  slug: "hp-201x-cmyk-sada",
  categories: [{ name: "Kompatibilné HP tonery" }],
  price: 70,
  product_type_key: "compatible",
  stock_status: "instock",
  stock_quantity: null,
};

test("Ads preserves missing quantities and agrees with the shop's stock flag", () => {
  for (const quantity of [undefined, null, ""]) {
    const item = toAdsProduct({ ...pack, stock_quantity: quantity }, origin);
    assert.equal(item?.material_type, "toner");
    assert.equal(item?.availability, "in_stock");
    assert.equal(item?.stock_quantity, null);
  }
  for (const quantity of [0, -1, "bad"]) {
    assert.equal(toAdsProduct({ ...pack, stock_quantity: quantity }, origin)?.availability, "out_of_stock");
  }
  assert.equal(toAdsProduct({ ...pack, stock_status: "outofstock" }, origin)?.availability, "out_of_stock");
  assert.equal(toAdsProduct({ ...pack, stock_quantity: 4 }, origin)?.stock_quantity, 4);
});

test("a quantity in the pack name takes precedence over a shortened HP OEM suffix", () => {
  assert.match(buildProductSeo(pack).title, /4 ks/);
  assert.doesNotMatch(buildProductSeo({ ...pack, name: pack.name.replace(" (4 ks)", "") }).title, /3 ks/);
});

test("OKI models with a plus remain distinct in both advertising exports", () => {
  const product = {
    ...pack,
    id: 37800,
    name: "OKI B411 44574702 čierny kompatibilný toner",
    slug: "oki-b411-44574702-cierny-kompatibilny-toner",
    categories: [{ name: "Kompatibilné OKI tonery" }],
    compatible_printers: ["OKI B431DN", "OKI B431dn+", "oki b431dn+", "OKI MB491", "OKI MB491+", "OKI MB491+LP"],
  };
  const expected = ["OKI B431DN", "OKI B431dn+", "OKI MB491", "OKI MB491+", "OKI MB491+LP"];

  assert.deepEqual(toAdsProduct(product, origin)?.compatible_printers, expected);
  assert.equal(toMerchantProduct(product, origin)?.printerCompatibility, `Určené pre tlačiarne ${expected.join(", ")}.`);
});
