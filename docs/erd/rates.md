# ERD: Rates

- **Module:** `rates`
- **PRD:** [Rates](../prd/rates.md). Requirement ids (L3, Q2 and so on) refer to it.
- **Status:** Draft
- **Date:** 2026-12-10

## 1. Diagram

```mermaid
erDiagram
    ExchangeRate {
        uuid id
        uuid tenantId
        date date
        text source
        text currency
        int amount
        decimal rate
    }
    FetchedFile {
        text source
        date requestedDate
        text body
        timestamp fetchedAt
    }
```

The two tables have **no foreign key** between them or to another module. `ExchangeRate` is tenant data. `FetchedFile` is an infrastructure table of the module, like the outbox and idempotency tables: it holds the public files as published, no tenant data, has no API and no screen.

## 2. Conventions

`ExchangeRate` has the platform's usual columns: `id` (uuid, time-ordered), `tenantId` (part of every unique index; every query filters by it), `createdAt`, `updatedAt`. It has no `version` and no `legacyId`: no user changes a rate.

## 3. Tables

### ExchangeRate

| Column | Type | Null | Notes |
|---|---|---|---|
| `date` | date | no | The publication date of the list (a calendar date, no time zone) |
| `source` | text(20) | no | `cnb` or `ecb` |
| `currency` | text(3) | no | ISO 4217, upper case |
| `amount` | int | no | Units the rate is for (1, 100 or 1000), as published (L6) |
| `rate` | decimal(18,6) | no | As published; ČNB: CZK per `amount` units; ECB: units per 1 EUR |

Constraints: `source` in its set; `amount` greater than 0; `rate` greater than 0.
Indexes: unique `(tenantId, date, source, currency)` (L3: the natural key a load upserts by); `(tenantId, source, currency, date)` for "the last rate on or before a date" (Q2).

### FetchedFile

| Column | Type | Null | Notes |
|---|---|---|---|
| `source` | text(20) | no | |
| `requestedDate` | date | no | The date the run asked for |
| `body` | text | no | The public file as received |
| `fetchedAt` | timestamp (UTC) | no | |

Primary key `(source, requestedDate)` (L7). No `tenantId`: a run in a tenant's context reads and writes it without breaking fail closed, because it holds no tenant data ([spec/tenancy.md](../../spec/tenancy.md) section 4 is about tenant-scoped data). The first run that fetches inserts the row; a run that loses the insert reads the stored one, so two instances that fetch at the same moment cost one extra call at most.

A body whose publication date **is** the requested date is stored, so every later run of the same source and day reads it instead of calling the source (L7). A body whose publication date is not the requested one is stored **only when the requested date is not a working day of the source** (then the previous list is the answer for that day). On a working day it is not stored, so the next attempt fetches again (L5), for each tenant's run until the list is published (L7). Old rows may be pruned after a configured period; the rates are already copied into the tenants' tables.

## 4. Lookups

| Lookup | Served by |
|---|---|
| List with filters, newest first | `(tenantId, date, source, currency)` |
| Rate on a date (Q2) | `(tenantId, source, currency, date)`, the greatest `date` not after the asked one |
| Fetched file of a source and day | the primary key of `FetchedFile` |

## 5. Notes for the implementations

- **`FetchedFile` is not an entity of the module**: the manifest does not declare it under `entities`, it has no operation, and it is written by the module's own infrastructure code, like the outbox and idempotency tables. The load jobs are `perTenant` and may use it because it holds no tenant data.
- **The calendar `targetDays`** is registered by the module (weekdays except the TARGET closing days: 1 January, Good Friday, Easter Monday, 1 May, 25 and 26 December). It is not a built-in calendar of [spec/jobs.md](../../spec/jobs.md) section 6.
- **Writes** go through the module's application services, so the audit log records creations; a rerun that changes nothing writes nothing (L3).
- **Databases:** PostgreSQL and SQL Server (.NET), PostgreSQL and MySQL (Kotlin). `body` is the large text type of each product.
