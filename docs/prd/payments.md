# PRD: Payments

- **Module:** `payments`
- **Status:** Draft
- **ERD:** not written yet
- **Code:** [eolent-payments-dotnet](https://github.com/eolent/eolent-payments-dotnet) (the backend); the screens (H3) are not built yet, so [eolent-payments-react](https://github.com/eolent/eolent-payments-react) holds the typed client only; catalog entry in [modules/catalog.json](../../modules/catalog.json) (the .NET implementation)
- **Date:** 2026-12-29
- **Depends on:** `invoicing` (the seller, and the invoice a payment is for), per [ADR 0009](../adr/0009-cross-module-references.md).
- **Used by:** later modules that react to money received or given back, for example a fiscal-registration add-on of one country or cash planning. They use the module's events and Contracts, not its tables.

## 1. Purpose

Record **money received** by a seller, and money given back: when, how much, by which method, through which channel and for which invoice. The module knows what each confirmed invoice still owes, tells Invoicing the invoice's paid state, and publishes an event for every payment, refund and reversal.

Invoicing issues documents and does not say whether they were paid. Some obligations and reports follow the **payment** and not the invoice: an invoice issued for a bank transfer may be paid in cash a week later, partly, or given back. Something has to record that. The module is country-neutral.

## 2. Users

| Who | What they do |
|---|---|
| Shop and counter staff | Confirm an invoice that is paid on the spot and see it paid without a second action; give money back |
| Bookkeepers | Record a payment of an invoice (partial or in full), cancel a payment recorded by mistake, see what is outstanding |
| A cash register without invoices | Records its sales as payments without an invoice, through the API |
| The tenant administrator | Sets the channel defaults and decides who may record, refund and reverse |
| Other modules | Subscribe to the events; read the balance of an invoice |

## 3. Concepts

- **Payment.** One recorded movement of money for a seller. Its **kind** is `payment` (money received), `refund` (money given back for an earlier payment) or `reversal` (a record made by mistake is cancelled). It is immutable.
- **Method.** How the money moved: `bankTransfer`, `qrPayment`, `cash`, `card`, `cashOnDelivery`, `voucher`, `cheque`, `virtualAsset`, `offset` or `other`. The list is the one of an invoice's payment method.
- **Channel.** Where the payer was: `inPerson` (in personal contact, or at the seller's premises or vehicle), `remote`, or `postalCollection` (cash collected by a postal service and transferred). The method does not tell this: a QR code can be paid at the counter or at home.
- **Fields of a payment.** The seller; optionally the invoice and its number; kind; for a refund or reversal the original payment; method; channel; `paidAt` (date and time, R2); amount and currency; the amount in the seller's accounting currency; optional `locationCode`, `registerCode` and `receiptNumber` (free codes for the shop, the cash register and the receipt, which this module does not interpret); a note; whether it was recorded at confirmation (P7); who recorded it and when.
- **Sign of an amount.** Positive when the record adds to what the seller holds (a payment, and the reversal of a refund), negative when it takes away (a refund, and the reversal of a payment). A caller enters positive amounts; the module sets the sign.
- **Invoice balance.** For a confirmed invoice: the grand total, the credited total of its credit notes, the amount due (grand total plus the credited total, which is zero or negative), the sum of the amounts of its payments, the outstanding amount and a state `unpaid`, `partlyPaid`, `paid` or `overpaid`. It is computed from the records; a client never writes it. An invoice payable in instalments ([Invoicing](invoicing.md), IP1 to IP5, planned) has one balance like any other: which instalment a payment covers is worked out by Invoicing.

## 4. Requirements

### Recording

- **R1.** A user records a payment with a seller, method, channel, `paidAt`, amount and currency, with or without an invoice. The amount is greater than zero and has no more decimals than its currency. Without an invoice the seller is an active seller of Invoicing.
- **R2.** `paidAt` is when the money was received, or when the payment order was given if that was earlier (a card or a QR payment). A request gives it with any offset, and it is returned in UTC, as the [API conventions](../../spec/api-conventions.md) have timestamps; it may be in the past, and is never more than five minutes in the future.
- **R3.** The amount in the accounting currency is `amount × the invoice's conversion rate`, rounded half away from zero to that currency's decimals. For a payment without an invoice in another currency than the seller's accounting currency, the caller states it.
- **R4.** Recording a payment, a refund or a reversal requires an `Idempotency-Key`, as the [API conventions](../../spec/api-conventions.md) define: a repeat returns the first record and creates nothing.

### Rules of payments

- **P1.** A payment for an invoice is for a **confirmed** invoice, belongs to the invoice's seller and is in the invoice's currency. A draft cannot be paid. A payment is for one invoice or for none.
- **P2.** A record is never changed or deleted. A mistake is cancelled by a **reversal** of the full amount, which takes the original's method, channel, location and register (the caller does not state them) and has its own `paidAt` (the time of the correction). A reversal targets a payment or a refund, never a reversal, and a record is reversed at most once. A payment that has refunds which are not reversed cannot be reversed: those refunds are reversed first.
- **P3.** A **refund** gives back at most the original payment's amount minus its earlier refunds that are not reversed. It has its own method, channel and `paidAt` (a cash payment can be refunded by transfer) and the original's currency, invoice and seller. A reversed payment cannot be refunded.
- **P4.** An invoice may be overpaid; the balance shows it.
- **P5.** The state of a balance is `unpaid` when the sum is zero and the amount due is above zero, `partlyPaid` when the sum is between zero and the amount due, `paid` when it equals the amount due (so an invoice with nothing due, also one credited in full, is paid) or when the sum is zero and the amount due is below zero (more was credited than the invoice asked for), and otherwise `overpaid` when it is above.
- **P6.** An invoice confirmed while the module is installed has a balance from its confirmation. One confirmed before has **no balance until a record is made for it** (B2): until then it has no state, which is not `unpaid`. From then on its balance follows P5 for the sum of its records, and **it knows only what is recorded**: money received before the module was installed has to be recorded too (R2 allows a `paidAt` in the past), or the invoice shows less paid than it was.
- **P7.** When an invoice is confirmed with `paidAtConfirmation` ([Invoicing](invoicing.md), I14) and its grand total is above zero, the module records one payment of the grand total: the method of the invoice, channel `inPerson`, `paidAt` the confirmation time. The record is marked as recorded at confirmation, and there is **at most one such record per invoice**, enforced by a unique constraint in the database: a redelivered event records nothing more, also after that record was reversed.
- **P8.** Every record publishes exactly one event, recorded in the same unit of work: `payments.payment.received`, `.refunded` or `.reversed` by kind.

### Channel

- **H1.** The channel is required on every record. When a request leaves it out, the default of the method applies: `cash` is `inPerson`, `bankTransfer` is `remote`, and the other methods have **no default**, so the request is refused. A record made by P7 is always `inPerson`, and a reversal has the original's channel (P2).
- **H2.** The tenant administrator can change the default of a method with the settings of section 9. Removing it is setting `none`; clearing the setting brings back the declared default. A change applies to later records only.
- **H3.** A screen asks for the channel whenever there is no default, in words a person understands: paid on the spot, paid remotely, or collected by the post (for cash on delivery).

### Balance and Invoicing

- **B1.** Every change of the records of an invoice, and every change of its credited total (B4), increments the balance's version and publishes `payments.invoice.balance-changed`, also when the state stays the same. When the state enters `paid` or `overpaid` from another one, `payments.invoice.paid` is published too.
- **B2.** The module tells Invoicing the paid state through the write operation of the Invoicing Contracts ([Invoicing](invoicing.md), K3): on the confirmation of an invoice and on every change of its balance. The write carries the **balance's version**: a balance starts at version 1, when it comes into being (P6), whether by the confirmation or by the first record of an earlier invoice, and every later change adds one (B1). An invoice with no state yet accepts any version. `overpaid` is sent as `paid`, with the paid amount. Delivery is at least once and the version makes repeats and reordering harmless. Nothing is sent for invoices confirmed before the module was installed until their balance first changes: they may have been paid before anything was recorded, so their state stays absent rather than `unpaid`. Records and balances do not depend on the write: if the host has not granted it, the module reports the refusal and retries, and no record is lost or refused.
- **B3.** A balance can be read for one invoice and for many at once.
- **B4.** When a credit note is confirmed ([Invoicing](invoicing.md), K5), the balance of the corrected invoice, if it has one, takes the invoice's credited total from the Invoicing lookup, reading it while it holds the balance for the change, so that repeats and any order of delivery give the same result. When that total differs from the one the balance holds, this **is a change of the balance**: its version grows by one, the state is computed again (P5), and B1 and B2 follow, so Invoicing receives the new state with a newer version (K3 there ignores any other). When it is the same, nothing happens. A balance that comes into being later reads the credited total then. A credit note creates no balance, is not a payment and cannot be paid; money given back because of it is recorded as a refund (P3). A payment recorded at confirmation (P7) stays. When the credit note is what settles the invoice, `payments.invoice.paid` names no record. More credited than the invoice asked for, with nothing paid, is `paid`. A balance of an invoice credited before the module knew credited totals takes the total with the next credit note.

### Reading, concurrency and permissions

- **A1.** A user lists records, filtered by seller, invoice, kind, method, channel and a range of `paidAt`, and reads one record with the refunds and the reversal that point at it.
- **X1.** Rules that span records (P2, P3 and the balance version) hold when requests arrive at the same time: two refunds cannot together give back more than was paid.
- **X2.** A user sees and changes only what their permissions allow, in their tenant.

### Contract offered to other modules (ADR 0009)

- **K1.** The module's Contracts offer: a record by id, the records of an invoice, and the balance of one invoice or of many. A record the Contracts hand out is never deleted (P2).
- **K2.** The events of section 7 carry what a consumer needs without asking back. A person's name never appears in an event, and neither does the free-text note.

### Loading old payments

- **G1.** **Every payment row of the old system becomes a payment** (**planned** in Kotlin) with its own date and amount, by the [load contract](../../spec/load.md). The balance of the invoice and its paid state in Invoicing are written with it, because a load publishes no events.
- **G2.** Where the old system holds only that an invoice was paid, the load writes **one payment of the open amount** on the paid date and marks it. Without a date the payment takes the invoice's due date and the mark says so. Where nothing is open because the invoice was credited in full, the row is left out and listed as `Payments.Legacy.NothingOpen`, nothing to pay, and is not rejected ([load](../../spec/load.md) section 5.4).
- **G3.** **Never a paid state without a payment.** A row the module cannot store is rejected and listed.
- **G4.** **Where the old system gives payments, a loaded invoice with none is unpaid** right after the load (whether it is overdue follows from its due date, [Invoicing](invoicing.md) L3): it gets the balance an invoice confirmed here has from its confirmation (P6). Where the old system says nothing about payments, as a whole or of one invoice, the invoice has **no payment state**, is not taken for unpaid, and is marked. An invoice with a total below zero has no state either. An invoice loaded before the payments of its old system has no state until they are loaded; the load that loads them settles it, to the same state as one load of both gives. One the old system says it knows no payments of stays without a state.
- **G5.** **A negative old payment is money given back and is loaded as a refund** (P3) of a payment of the same invoice: the one the mapping names, or else the latest one before it that has that much left, and then it is marked. A negative row with no such payment (more than any one payment holds, or an invoice with no payment) is rejected with `Payments.Legacy.RefundWithoutPayment` and listed. The owner then either corrects the old data or the mapping (the refund must point to the invoice that was paid, not to its credit note) and loads again, or accepts the row in the check and records the money by hand after the load.

## 5. Lifecycles

| Entity | States | Transitions |
|---|---|---|
| Payment record | recorded | none: it is immutable. A reversal is a new record |
| Invoice balance | unpaid, partlyPaid, paid, overpaid | follows the records (P5), in any direction |

## 6. Permissions

All permissions follow the [permission contract](../../spec/permissions.md).

| Permission | Allows |
|---|---|
| `Payments.Payments.Read` | list and read records and balances |
| `Payments.Payments.Record` | record a payment |
| `Payments.Payments.Refund` | record a refund |
| `Payments.Payments.Reverse` | cancel a record made by mistake |

The channel defaults are declared settings, so changing them takes `Settings.Settings.Manage` of the [settings contract](../../spec/settings.md). That permission covers every tenant setting, which is accepted: it is the tenant administrator's.

## 7. Events

| Event | `data` |
|---|---|
| `payments.payment.received` | `paymentId`, `sellerId`, `invoiceId`, `invoiceNumber`, `kind`, `method`, `channel`, `paidAt`, `amount`, `currency`, `accountingAmount`, `accountingCurrency`, `locationCode`, `registerCode`, `receiptNumber`, `recordedAtConfirmation` |
| `payments.payment.refunded` | the same, and `originalPaymentId` |
| `payments.payment.reversed` | the same, and `originalPaymentId` |
| `payments.invoice.balance-changed` | `invoiceId`, `state` (`unpaid`, `partlyPaid`, `paid`, `overpaid`; Invoicing has no `overpaid`, B2), `grandTotal`, `paidAmount`, `outstanding`, `currency`, `version`; with B4 also `creditedTotal` (zero or negative): what is due is `grandTotal + creditedTotal`, and `outstanding` is what is due less what was paid, never below zero |
| `payments.invoice.paid` | `invoiceId`, `invoiceNumber`, `sellerId`, `grandTotal`, `paidAmount`, `currency`, and the `paymentId`, `kind` and `paidAt` of the record that moved the balance into `paid` or `overpaid` (usually a payment; for the reversal of a refund, `paidAt` is the time of that correction); all three are absent when a credit note settled it (B4) |

An optional value that is absent (`invoiceId`, the three codes, and in `payments.invoice.paid` also `paymentId`, `kind` and `paidAt` when a credit note settled the invoice) is omitted, not null.

Amounts in events are **signed** as in section 3: a consumer that adds up the amounts of the records of an invoice gets the sum paid.

**Consumed:** `invoicing.invoice.confirmed` (P7, B2) and `invoicing.credit-note.confirmed` (B4).

## 8. Out of scope for v1

- Importing bank statements and matching payments automatically, payment gateways and their incoming webhooks, reminders and dunning.
- Payments of purchase invoices, and balancing a cash desk.
- A payment that covers several invoices.
- Issuing credit notes: a refund is money given back, not a correcting document. Invoicing issues the document (B4).
- Any country's fiscal registration. It is a module of its own that consumes the events.

## 9. Operations and settings

All operations are tenant-scoped, under `/api/v1`, and follow the [API conventions](../../spec/api-conventions.md).

| Operation | Method and path | Permission |
|---|---|---|
| List and read records | `GET /payments`, `GET /payments/{paymentId}` | `Payments.Payments.Read` |
| Record a payment | `POST /payments` with `sellerId`, `method`, `paidAt`, `amount`, `currency` and optionally `invoiceId`, `channel`, `accountingAmount`, `locationCode`, `registerCode`, `receiptNumber`, `note` | `Payments.Payments.Record` |
| Refund a payment | `POST /payments/{paymentId}/refunds` with `method`, `paidAt`, `amount` and optionally `channel`, `locationCode`, `registerCode`, `receiptNumber`, `note` | `Payments.Payments.Refund` |
| Reverse a payment or a refund | `POST /payments/{paymentId}/actions/reverse` with `paidAt` and optionally `note`; answers with the reversal | `Payments.Payments.Reverse` |
| Read balances | `GET /payment-balances` (`filter[invoiceId]`, `filter[state]`), `GET /payment-balances/{invoiceId}` | `Payments.Payments.Read` |

The three `POST` operations require `Idempotency-Key` (R4). A balance's `id` is the invoice's id. An invoice with no balance (P6) is not in the list, and reading it answers `404`.

The channel defaults (H1, H2) are settings of type `string` and scope `tenant`, one per method, named `Payments.DefaultChannel.<Method>` (for example `Payments.DefaultChannel.BankTransfer`), with the value `inPerson`, `remote`, `postalCollection` or `none`. The declared default is `inPerson` for `Cash`, `remote` for `BankTransfer` and `none` for every other method. The settings contract checks only the type of a value, so the module reads **any other value as `none`**: a mistyped value is never recorded as a channel, and a request without a channel is refused (H1).

## 10. Decisions of the design

1. **Immutable records.** A correction is a reversal, so the history of what was received is complete.
2. **The balance is kept here, the paid state is also on the invoice.** Invoicing shows it without depending on this module (B2).
3. **The channel is a stated fact.** It is never guessed from a method that cannot tell it (H1).

## 11. Open questions

- Where the host records which module may call the write of Invoicing K3 is decided with the build of K3.
- Invoicing's Contracts offer no lookup of a seller yet; R1 and R3 need one ([Invoicing](invoicing.md), K4, added with this document).
- Whether the payment state can be set in the same transaction as the payment when both modules share one host and database is to be measured in the build. Delivery through the outbox (B2) is correct either way.

## 12. Enforced by

The module does not exist yet, so every check below is **planned, not running**. The tests are in the module's repository, each tagged with the requirement it proves, and `scripts/requirements-check.mjs` runs there with `--fail-on-missing` ([how](README.md)). The hub's conformance suite has no tests for add-on modules. A requirement that is not listed has **no check yet**.

| Requirement | Check |
|---|---|
| P1 to P8, R4 | Domain tests, and HTTP tests of the module on PostgreSQL and SQL Server |
| R1 to R3, H1, H2 | Domain and acceptance tests |
| B4 and the amount due of P5 | **Planned, not running**: domain, acceptance and HTTP tests (.NET and Kotlin); needs the Invoicing release that gives the credited total |
| X1 | A contract test with two writers, on PostgreSQL and SQL Server |
| B1, B2, K1, K2 | Acceptance tests of the events, of repeated and reordered delivery, and of the Contracts |
| X2 | The platform's tenant-isolation and permission checks |
| A1, B3 | **Planned**: acceptance tests of the module's HTTP API |
| H3 | **Planned**: tests of the screens in the frontend package |
