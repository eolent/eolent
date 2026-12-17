---
id: ADR-0030
# The globs follow the layout of the module layer projects (src/<Module>/<Project>/) in eolent-fiscal-cz-dotnet and the package path of the Kotlin repository; confirm both when those repositories exist.
rules:
  - id: ADR-0030-R1
    severity: error
    appliesTo: ['src/Eolent.FiscalCz/**/*.cs', 'src/Eolent.FiscalCz/**/*.csproj', 'src/**/fiscalcz/**/*.kt']
    text: This rule is only about the fiscal-cz add-on. It must not reference a Payments or Invoicing package, table or type, and it learns of a payment only from the data of the payment events that the hub's event schemas describe.
  - id: ADR-0030-R2
    severity: error
    appliesTo: ['src/Eolent.FiscalCz/**/*.cs', 'src/**/fiscalcz/**/*.kt']
    text: This rule is only about the fiscal-cz add-on. It decides that a payment is a registered sale from the payment's channel and never from its method, and it registers a sale only for the channel inPerson.
  - id: ADR-0030-R3
    severity: error
    appliesTo: ['src/Eolent.FiscalCz/**/*.cs', 'src/**/fiscalcz/**/*.kt']
    text: This rule is only about the fiscal-cz add-on. A call to the tax authority must be made by a job from a stored sale, never inside an HTTP request handler, and a sale must be stored in the same transaction as the event or call that creates it.
  - id: ADR-0030-R4
    severity: error
    appliesTo: ['src/Eolent.FiscalCz/**/*.cs', 'src/**/fiscalcz/**/*.kt']
    text: This rule is only about the fiscal-cz add-on. Every attempt to send a sale must carry a new message uuid and prvni_zaslani true only on the first attempt, and must keep the same six values that identify the sale to the authority.
  - id: ADR-0030-R5
    severity: error
    appliesTo: ['src/Eolent.FiscalCz/**/*.cs', 'src/**/fiscalcz/**/*.kt']
    text: This rule is only about the fiscal-cz add-on. A taxpayer certificate and its password must be kept as secret settings and must never be written to a log, an event, an audit change or an API response.
---

# ADR 0030: fiscal-cz: contact payments, own outbox, sidecar only

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

From 2027-01-01 a Czech taxpayer reports its **contact payments** to the tax authority (EET 2.0, act no. 180/2026 Sb.): each one as a SOAP message signed with the taxpayer's certificate, answered with an acknowledgement code. A sale has to be registered at the latest when it occurs (§ 16); when the authority cannot be reached in time, it is sent without delay once the cause has passed, at the latest 48 hours after the sale (§ 19, § 20).

Four things are not obvious. The act registers the **payment**, not the invoice, and it does so by the way the payment was made: an invoice paid at the counter is registered, the same invoice paid later from home by transfer is not. The authority can be down for hours, so a sale must survive that. The module is wanted by some applications and not by others, and Invoicing must work without it. And the Kotlin implementation has to follow the .NET one without a second design. The [PRD](../prd/fiscal-cz.md) states what the module must do; this record keeps the decisions behind its shape.

## Decision

1. **The module is `fiscal-cz`**, an add-on ([ADR 0013](0013-add-on-modules.md)) with repositories `eolent-fiscal-cz-dotnet`, `eolent-fiscal-cz-react` and later `eolent-fiscal-cz-kotlin`. The name leaves room for the fiscal registration of other countries as modules of their own.
2. **It registers contact payments, decided by the channel.** A payment is a registered sale when its channel is `inPerson` ([payments](../prd/payments.md)). The method is recorded and never decides, because a QR code can be paid on the spot or from the invoice at home. A refund or a reversal of a registered sale made in contact is a negative or positive sale of its own. Each payment is one sale at its own time.
3. **It runs only as a sidecar.** It has its own host and database, the same identity provider and tenant ids as the application, and is fed by webhooks ([ADR 0021](0021-webhooks-in-and-out.md)) from the Payments add-on. It depends on no Payments or Invoicing package ([ADR 0009](0009-cross-module-references.md)): it knows the three events `payments.payment.received`, `.refunded` and `.reversed` through their data schemas in the hub. In-process hosting is not offered, which keeps one deployment to test and to operate.
4. **It keeps its own outbox of sales and its own retries.** A sale is stored in the same transaction as the event or call that creates it, and a job sends it ([ADR 0019](0019-background-jobs-and-the-scheduler.md)); nothing calls the authority inside a request. A transient failure is retried without a fixed end, a final error rejects the sale until a person fixes and resends it, and alerts at 12 and 40 hours come before the 48 hours of the act. Every attempt has a new message id and the same six values, which identify the sale to the authority. The database keeps those six values unique, so a retry or a second call cannot report a sale twice.
5. **A reconciliation job covers the leg that is less robust.** A webhook delivery is retried for at least 24 hours, the authority for as long as it takes; the job lists the last 72 hours of all records (payments, refunds and reversals) of the sellers of enabled taxpayers from the Payments API, applies the same rules as to an event, and creates the missing sales.
6. **Certificates are secret settings** ([ADR 0020](0020-secret-settings.md)): the PKCS#12 file and its password per taxpayer and environment. Expiry is warned of 30 and 7 days before, because a certificate lasts 366 days.
7. **The number of a sale is `<invoice number>/<n>`**, with `n` counted by the module, so every sale of an invoice has its own number and the logical series is easy to show. Gaps are allowed.
8. **Foreign currency is converted at the invoice's rate** when the accounting currency is CZK, and a sale in a case that cannot be converted is rejected with a message. This is a deliberate simplification.
9. **Kotlin follows .NET**, with one design, one PRD and shared test vectors in the hub's conformance suite: the canonical message body, its digest and signature, and recorded answers. The Kotlin sidecar can run beside a .NET application, because it needs only the webhooks.
10. **Values the authority marks as not public are deployment configuration**: its production address, its windows and its limits are in no repository of Eolent. The code knows the environment (`playground` or `production`) and takes the rest from configuration.
11. **Two points gate production**, and are recorded in the PRD before a production release: whether a relay that is seconds late satisfies § 16 for a payment at a counter, and whether the invoice's rate is right for every taxpayer. A tax adviser answers both. They do not stop the build or the test system.

## Consequences

- **Invoicing and Payments know nothing of EET.** An application without the module sees no change.
- **The module's contract is data.** Its input is the event data schemas of Payments, kept in `modules/events` of the hub, and a change to them is a change to a contract with a consumer.
- **A sidecar is one more service** with its database and its key ring, backed up together, and its outage is its own. The reconciliation job and the alerts are what make that acceptable.
- **A relay of a few seconds is a legal question**, not a technical one, and the module cannot answer it. It is the first condition of production use.
- **Not decided here:** the tables (the ERD), automated renewal of certificates, vouchers and prepaid means, printing the acknowledgement code on a receipt.
