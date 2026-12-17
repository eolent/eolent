# PRD: Fiscal registration, Czech Republic (`fiscal-cz`)

- **Module:** `fiscal-cz`
- **Status:** Draft
- **ERD:** not written yet
- **Code:** not built yet. Planned: `eolent-fiscal-cz-dotnet` (the sidecar), `eolent-fiscal-cz-react` (the screens) and, after them, `eolent-fiscal-cz-kotlin`. There is no catalog entry before the first release.
- **Date:** 2026-12-16
- **Decision:** [ADR 0030](../adr/0030-fiscal-cz-contact-payments-own-outbox-sidecar-only.md)
- **Depends on:** nothing it can call. It knows [payments](payments.md) only through the events `payments.payment.received`, `.refunded` and `.reversed` and their [data schemas](../../modules/events/), and [invoicing](invoicing.md) only through what those events carry, per [ADR 0009](../adr/0009-cross-module-references.md). It is optional: Invoicing and Payments work the same without it.
- **Used by:** nobody. It publishes events for operators and for people who watch the registration.
- **Sources (public):** the documents "Dokumenty k EET 2.0" on `eet.gov.cz` (the interface description, the WSDL and XML schema of interface 4.1, the item description with examples) and act no. 180/2026 Sb. ("the act"). Only the Czech texts are binding. The operator's access documents for the production and test systems are not public; the values the code needs from them (addresses, windows, limits) are **deployment configuration** and are written nowhere in this repository.

## 1. Purpose

From **2027-01-01** a Czech taxpayer reports each **contact payment** it receives to the tax authority (EET 2.0), signed with the taxpayer's certificate and sent as a SOAP message, and gets back an acknowledgement code (POK). This module does that for a seller of Invoicing, so that an application built on Eolent can meet the duty without a change to its invoicing.

It does four things: it decides which payments are registered sales, it keeps them in a **sale outbox** of its own, it sends each one with retries until the authority answers, and it shows people what was acknowledged, what failed and what is overdue.

## 2. Users

| Who | What they do |
|---|---|
| Counter staff | Take payments; see the POK of a payment |
| The tenant administrator | Enables a taxpayer, enters its units, points of sale and certificate, and tests the connection |
| The person who watches the registration | Sees sales that wait, are overdue, were rejected or acknowledged late, and resends after a fix |
| A cash register without Payments | Registers a sale directly through the API |
| The operator | Watches the alerts, renews certificates once a year, keeps the sidecar running |

## 3. Concepts

