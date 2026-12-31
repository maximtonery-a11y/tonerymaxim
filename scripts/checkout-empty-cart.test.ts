import { isPack, unitLabel, packContents } from '../src/lib/purchase-units.ts';
import { offerGoodsTotals } from '../src/scripts/cart-exit-totals.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import postcss from 'postcss';
import { cartGoodsTotals, discountedGrossLine, grossVatTotals } from '../src/lib/checkout-vat.ts';

const source = await readFile(new URL('../src/scripts/checkout.js', import.meta.url), 'utf8');
const ast = ts.createSourceFile('checkout.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const names = new Set(['renderCheckoutSummary', 'pricedCart', 'cartPricing', 'cleanQty', 'esc', 'stockText', 'money',
  'getSelected', 'isOnlinePayment', 'isCalendarCartItem', 'isCompatibleDiscountItem', 'quantityDiscountRate', 'quantityLineDiscount',
  'updateShippingOptionPrices']);
const constants = new Set(['SHIPPING', 'PAYMENT']);
const extracted: string[] = [];
function visit(node: ts.Node) {
  if (ts.isFunctionDeclaration(node) && node.name && names.has(node.name.text)) extracted.push(node.getText(ast));
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && constants.has(node.name.text)) extracted.push(`const ${node.getText(ast)};`);
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(extracted.length, names.size + constants.size);

function harness() {
  let cart: any[] = [];
  class Node {
    hidden = true; textContent = ''; className = ''; value = ''; children: Node[] = []; dataset = {};
    private html = '';
    set innerHTML(value: string) { this.html = value; this.children = []; }
    get innerHTML() { return this.html; }
    appendChild(node: Node) { this.children.push(node); }
  }
  const nodes = new Map<string, Node>();
  const node = (selector: string) => { if (!nodes.has(selector)) nodes.set(selector, new Node()); return nodes.get(selector)!; };
  node('input[name="shipping"]:checked').value = 'dpd_courier';
  node('input[name="payment"]:checked').value = 'gopay';
  const noop = () => {};
  const scope = { document: { querySelector: node, querySelectorAll: () => [], createElement: () => new Node() },
    displayOrder(items: unknown[]) { node("[data-order-perks]").hidden = !items.length; },
    isPack, unitLabel, packContents, offerGoodsTotals, tmCoupon: null, exitAssignment: null, tmBenefitsReady: false, setExitPreview() {},
    readCart: () => cart, window: { location: { origin: 'https://www.tonerymaxim.sk' } }, URL,
    tmLoyalty: { ok: false, discountValue: 0 }, tmLoyaltyApply: false, cartGoodsTotals, discountedGrossLine, grossVatTotals,
    couponDiscountForTotal: () => 0, loyaltyDiscountForTotal: () => 0, syncCouponBoxes: noop,
  };
  const render = vm.runInNewContext(`${extracted.join('\n')};renderCheckoutSummary`, scope);
  return { render, node, setCart(value: any[]) { cart = value; } };
}

test('empty → populated → empty hides every order surface and preserves real pricing', () => {
  const h = harness();
  h.render();
  assert.equal(h.node('[data-checkout-empty]').hidden, false);
  for (const selector of ['[data-checkout-form]', '[data-checkout-mobile-guide]', '[data-checkout-mobile-sticky]', '[data-order-perks]']) assert.equal(h.node(selector).hidden, true, selector);
  h.setCart([{ id: '52830', name: 'Canon CRG-045 CMYK kompatibilná sada tonerov', price: 75.2, qty: 3, product_type_key: 'compatible', color: 'CMYK' }]);
  h.render();
  assert.equal(h.node('[data-checkout-empty]').hidden, true);
  assert.equal(h.node('[data-checkout-form]').hidden, false);
  assert.equal(h.node('[data-checkout-mobile-guide]').hidden, false);
  assert.equal(h.node('[data-checkout-items]').children.length, 1);
  assert.equal(h.node('[data-summary-subtotal]').textContent.replace(/\s/g, ''), '225,60€');
  assert.equal(h.node('[data-summary-total]').textContent.replace(/\s/g, ''), '203,04€');
  assert.equal(h.node('[data-checkout-item-count]').textContent, "3 sady");
  h.setCart([]);
  h.render();
  assert.equal(h.node('[data-checkout-empty]').hidden, false);
  for (const selector of ['[data-checkout-form]', '[data-checkout-mobile-guide]', '[data-checkout-mobile-sticky]', '[data-order-perks]']) assert.equal(h.node(selector).hidden, true, selector);
  assert.equal(h.node('[data-checkout-items]').children.length, 0);
});

