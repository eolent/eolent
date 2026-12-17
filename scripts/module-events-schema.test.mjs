// Tests of the event data schemas of the add-on modules in modules/events (docs/prd/invoicing.md K2, K3; docs/prd/payments.md section 7).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const load = (name) => JSON.parse(readFileSync(join(root, "modules", "events", `${name}.schema.json`), "utf8"));
ajv.addSchema(load("payments-payment-record"));
const confirmed = ajv.compile(load("invoicing-invoice-confirmed"));
const stateChanged = ajv.compile(load("invoicing-invoice-payment-state-changed"));
const received = ajv.compile(load("payments-payment-received"));
const refunded = ajv.compile(load("payments-payment-refunded"));
const reversed = ajv.compile(load("payments-payment-reversed"));

const id = (n) => `6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e${String(n).padStart(2, "0")}`;

const invoice = () => ({
  invoiceId: id(1), sellerId: id(2), customerCompanyId: id(3), documentNumber: "2027-000123",
  grandTotal: 1210.5, currency: "EUR", confirmedAt: "2027-01-05T09:30:12Z",
  accountingCurrency: "CZK", conversionRate: 25.2, accountingGrandTotal: 30504.6,
  paymentMethod: "cash", paidAtConfirmation: true
});

test("a confirmed invoice passes, with and without payment at confirmation", () => {
  assert.equal(confirmed(invoice()), true);
  assert.equal(confirmed({ ...invoice(), paymentMethod: "bankTransfer", paidAtConfirmation: false }), true);
});
test("a confirmed invoice needs every fact", () => {
  for (const key of Object.keys(invoice())) {
    const { [key]: _, ...rest } = invoice();
    assert.equal(confirmed(rest), false, key);
  }
});
test("paid at confirmation is only for cash, card and QR payment", () => {
  assert.equal(confirmed({ ...invoice(), paymentMethod: "cashOnDelivery" }), false);
  assert.equal(confirmed({ ...invoice(), paymentMethod: "card" }), true);
  assert.equal(confirmed({ ...invoice(), paymentMethod: "qrPayment" }), true);
});
test("a confirmed invoice has an ISO currency, a positive rate and a known method", () => {
  assert.equal(confirmed({ ...invoice(), currency: "eur" }), false);
  assert.equal(confirmed({ ...invoice(), conversionRate: 0 }), false);
  assert.equal(confirmed({ ...invoice(), paymentMethod: "bitcoin" }), false);
  assert.equal(confirmed({ ...invoice(), confirmedAt: "2027-01-05" }), false);
});
test("a later release may add a fact", () => assert.equal(confirmed({ ...invoice(), later: 1 }), true));

test("a payment state change passes and needs a version", () => {
  const data = { invoiceId: id(1), paymentState: "partlyPaid", paidAmount: 100, paymentStateVersion: 2 };
  assert.equal(stateChanged(data), true);
  assert.equal(stateChanged({ ...data, paymentState: "overpaid" }), false);
  assert.equal(stateChanged({ ...data, paymentStateVersion: undefined }), false);
});

const payment = () => ({
  paymentId: id(10), sellerId: id(2), invoiceId: id(1), invoiceNumber: "2027-000123", kind: "payment",
  method: "card", channel: "inPerson", paidAt: "2027-01-05T09:30:12Z", amount: 1210.5, currency: "EUR",
  accountingAmount: 30504.6, accountingCurrency: "CZK", registerCode: "K1", recordedAtConfirmation: true
});
const refund = () => ({ ...payment(), paymentId: id(11), kind: "refund", amount: -10, accountingAmount: -252, recordedAtConfirmation: false, originalPaymentId: id(10) });
const reversal = () => ({ ...payment(), paymentId: id(12), kind: "reversal", amount: -1210.5, accountingAmount: -30504.6, recordedAtConfirmation: false, originalPaymentId: id(10) });

test("a payment, a refund and a reversal pass their own schema", () => {
  assert.equal(received(payment()), true);
  assert.equal(refunded(refund()), true);
  assert.equal(reversed(reversal()), true);
});
test("a payment without an invoice and without codes passes", () => {
  const { invoiceId, invoiceNumber, registerCode, ...rest } = payment();
  assert.equal(received(rest), true);
});
test("each event carries only its own kind", () => {
  assert.equal(received(refund()), false);
  assert.equal(refunded(payment()), false);
  assert.equal(reversed(refund()), false);
});
test("signs: a payment is positive, a refund negative, a reversal either", () => {
  assert.equal(received({ ...payment(), amount: -1 }), false);
  assert.equal(refunded({ ...refund(), amount: 10 }), false);
  assert.equal(reversed({ ...reversal(), amount: 10 }), true);
});
test("a refund and a reversal name the record they point at", () => {
  const { originalPaymentId: _a, ...r1 } = refund();
  const { originalPaymentId: _b, ...r2 } = reversal();
  assert.equal(refunded(r1), false);
  assert.equal(reversed(r2), false);
});
test("a payment has a channel from the list and every required fact", () => {
  assert.equal(received({ ...payment(), channel: "online" }), false);
  for (const key of ["paymentId", "sellerId", "method", "channel", "paidAt", "amount", "currency", "accountingAmount", "accountingCurrency", "recordedAtConfirmation"]) {
    const { [key]: _, ...rest } = payment();
    assert.equal(received(rest), false, key);
  }
});
