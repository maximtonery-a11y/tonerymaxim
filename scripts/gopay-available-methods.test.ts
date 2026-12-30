import test from "node:test";
import assert from "node:assert/strict";
import { parseAvailableWallets } from "../src/lib/gopay-available-methods.ts";
import { readFileSync } from "node:fs";

test("GoPay production response selects exact enabled wallets and never credentials", () => {
  const data = { enabledPaymentInstruments: [
    { paymentInstrument: "PAYMENT_CARD", image: "https://gate.gopay.cz/card.png" },
    { paymentInstrument: "GPAY", image: "https://gate.gopay.cz/google.png", access_token: "do-not-export" },
    { paymentInstrument: "APPLE_PAY", image: "https://evil.example/track" },
    { paymentInstrument: "GOOGLE_PAY" }, { paymentInstrument: "BANK_ACCOUNT" },
  ] };
  assert.deepEqual(parseAvailableWallets(data), [
    { instrument: "GPAY", image: "https://gate.gopay.cz/google.png" },
    { instrument: "APPLE_PAY" },
  ]);
  assert.deepEqual(parseAvailableWallets({ enabledPaymentInstruments: [] }), []);
  assert.throws(() => parseAvailableWallets({ error: "unavailable" }));
});

test("creation and retry use the API enum GPAY, with fallback payment methods not restricted", () => {
  for (const file of ["src/pages/api/gopay-create.ts", "src/pages/api/gopay-retry.ts"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /"GPAY"/);
    assert.doesNotMatch(source, /"GOOGLE_PAY"/);
    assert.match(source, /default_payment_instrument:/);
    assert.doesNotMatch(source, /allowed_payment_instruments:/);
  }
});