test('SSR does not expose the form or mobile guide before the browser reads its cart', async () => {
  const page = await readFile(new URL('../src/pages/pokladna.astro', import.meta.url), 'utf8');
  for (const attribute of ['data-checkout-form', 'data-checkout-mobile-guide']) assert.match(page, new RegExp(`<div[^>]*${attribute}[^>]*\\shidden(?:\\s|>)`), attribute);
});

test('checkout CSS honours hidden for desktop, empty state and mobile controls', async () => {
  const css = postcss.parse(await readFile(new URL('../src/styles/checkout.css', import.meta.url), 'utf8'));
  for (const className of ['checkout-layout', 'checkout-empty', 'checkout-mobile-guide', 'checkout-mobile-sticky']) {
    let guarded = false;
    css.walkRules(rule => {
      if (!rule.selectors.includes(`.${className}[hidden]`)) return;
      rule.walkDecls('display', decl => { if (decl.value === 'none' && decl.important) guarded = true; });
    });
    assert.equal(guarded, true, `A display rule must not reveal hidden .${className}`);
  }
});

import { orderWindow } from "../src/scripts/order-benefits.js";
import { observeAction } from "../src/scripts/mobile-purchase-bar.js";

test("Expedícia rešpektuje všetky kusy, platbu, víkend a uzávierku", () => {
  const item = { stock_status: "instock", stock_quantity: 2, qty: 2 };
  const time = new Date("2026-12-11T15:00:00+01:00");
  assert.match(orderWindow([item], false, time).dispatch, /dnes/);
  time.setMinutes(time.getMinutes()+1);
  assert.match(orderWindow([item], false, time).dispatch, /pondelok 14\. 12\./);
  assert.match(orderWindow([item], false, time).arrival, /15\. 12\. – 16\. 12\./);
  assert.match(orderWindow([item], true, time).dispatch, /po prijatí platby/);
  for (const other of [{ ...item, qty: 3 }, { ...item, stock_status: "onbackorder" }]) {
    const delivery = orderWindow([item, other], false, time);
    assert.match(delivery.arrival, /3–10/);
    assert.match(delivery.dispatch, /naskladnení/);
    assert.doesNotMatch(delivery.dispatch, /pondelok/);
  }
});

test("Spodná lišta ostáva stabilná na hranici viditeľnosti tlačidla", () => {
  const calls: boolean[] = [];
  const original = globalThis.IntersectionObserver;
  const observers: any[] = [];
  class Observer {
    callback: any; options: any;
    constructor(callback: any, options: any) { this.callback = callback; this.options = options; observers.push(this); }
    observe() {}
    disconnect() {}
  }
  try {
    globalThis.IntersectionObserver = Observer as any;
    const stop = observeAction({}, (active: boolean) => calls.push(active), {top:100, bottom:0, full:true});
    const [enter, leave] = observers;
    assert.notEqual(enter.options.rootMargin, leave.options.rootMargin);
    const change = (o: Observer, ratio: number) => o.callback([{isIntersecting:true, intersectionRatio:ratio}]);
    change(leave, 1);
    change(leave, .81);
    assert.deepEqual(calls, []);
    change(enter, 1);
    change(enter, .81);
    change(enter, 1);
    assert.deepEqual(calls, [true]);
    change(leave, .81);
    assert.deepEqual(calls, [true, false]);
    stop();
  } finally { globalThis.IntersectionObserver = original; }
});

test("Sviatočná pokladňa má spoločný odhad pre GLS aj DPD podľa platby a dostupnosti celej objednávky", () => {
  const item = { stock_status: "instock", stock_quantity: 2, qty: 1 };
  const date = new Date("2026-12-30T10:00Z");
  assert.match(orderWindow([item], false, date).option, /4\. 1\. – 5\. 1\./);
  assert.match(orderWindow([item], false, date).arrival, /4\. 1\. – 5\. 1\./);
  assert.match(orderWindow([item], true, date).dispatch, /po prijatí platby/);
  assert.match(orderWindow([{ ...item, qty: 3 }], false, date).option, /3–10/);
});
