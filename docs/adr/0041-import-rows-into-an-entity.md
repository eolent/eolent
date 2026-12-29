# ADR 0041: Import: many records of one entity in one request, checked first

- **Status:** Accepted
- **Date:** 2026-12-29
- **Plan:** `EXCEL-IMPORT-PLAN.md` in the strategy repository (merged 2026-12-29; decisions IM1 to IM9 accepted by David).

## Context

People who start using an application have their records in a spreadsheet. Typing them one by one is what stops them. A client can call create once per row, but it cannot run the server's rules without writing, and a failure in the middle leaves half a register.

## Decision

1. **The manifest flag `import: true` is the switch**, per entity, with the permission `Module.Plural.Import`, needed together with the create permission (IM3). The contract is [spec/import.md](../../spec/import.md).
2. **One collection action takes rows**, not a file. A client reads the spreadsheet, so no backend parses one, and a program or an agent can call the same operation (IM5).
3. **A check runs the real rules and writes nothing.** A create writes all rows or none (IM1).
4. **A row whose key exists is skipped**, never changed, so a second upload creates nothing. Changing records by import is not part of this decision (IM2).
5. **The server turns the name of a linked record into its id**, by the linked entity's key, else by the property that names it, among records the caller can see (IM9).
6. **The default limit is 5,000 rows** per request, set by the operator (IM4).
7. **It is free.** Like export, it is not on the [list of planned commercial add-ons](../free-and-commercial.md#planned-commercial-add-ons); the import of the CRM add-on is named there among the parts that stay free. IM6 to IM8 of the plan (which new entities get it, the order of the backends and the timing) are not part of the contract.

## Consequences

- A backend needs one unit of work around many creates and a way to roll it back for a check. Today each use case opens its own. If a backend cannot do this without leaving a row, an event, an audit entry or a used number behind, the contract comes back to be decided again before anything is built on it.
- Two item codes are added to the error format, `Eolent.Validation.Duplicate` and `Eolent.Validation.Ambiguous`, and an optional `count` to the audit entry.
- An entity whose create has an effect that the unit of work cannot undo, such as a call to an outside service, cannot offer import.
- Large loads from an old system (millions of rows, several tables, old ids) are not this operation.

## Alternatives considered

- **The client creates row by row.** Rejected: no check without writing, and no all or nothing.
- **The server takes the file.** Rejected: a file parser and a library on each backend, for one kind of file.
- **Import the good rows and report the rest.** Rejected: half a register is harder to repair than a file.
