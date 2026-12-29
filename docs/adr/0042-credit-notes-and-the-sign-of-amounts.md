# ADR 0042: A credit note is its own document to everyone outside Invoicing, and its amounts are negative

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

A confirmed invoice cannot be changed, so it is corrected by another document: a credit note (in Czech law a corrective tax document). The [Invoicing PRD](../prd/invoicing.md) specifies it (CN1 to CN12). Two choices are hard to reverse once data is stored and other modules read it: what the document is to the rest of an application, and which sign its amounts have. Other modules already read invoices through `Contracts` and subscribe to `invoicing.invoice.confirmed` ([ADR 0009](0009-cross-module-references.md)); none of them knows that a second kind of document exists.

## Decision

1. **One stored entity with a document type.** A credit note is a row of the invoice table with `documentType` `creditNote` and a reference to the invoice it corrects. It shares numbering, VAT rows, the snapshot, printing and audit.
2. **Separate everything outside the module.** A credit note has its own operations, permissions, lookup and events (`invoicing.credit-note.*`). The invoice operations, `IInvoiceLookup` and the `invoicing.invoice.*` events never return or announce one. An existing consumer therefore cannot take a credit note for an invoice; a consumer that needs both asks for both.
3. **Amounts are signed differences.** Quantities, line totals, VAT rows and totals of a credit note are negative where they reduce the invoice, in the database, the API, the print, the lookup and the events. Unit prices and rates keep their sign. Adding the documents gives what remains, with no rule about types, as the payment records of the [Payments PRD](../prd/payments.md) already do.

## Alternatives

- **A type that existing consumers must filter.** Publishing `invoicing.invoice.confirmed` with a `documentType` is smaller to build, but every consumer written before the change would treat a credit note as a sale until it is updated: Payments would open a balance for it. A new version of the event type would stop them receiving anything.
- **Positive amounts with a type that gives the direction**, as some exchange formats do (EN 16931 has a type code for a credit note). Every sum, query and screen then has to know the type, and forgetting it adds what should be subtracted. An export to such a format flips the sign at its edge.
- **A table of its own.** It repeats lines, VAT rows, snapshot, numbering and printing, and the unique number per seller would span two tables.

## Consequences

- A module that reports turnover or VAT must read the credit notes as well as the invoices. It does not receive them without asking.
- An invoice keeps the total credited against it, so a consumer of one invoice needs no second lookup to know what remains.
- A document that raises an amount (a debit note) is not decided here. It would be a further document type, and positive amounts fit the convention.
