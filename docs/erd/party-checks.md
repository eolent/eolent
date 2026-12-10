# ERD: Party checks

- **Module:** `party-checks`, tenant-scoped
- **PRD:** [Party checks](../prd/party-checks.md). Requirement ids refer to it.
- **Status:** Draft
- **Date:** 2026-12-10

## 1. Diagram

```mermaid
erDiagram
    PartyCheck {
        uuid id
        uuid tenantId
        uuid companyId
        text provider
        text number
        timestamp checkedAt
        text result
        text registerName
        text registerAddress
        text error
        timestamp createdAt
    }
```

`companyId` is the id of a company of the [Parties](../prd/parties.md) module: **no foreign key** and no join across modules ([ADR 0009](../adr/0009-cross-module-references.md)). The module reads the company through the Parties Contracts.

## 2. Conventions

The platform's usual columns: `id` (uuid, time-ordered), `tenantId` (first in every index; every query filters by it), `createdAt`. A row is written once and never changed, except by erasure (below), so there is no `version`.

## 3. Table

### PartyCheck

| Column | Type | Null | Notes |
|---|---|---|---|
| `companyId` | uuid | no | The company in Parties |
| `provider` | text(10) | no | `vies` or `ares` |
| `number` | text(50) | yes | The number that was checked, as sent; null only after the company was erased |
| `checkedAt` | timestamp (UTC) | no | |
| `result` | text(12) | no | `valid`, `invalid`, `unavailable` |
| `registerName` | text(500) | yes | As returned |
| `registerAddress` | text(1000) | yes | As returned |
| `error` | text(200) | yes | A short reason for `unavailable` (never a stack trace or a body) |

Constraints: `provider` and `result` in their sets.
Indexes: `(tenantId, companyId, provider, checkedAt)` for the last result of a company (R2); `(tenantId, result, checkedAt)` for the list with the result filter (R3) and for the retry and re-check jobs. Those jobs select by the **newest row** of each company and provider, never by any older row with the result, so a company whose later check succeeded is not retried.

## 4. Rules of the application

- The **state** of a company with a provider is its newest row. The event `party-checks.check.invalidated` is published when a new `invalid` row follows a `valid` row as the latest row **that is not `unavailable`** for the same company, provider and number, in the same unit of work as the row (R4).
- A number that changed starts a new state: the old rows stay as history.
- **Erasure:** on `parties.company.erased` the module clears `number`, `registerName`, `registerAddress` and `error` of that company's rows (R5): for a sole trader a VAT or registration number identifies a person, and Parties clears the company's own numbers the same way. The module subscribes to this event besides `created` and `updated`.
- **Deactivated and erased companies** are never checked: an event handler, *Check now* and both jobs read the company's state through the Parties Contracts first and skip it (R5), so no subscription to `deactivated` or `reactivated` is needed.
- Old rows may be pruned after a configured period, keeping, for each company, provider and number, the newest row and the newest row whose result is not `unavailable`. The comparison of R4 and the job selection therefore work from the retained rows.