- **Contact payment.** What the act registers (§ 5, § 6): a payment made in personal contact with the taxpayer, or at the taxpayer's premises or vehicle while goods or services are delivered. The form of payment hardly matters: cash, a card on a terminal, a QR payment at the counter and cash to the taxpayer's own or a hired driver are all contact payments. An invoice paid later from home by transfer, or by card in an e-shop, is not.
- **Channel, not method.** Whether a payment is registered depends on its **channel** (`inPerson`, `remote`, `postalCollection`, as [payments](payments.md) defines them), never on its **method**. The method is recorded; a QR payment is registered when it was paid on the spot and not when it was paid from the invoice at home.
- **Registered sale.** One entry of the sale outbox: a payment, a refund or a reversal that is reported, with the six values that identify it to the authority and its state.
- **Taxpayer, registration unit, point of sale.** The configuration the message needs: the taxpayer's EIČ (`eic_popl`), the unit (`id_jednotky`) and the point of sale (`id_pokl`).
- **Environment.** `playground` (the authority's test system) or `production`. A taxpayer is in one of them; the address of each is deployment configuration.
- **POK.** The acknowledgement code the authority returns for an accepted sale.
- **Sidecar.** The module runs as a service of its own, with its own database, beside the application that publishes the events.

## 4. Requirements

### What is registered

- **F1.** A payment event creates a registered sale only when its channel is `inPerson`, its taxpayer is enabled and its method is not `offset` (a set-off is not a payment of money). A `remote` or `postalCollection` payment, and one of a seller that no enabled taxpayer covers, creates none and is not an error.
- **F2.** Each payment, refund or reversal is its own sale, with its own time. A deposit and a balance are two sales; the invoice's paid state does not matter here.
- **F3.** A **refund** or a **reversal** creates a sale only when its own channel is `inPerson` and the sale of the record it points at exists in this module. Its amount keeps the sign of the event, so a refund and the reversal of a payment are negative sales, and the reversal of a refund is a positive one. A refund of a payment that was never a registered sale (a remote one) is not registered; the item description allows skipping it.
- **F4.** The time of the sale (`dat_trzby`) is the event's `paidAt`: when the money was received, or when the payment order was given if that was earlier. It is written in the taxpayer's local time with its offset, to the whole second. The invoice's calendar dates are never the time of a sale.
- **F5.** The amount of the sale (`celk_trzba`) is in CZK with exactly two decimals. For a payment in CZK it is the amount of the event. For a payment in another currency it is the event's accounting amount when the accounting currency is CZK: for a payment with an invoice that is the amount at the invoice's conversion rate, rounded half away from zero as Invoicing rounds, and for a payment without an invoice it is the amount the caller stated to Payments (its R3). A payment in another currency of a seller whose accounting currency is not CZK is **rejected** with a message that says why. The amount is below 100 000 000 in absolute value and is never written as `-0.00`.
- **F6.** The sale's number (`porad_cis`) is `<invoice number>/<n>`, for example `2027-000123/1`, where `n` counts the registered payments, refunds and reversals of that invoice, from 1, and the module owns the counter. A sale of a payment without an invoice carries the receipt number the event brings. The number has at most 25 characters of `[0-9a-zA-Z.,:;/#\-_ ]`, so an invoice number has at most 21; one that does not fit is shown as a configuration error when the taxpayer is enabled, and a sale that would need `n` above 999 is rejected with a message. Gaps in the numbers are allowed.
- **F7.** The unit and the point of sale of a sale come from the payment when it carries them (its location and register codes), otherwise from the taxpayer's defaults.

### The sale outbox

- **O1.** A sale is stored first, **in the same transaction** as the incoming event or the API call that creates it, and is sent afterwards by a job. Nothing calls the authority inside a request.
- **O2.** A payment id creates at most one sale: an event that arrives twice, or is resent by a person, creates nothing more.
- **O3.** The database enforces that the six values that identify a sale to the authority (`eic_popl`, `id_jednotky`, `id_pokl`, `porad_cis`, `dat_trzby`, `celk_trzba`) are unique per tenant and environment. A call that would repeat them creates nothing and answers `409 Conflict` with the existing sale. Only an exact match of all six is a duplicate.
- **O4.** A sale stores the signed request and the answer of every attempt, so a person can see what was sent and received, for as long as the tax rules require records to be kept.

### Sending and retries

- **T1.** The first attempt of a sale is sent with `prvni_zaslani` true. Every later attempt carries `false`, a **new** `uuid_zpravy` and a new `dat_odesl`, and the same six values.
- **T2.** A **transient failure** (error code `-1`, an HTTP 5xx, a timeout, no answer, or a connection, DNS or TLS error) puts the sale in `retryWait`. It is tried again after 30 seconds, 2 minutes, 10 minutes and then every 30 minutes, with jitter, **without a fixed end**.
- **T3.** A **final error** (codes `2`, `3`, `4`, `6`, `7`, `8`, or a failed local check) puts the sale in `rejected`. It is never retried by itself. A person fixes the data or the configuration and resends it (A2); the sale goes back to `pending` and keeps its six values. Its next attempt is a repeat like any later one: `prvni_zaslani` false and a new `uuid_zpravy` (T1). The error codes are those of the authority's `Chyba` and the warning codes 1 to 7 are those of its separate `Varovani`; they are two namespaces and never mix.
- **T4.** The timeout of a call is the taxpayer's response-time limit, at least 2 seconds (§ 19; the default is 5).
- **T5.** Before a call, **local checks** reject what the authority would reject: the masks and characters of the values, the format of the amount and of the time, the size of the message (at most 12 kB), and a certificate that has not expired and whose common name is the taxpayer's EIČ. A rejection by a local check makes no network call.
- **T6.** The module sends a sale as soon as it is stored, and also sweeps for waiting sales every 15 seconds. It does not collect sales for later.
- **T7.** One sender at a time handles a sale. A sale claimed by a sender that crashed becomes claimable again when its claim expires.
- **T8.** The answer is checked: when it carries the attempt's `uuid_zpravy` it equals it, and the signature of an acknowledgement verifies against the authority's certificate chain and subject. Warnings (the `Varovani` codes 1 to 7, not the error codes of T2 and T3) do not stop an acknowledgement; they are stored and shown. An answer that is not an acknowledgement of this attempt (its `uuid_zpravy` is another one, or its signature, chain or subject does not verify) is treated as no answer: a transient failure as in T2, never an acknowledgement and never a final error.
- **T9.** Which answer counts depends on the environment:

  | Environment | Mode | Answer | The sale becomes |
  |---|---|---|---|
  | production | operational | an acknowledgement without the test mark, a POK that does not end in `-ff` | `acknowledged` |
  | production | operational | the test mark, or a POK ending in `-ff` | `rejected`, and an alert: a wrong address is configured |
  | playground | operational | an acknowledgement with the test mark and a POK ending in `-ff` | `acknowledged`, marked as playground, never shown as a valid code |
  | playground | operational | anything else | `rejected`, wrong address |
  | either | verification (a connection test, no sale) | error `0` | the test reports that the connection works, with its warnings |
  | either | verification | any other error | the test reports the code and text |

  A sale is never sent in verification mode.
- **T10.** A sale that is not acknowledged **12 hours** after its time, and again after **40 hours**, publishes `fiscal-cz.sale.overdue`, so that a person acts before the 48 hours of § 20. A sale acknowledged later than 48 hours after its time is marked `late` in the list.
- **T11.** After an outage of the authority the waiting sales are sent at a configured rate, so that the backlog does not look like an attack.

### Input and reconciliation

- **I1.** The module receives the events by webhook, at an endpoint with the tenant in its address and outside the user API's authentication, as [spec/events.md](../../spec/events.md) sections 9 and 10 require. It verifies the signature, takes the tenant from the address, and handles each event id once.
- **I2.** A reconciliation job, hourly and after start-up, lists **all records** (payments, refunds and reversals) of every enabled taxpayer's seller of the last 72 hours from the Payments API, applies F1 to F7 to each as for an event, and creates the sales that are missing. A refund or a reversal whose original has no sale yet is created after the sale of its original, which the job creates first when the original is inside or before the window. O2 keeps it safe to run beside the webhooks. It covers a sidecar that was down longer than the 24 hours for which a webhook delivery is retried, for refunds and reversals as much as for payments.

### Configuration and certificates

- **C1.** A **taxpayer** has the seller id, `eic_popl`, the environment, an enabled flag, an optional authorising taxpayer and multi-taxpayer flag, and the response-time limit. Enabling it checks the certificate's common name against the EIČ and runs a verification-mode send.
- **C2.** A **registration unit** has `id_jednotky` (1 to 999 999 999) and a name; a **point of sale** has `id_pokl` (1 to 20 characters of the mask in F6) within a unit. A unit number that breaks the authority's soft rule (at least two digits, the last one from 1 to 4) is saved with a **warning**, never refused.
- **C3.** The taxpayer's **certificate** (a PKCS#12 file) and its password are two **secret settings** ([ADR 0020](../adr/0020-secret-settings.md)) per taxpayer and environment. They are never returned by the API, never written to a log, an event or an audit change, and never part of an event.
- **C4.** A daily job publishes `fiscal-cz.certificate.expiring` 30 days and 7 days before a certificate expires. A taxpayer certificate is valid for 366 days, so this is a yearly duty.

### Operations and permissions

- **A1.** A user lists and reads sales, with the state, POK, errors, the late and overdue marks and the attempts, filtered by taxpayer, state and date.
- **A2.** A user resends a `rejected` sale after a fix.
- **A3.** A cash register that does not use Payments registers a sale directly with the amounts, the time, the number, the unit and the point of sale. The call needs an `Idempotency-Key`, answers `202` with the sale's id, and an optional `wait` of a few seconds answers with the POK when it arrives in time. The same key and body returns the first answer, the same key and another body is `422`.
- **A4.** A user keeps taxpayers, units and points of sale, and tests a taxpayer's connection.
- **X1.** The rules that span sales (O2, O3, the `n` of F6, one sender per sale) hold when requests and jobs run at the same time.
- **X2.** A user sees and changes only what their permissions allow, in their tenant.

## 5. Lifecycle

| Entity | States | Transitions |
|---|---|---|
| Registered sale | `pending`, `sending`, `retryWait`, `acknowledged`, `rejected` | `pending` → `sending` when claimed; `sending` → `acknowledged` on an accepted answer, → `retryWait` on a transient failure (also when a claim expires), → `rejected` on a final error; `retryWait` → `sending` when its next attempt is due; `rejected` → `pending` when a person resends it |
| Taxpayer | disabled, enabled | enabling needs a good certificate and a passed connection test |

A sale never leaves `acknowledged`.

## 6. Permissions

All permissions follow the [permission contract](../../spec/permissions.md).

| Permission | Allows |
|---|---|
| `FiscalCz.Sales.Read` | list and read sales and their attempts |
| `FiscalCz.Sales.Register` | register a sale directly (A3) |
| `FiscalCz.Sales.Resend` | resend a rejected sale (A2) |
| `FiscalCz.Settings.Manage` | keep taxpayers, units, points of sale and certificates, and test a connection |

## 7. Events

| Event | Direction | `data` |
|---|---|---|
| `payments.payment.received`, `.refunded`, `.reversed` | consumed, by webhook (I1) | the schemas [payments-payment-received](../../modules/events/payments-payment-received.schema.json), [-refunded](../../modules/events/payments-payment-refunded.schema.json) and [-reversed](../../modules/events/payments-payment-reversed.schema.json) |
| `fiscal-cz.sale.acknowledged` | published | the sale's id, taxpayer, six values, POK, environment and whether it was late |
| `fiscal-cz.sale.rejected` | published | the sale's id, taxpayer, the error code and text, and whether a local check rejected it |
| `fiscal-cz.sale.overdue` | published | the sale's id, taxpayer, its time and whether it is the 12-hour or the 40-hour alert |
| `fiscal-cz.certificate.expiring` | published | the taxpayer, the certificate's expiry and the days left |

No event carries a certificate, a password or a person's name. Their data schemas are fixed with the module's manifest in its first release.

## 8. Operations

All operations are tenant-scoped, under `/api/v1`, and follow the [API conventions](../../spec/api-conventions.md). The module is served by its own host.

| Operation | Method and path | Permission |
|---|---|---|
| List and read sales | `GET /fiscal-cz/sales`, `GET /fiscal-cz/sales/{id}` | `FiscalCz.Sales.Read` |
| Resend a rejected sale | `POST /fiscal-cz/sales/{id}/resend` | `FiscalCz.Sales.Resend` |
| Register a sale directly | `POST /fiscal-cz/sales` with `Idempotency-Key` | `FiscalCz.Sales.Register` |
| Taxpayers, units, points of sale | `GET`, `POST`, `PATCH` under `/fiscal-cz/taxpayers`, `/fiscal-cz/units`, `/fiscal-cz/points-of-sale` | `FiscalCz.Settings.Manage` |
| Test a connection | `POST /fiscal-cz/taxpayers/{id}/test` | `FiscalCz.Settings.Manage` |

The incoming endpoint of I1 is `POST /webhooks/fiscal-cz/{tenant}/payments`, outside this API.

Jobs: send pending sales (started for each sale, and the 15-second sweep), reconcile (I2), overdue sales (every 15 minutes), certificate expiry (daily).

## 9. Out of scope for v1

- **In-process hosting.** The module runs only as a sidecar.
- Printing the POK on a receipt: the act has no such duty that we found; the POK is shown in the sales list.
- Vouchers and prepaid means (`urceno_cerp_zuct`, `cerp_zuct`) beyond what a direct call carries; nothing in Invoicing or Payments produces them.
- Renewing a taxpayer's certificate automatically through the authority's API.
- A point-of-sale application, and the fiscalisation of another country (the name leaves room for a `fiscal-sk` of its own).
- A cut-down first step for 2027-01-01: there is no hard date for this module, so it is built whole.

## 10. Decisions of the design

1. **Contact payments, not invoices.** The act registers the payment and the way it was made; the invoice is only a source of numbers.
2. **A sidecar of its own, fed by webhooks.** Invoicing and Payments stay unaware of EET, and the module's outages and certificates are its own.
3. **Its own outbox and retries**, because the authority can be down for hours and a sale has to survive it: the state is in the database, not in a queue that can lose it.
4. **One sale per payment.** A sale is never merged, split or recalculated afterwards.
5. **The channel is a stated fact** that Payments records (its H1); this module never guesses it from the method.
6. **Foreign currency is converted at the invoice's rate** (F5), as the item description points to the general conversion rules for income; the open point below decides whether that is right for every taxpayer.
7. **Kotlin follows .NET** (section 11).

## 11. Kotlin

The design, this PRD and the test vectors are shared; the code is written twice. The vectors are a fixed sale with its key and time, the canonical `soap:Body`, its digest and signature value (RSA-SHA256 with PKCS#1 v1.5 is deterministic, so both stacks must produce the same bytes), and recorded answers: an acknowledgement, each error, warnings and a POK ending in `-ff`. They are in the hub's conformance material, [`conformance/fiscal-cz`](../../conformance/fiscal-cz/README.md). The Kotlin sidecar is built after the .NET one and can run beside a .NET application that has Payments, because it needs only the webhooks.

## 12. Risks

- **A seconds-late relay.** A sidecar fed by webhooks registers a counter sale seconds after it happens, and § 16 says "at the latest when the sale occurs". The item description accepts a central server that relays without accumulating messages for no reason. Mitigation: the sale is sent at once (T6); the legal answer is an open point.
- **The wrong channel.** A wrong channel either reports a remote payment (harmless but noisy) or misses a contact payment (a breach). Mitigation: Payments' defaults by method and its refusal of a request that has no default; a report of `inPerson` payments of enabled sellers without an acknowledged sale.
- **A lost delivery.** The two legs are not equally robust: a webhook delivery is retried for at least 24 hours, the authority for as long as it takes. Mitigation: I2, and the alert of the webhooks module for a paused subscription.
- **XML signatures are easy to get subtly wrong.** Mitigation: the shared vectors and a run against the test system.
- **Certificates last a year.** Mitigation: the common-name check, C4 and the alerts.
- **Silent drops** by the authority look like timeouts. Mitigation: the backoff, T11 and the 12 and 40-hour alerts.
- **Access documents that are not public.** Mitigation: their values are deployment configuration and appear in no repository.

## 13. Open points

Both gate the use in **production**; neither blocks the build or the test system.

1. **When a relay is on time.** Whether a relay a few seconds late satisfies § 16 for an `inPerson` payment at a counter, to be answered by a tax adviser. Until it is recorded here, the module is not used in production for such payments.
2. **Foreign currency.** Whether the invoice's conversion rate (F5) is the right one for every taxpayer, for example one that uses a fixed rate for a period, to be answered by the same adviser.

Smaller points are settled in the build and recorded here: that a certificate of a few kilobytes fits the settings store, the length of time records are kept (O4), the format of invoice numbers that F6 allows, and whether the frontend kit has an extension slot for a POK badge on a payment or an invoice.

## 14. Enforced by

The module does not exist yet, so every check below is **planned, not running**. The tests will be in the module's repositories, each tagged with the requirement it proves, and `scripts/requirements-check.mjs` will run there with `--fail-on-missing` ([how](README.md)). The event data of Invoicing and Payments is already checked in this hub (`scripts/module-events-schema.test.mjs`). A requirement that is not listed has **no check yet**.

| Requirement | Check |
|---|---|
| F1 to F7 | Domain tests with the [sample events](../../conformance/fiscal-cz/fixtures/sale-derivation.json) of the shared vectors, which are checked here against the event schemas |
| O1 to O3, X1 | Persistence tests and a contract test with two writers on PostgreSQL and SQL Server |
| T1 to T3, T7 to T11 | The hub's [conformance material](../../conformance/fiscal-cz/README.md): a fake authority, answer vectors and fake-clock scenarios, self-checked here by `npm run validate`. **Planned**: each sidecar runs them against its own scheduler and client |
| T4 to T6 | Domain tests and client tests |
| Signature, canonical body | The [signature vectors](../../conformance/fiscal-cz/vectors/signature.json), recomputed here by `npm run validate`. **Planned**: each stack reproduces them. The message names and namespace are a profile still to confirm against the public XSD ([README](../../conformance/fiscal-cz/README.md#what-is-real-world-and-still-to-verify)) |
| I1, I2 | Acceptance tests with a signed webhook, a redelivery and a sidecar that was down; for I2 the scripted [Payments listing](../../conformance/fiscal-cz/fixtures/payments-listing.json) |
| C1 to C4 | Acceptance tests; a test that no secret reaches a log, an event or an audit change |
| A1 to A4, X2 | Acceptance tests of the HTTP API and the platform's permission checks |
| The rules of ADR 0030 | **Planned**: they are checked by ReviewBot in the module's repositories once they exist; the hub has no code they apply to |
| Production gate | Not a test: the two open points of section 13 are recorded before a production release |
