import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { printerCapacityAdvice } from "../src/lib/printer-capacity-advice.ts";

const item = (code: string, color: string, pages: number) => ({ codes: [code], color, pages });
const cyan = item("CRG054C", "Azúrová", 1300);
const cyanH = item("CRG054HC", "Cyan", 2300);
const black = item("CRG054BK", "Čierna", 1500);
const blackH = item("CRG054HBK", "Black", 3100);

test("HP 178nw has no cross-color capacity recommendation", () => {
  assert.equal(printerCapacityAdvice("HP", [item("W2071A", "Cyan", 700), item("W2070A", "Black", 1000)]), "");
});

test("Canon MF643Cdw advice stays within one verified color", () => {
  assert.equal(printerCapacityAdvice("Canon", [cyan, blackH]), "");
  const advice = printerCapacityAdvice("Canon", [cyan, blackH, cyanH, black]);
  assert.match(advice, /čiernu farbu.*CRG054BK.*CRG054HBK/);
  assert.doesNotMatch(advice, /CRG054C/);
  assert.match(printerCapacityAdvice("Canon", [cyan, cyanH]), /azúrovú farbu.*CRG054C.*CRG054HC/);
});

test("Unknown, contradictory, multipack, regional and unrelated OEM records are omitted", () => {
  for (const variant of [
    item("CRG054HC", "", 2300),
    item("CRG054HC", "Black", 2300),
    item("CRG054HC", "Light cyan", 2300),
    { ...cyanH, codes: ["CRG054HC", "CRG054HBK"] },
    item("CRG054HC-US", "Cyan", 2300),
    item("CRG075HC", "Cyan", 2500),
    { ...cyanH, pages: 1300 },
    { ...cyanH, pages: 0 },
  ]) assert.equal(printerCapacityAdvice("Canon", [cyan, variant]), "");
  assert.equal(printerCapacityAdvice("Canon", [cyan, cyanH, { ...cyanH, pages: 9999 }]), "");
});

test("Model-page copy and FAQ both use the same guarded advice", () => {
  const page = readFileSync(new URL("../src/pages/tlaciarne/[brand]/[model].astro", import.meta.url), "utf8");
  assert.match(page, /printerCapacityAdvice\(brandName, singleOriginalProducts/);
  assert.match(page, /const quickParts[\s\S]*?capacityAdvice/);
  assert.match(page, /\.\.\.\(capacityAdvice \? \[\{ question:/);
  assert.doesNotMatch(page, /capacityByOem/);
});
