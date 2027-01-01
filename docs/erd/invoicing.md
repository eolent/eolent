# ERD: Invoicing

- **Module:** `invoicing`, tenant-scoped (every table has a `tenantId`)
- **PRD:** [Invoicing](../prd/invoicing.md). Requirement ids (N2, I3 and so on) refer to it.
- **Status:** Draft
- **Date:** 2026-12-29

## 1. Diagram

```mermaid
erDiagram
    Seller ||--o{ SellerBankAccount : has
    Seller ||--o{ NumberSeries : numbers
    Seller ||--o{ Invoice : issues
    Invoice ||--o{ InvoiceLine : has
    Invoice ||--o{ InvoiceVatRow : "summed in"
    Invoice |o--o{ Invoice : "corrected by (credit notes)"
    InvoiceLine |o--o{ InvoiceLine : "credited by"
    TaxRate ||--o{ InvoiceLine : "taxed at"
    Product ||--o{ InvoiceLine : "sold as"
    Unit ||--o{ Product : "measured in"
    CustomerGroup ||--o{ PriceList : "has"
    CustomerGroup ||--o{ CustomerSettings : "contains"
    PriceList ||--o{ ProductPrice : "lists"
    Product ||--o{ ProductPrice : "priced in"
```

The customer and the seller's company are **not** tables here: they are ids of Parties companies, held without a foreign key (ADR 0009, rule 1), and every use goes through the Parties lookup. Currencies are ISO codes in text columns. `Invoice` and its parts are the only tables other modules ever learn about, through the Contracts.

## 2. Conventions of every table

| Column | Type | Meaning |
|---|---|---|
| `id` | uuid | Primary key, time-ordered (version 7) |
| `tenantId` | uuid | The tenant; part of every unique index and of every foreign key between tables of this module (the key `(tenantId, id)` exists on every table, as in the Parties ERD) |
| `createdAt`, `updatedAt` | timestamp (UTC) | Maintained by the platform |
| `version` | text | Concurrency token (X1) on every table users change |
| `legacyId` | text(100), null | Identifier in the old system, prefixed with the system (G1). Unique per tenant where not null. Internal |

**Money and numbers.** Amounts are `numeric(14,2)` (the currency's decimals are 2 for every currency the module accepts in v1; a currency with other decimals is refused until a column per currency is justified), quantities `numeric(14,4)`, rates in percent `numeric(5,2)`, the conversion rate `numeric(18,6)`. Currencies are `char(3)` ISO 4217 in upper case. Dates are `date`. Text comparison keys are computed by the application.

## 3. Tables

### Seller

| Column | Type | Null | Notes |
|---|---|---|---|
| `companyId` | uuid | no | The Parties company. No foreign key. Unique per tenant |
| `defaultCurrency`, `accountingCurrency` | char(3) | no | |
| `defaultPaymentTermDays` | int | no | 0 or more |
| `defaultPrintLanguage` | text(10) | yes | |
| `status` | text | no | `active` or `deactivated` |

### SellerBankAccount

`sellerId` (foreign key), `name` (text 100), `iban` (text 34, null), `swift` (text 11, null), `accountNumber` (text 50, null), `isDefault` (boolean), `defaultMarker` (boolean, null: true for the default, null otherwise). At least one of `iban` and `accountNumber` is not null. The table has the key `(tenantId, sellerId, id)`, which the composite foreign key of an invoice's `bankAccountId` references, so an invoice can only point at an account of its own seller. Unique `(tenantId, sellerId, defaultMarker)`: at most one default account per seller. PostgreSQL treats nulls in a unique index as different, and the SQL Server provider of EF Core makes a unique index over a nullable column a filtered one (`WHERE defaultMarker IS NOT NULL`) by convention, so any number of non-default accounts is allowed on both (the same device as the primary address of the Parties ERD; the contract tests prove it).

### NumberSeries

| Column | Type | Null | Notes |
|---|---|---|---|
| `sellerId` | uuid | no | Foreign key |
| `documentType` | text | no | `invoice` or `creditNote` |
| `format` | text(100) | no | Must contain `{counter:N}`; may contain `{yyyy}` |
| `firstCounter` | bigint | no | At least 1 |
| `status` | text | no | `active` or `retired` |
| `activeMarker` | boolean | yes | `true` while active, null once retired: unique `(tenantId, sellerId, documentType, activeMarker)` gives one active series per seller and type (N1) and any number of retired ones (nulls are distinct on PostgreSQL; the SQL Server provider makes the index a filtered one over the non-null marker) |

The counters are kept by the platform's sequence service: a row per key that the service updates inside the transaction of the save (not a database sequence object, so a rollback gives the number back). The key is `invoicing.invoice:<sellerId>:<seriesId>:<year>`, and `invoicing.credit-note:...` for a credit note series (the year `0000` when the format has no `{yyyy}`). A seller never has two series with the same **format**, of either type, active or retired (the application refuses it): the numbers of a format belong to one series for ever, so two counters can never reissue the same number, and the unique number (N3) stays a guard, not a mechanism. The row is created when first needed, idempotently. The table holds the rule; the sequence holds the counter. Legacy numbers (N4) are not in the sequence: the migration starts the new series above the highest of them.

### TaxRate

`name` (text 100), `ratePercent` (numeric 5,2, 0 to 100), `validFrom`, `validTo` (date, null), `isStandard` (boolean), `status`. Check: `validTo` is null or not before `validFrom`. Unique `(tenantId, name)`.

### Unit, Product, CustomerGroup

`Unit`: `name` (text 100), `status`. `Product`: `name` (text 255), `sku` (text 100, null, unique per tenant where not null), `unitId` (foreign key), `status`. `CustomerGroup`: `name` (text 255), `status`. Unique `(tenantId, name)` on `Unit` and `CustomerGroup`.

### CustomerSettings

`customerCompanyId` (uuid, the Parties company, no foreign key; unique per tenant), `customerGroupId` (foreign key, null), `invoicingEmail` (text 320, null).

**Planned (CL1, CL2).** `paymentTermDays` (int, null, 0 to 3650), `creditLimit` (numeric 14,2, null, not negative) and `creditCurrency` (char 3, null), the last two set together.

### PriceList and ProductPrice

`PriceList`: `name` (text 255), `customerGroupId` (foreign key), `validFrom`, `validTo` (date, null), `status`. Check: `validTo` is null or not before `validFrom`.
`ProductPrice`: `priceListId`, `productId` (foreign keys), `currency` (char 3, null: any currency), `currencyKey` (char 3, not null: the code, or `*` for any currency; the application writes it from `currency`), `unitPrice` (numeric 14,2, not negative). Unique `(tenantId, priceListId, productId, currencyKey)`: one price per product, list and currency, and one any-currency price; the key column makes the index the same on both databases (a null would not).

### Invoice

| Column | Type | Null | Notes |
|---|---|---|---|
| `documentType` | text | no | `invoice` or `creditNote`. A credit note is a row of this table (CN1, [ADR 0042](../adr/0042-credit-notes-and-the-sign-of-amounts.md)) |
| `correctsInvoiceId` | uuid | yes | Not null exactly for a credit note: the invoice it corrects (foreign key with the tenant) |
| `reason` | text(1000) | yes | Of a credit note; not null when it is confirmed. A sensitive property (not in the audit log) |
| `creditedTotal`, `creditedTotalAccounting` | numeric(14,2) | no | Of an invoice: the sums of the confirmed credit notes' grand totals, zero or negative (`ck_invoicing_invoice_credited_total`), default 0 (CN9) |
| `sellerId` | uuid | no | Foreign key |
| `customerCompanyId` | uuid | no | Parties company, no foreign key |
| `currency` | char(3) | no | |
| `issueDate`, `taxPointDate`, `dueDate` | date | no | |
| `paymentTermDays` | int | no | 0 or more |
| `printLanguage` | text(10) | yes | |
| `isReverseCharge` | boolean | no | |
| `bankAccountId` | uuid | yes | Foreign key; must belong to the same seller (composite foreign key with `sellerId`) |
| `note` | text(2000) | yes | |
| `conversionRate` | numeric(18,6) | no | To `accountingCurrency`; 1 when the currency is the accounting currency; greater than 0 |
| `accountingCurrency` | char(3) | yes | The seller's accounting currency when the conversion rate was set (PRD I1). Empty in a duplicate whose rate must be set again, and in rows older than this column: a confirmed one of those shows the seller's until it is stamped with it (at the upgrade, or before the seller's first changes), a draft needs its rate set again unless its currency is the seller's accounting currency |
| `status` | text | no | `draft` or `confirmed` |
| `documentNumber` | text(255) | yes | Null for a draft. Unique `(tenantId, sellerId, documentNumber)` where not null (N3) |
| `confirmedAt` | timestamp | yes | Not null exactly when `status` is `confirmed` |
| `totalLines`, `grandTotal` | numeric(14,2) | yes | Null for a draft; in the invoice currency. Negative on a credit note (CN8), as are its accounting totals |
| `totalLinesAccounting`, `grandTotalAccounting` | numeric(14,2) | yes | In the accounting currency |
| `snapshot` | jsonb / nvarchar(max) | yes | The seller and the customer as they were at confirmation (I4): name, registration and tax numbers, address, e-mail, the bank account |
| `snapshotSource` | text | yes | `confirmation` or `migration` (G4) |
| `legacyNumber` | boolean | no | True for an invoice loaded with its old number (N4): the number came from outside the series |

A credit note copies its seller, customer, currency, `conversionRate`, `accountingCurrency`, `isReverseCharge`, `printLanguage`, `paymentMethod` and, at confirmation, the snapshot without the bank account from its invoice (CN2, CN4); its `bankAccountId` is null, `paidAtConfirmation` false, `paymentTermDays` 0, `dueDate` the issue date (not shown) and the payment state columns stay null.

**Discounts (DC1 to DC3, planned).** `Invoice.discountPercent` and `InvoiceLine.discountPercent` (numeric 5,2, not null, default 0, 0 to 100; a line without a unit price has 0). `InvoiceVatRow.discount` (numeric 14,2, default 0): the document discount of the rate, so `base` stays the taxed amount and `base + discount` is the sum of the line totals.

**Lists (L1 to L3, planned).** No new column: the filters read `status`, `paymentState`, `dueDate`, `grandTotal`, `creditedTotal` and `paidAmount`. An index on `(tenantId, dueDate)` where confirmed serves them.

Checks: `documentType` in `invoice`, `creditNote`; `correctsInvoiceId` is not null exactly for `creditNote`; a confirmed credit note has a `reason` and a `grandTotal` below zero (there is **no** such check on the sign of an invoice: rows confirmed before I3b may be negative); `creditedTotal` and `creditedTotalAccounting` are zero or negative (`ck_invoicing_invoice_credited_total`); `status` in `draft`, `confirmed`; a confirmed invoice has `documentNumber`, `confirmedAt`, all four totals and a snapshot; a draft has none of them. There is no check between the three dates: a due date before the issue date is the user's business. Indexes: `(tenantId, correctsInvoiceId)`, `(tenantId, sellerId, issueDate)`, `(tenantId, customerCompanyId)`, `(tenantId, taxPointDate)` where confirmed (tax reads), `(tenantId, documentNumber)`, unique `(tenantId, legacyId)` where not null.

On a **loaded** document `lineTotal` is the old system's and can differ from `quantity × unitPrice`, and the instalments can fail IP1 and IP2; the document is marked then (G10, G11). Nothing recomputes them.

**Source (O1 to O5, planned).** `sourceModule` (text 100), `sourceType` (text 100), `sourceId` (text 100), `sourceLabel` (text 255), all null for an invoice made in Invoicing; the first three are set together. `sourceKey` (text 64, internal, null without a source): the lower-case hexadecimal SHA-256 of `{length of module}:{module}{length of type}:{type}{id}` in UTF-8. Unique `(tenantId, sourceKey)` where not null: a hash, because databases compare text differently (with or without regard to case and accents) and the source must match exactly. No foreign key: the source belongs to another module. `InvoiceLine.agreedPrice` (boolean, default false, O4).

### InvoiceLine

`invoiceId` (foreign key), `position` (int, unique per invoice), `productId` (foreign key, null), `narration` (text 1000), `quantity` (numeric 14,4), `unitPrice` (numeric 14,2, null when the total was typed), `taxRateId` (foreign key), `taxRatePercent` (numeric 5,2: the rate at the time, copied), `lineTotal` (numeric 14,2), `correctsLineId` (uuid, null: the line of the corrected invoice that a by-line credit note line credits; a foreign key with the tenant). On a credit note the quantity and the line total are signed differences (CN8); a by-rate line (CN3) has no `correctsLineId`, no `productId`, no unit price, the quantity -1 and the tax rate of an invoice line of that percent. A line belongs to a draft until the invoice is confirmed; the application refuses changes afterwards (I5), and a trigger-free check is not possible on both databases, so the contract test proves it.

### InvoiceInstalment

**Planned (IP1).** `invoiceId` (foreign key with the tenant), `dueDate`, `amount` (numeric 14,2, greater than zero). Unique `(tenantId, invoiceId, dueDate)`. `Invoice.dueDate` holds the last date, so what reads the due date keeps working.

### InvoiceVatRow

`invoiceId` (foreign key), `ratePercent` (numeric 5,2), `base`, `vat`, `total` (numeric 14,2) and `baseAccounting`, `vatAccounting`, `totalAccounting`. Unique `(tenantId, invoiceId, ratePercent)` (one row per rate, I3). `taxRateId` (foreign key, null) points at one of the tax rates of that percent when there is exactly one, for the reader's convenience; the percent is the truth.

### PrintLink

The print link of a confirmed invoice or credit note (I12, CN12): `id`, `tenantId`, `invoiceId` (foreign key with the tenant), `tokenHash` (the hash of the secret part of the URL, 32 bytes; the secret itself is never stored), `createdAt`, `expiresAt` (`createdAt` plus one minute) and `usedAt` (null until the link is consumed). Unique `tokenHash`. Consuming is one statement that sets `usedAt` where it is null and `expiresAt` has not passed and reads the number of rows it changed: one row means the caller got the page, none means `410` (I12c). The row is a credential's trace, not business data: it is not audited and not versioned. A retention step deletes rows a day after they expire (the application runs it when a new link is created; no read path deletes). Because a deleted row is indistinguishable from a link that never existed, **an unknown link is `410` too** (I12c): the response never depends on whether the row is still there. The index on `expiresAt` serves that deletion.

### InvoiceSend

**Planned (PD4).** `invoiceId` (foreign key with the tenant), `recipients` (text, null once removed), `replyTo` (text 320, null), `pdfSha256` (32 bytes), `status` (`queued`, `sent`, `failed`), `failureReason` (text 50, null), `sentBy` (uuid), `createdAt`. The mail key is `invoicing:send:<id>`, which holds no personal data. Index `(tenantId, invoiceId)`.

### IssuedFile

The stored PDF of a confirmed invoice or credit note (IS3), table `invoicing_issued_file`: `documentId` (primary key with `tenantId`, foreign key to Invoice), `fileId` (the file in the [files module](../../spec/files.md)), `sha256` (32 bytes), `origin` (`issued`, `completedLater` or `oldSystem`), `createdAt`. A row is written once and never changed. The file belongs to the owner type `Invoicing.IssuedFile` with the document's id as owner id; no operation of the module or of the files module's mapping serves or removes it by that owner. This is on purpose (ADR 0057 decision 4): under the invoice's own resource type, the files operations of the invoice could remove or replace the file. The row of this table is the link from the document to its file.

The **snapshot** of Invoice (IS1) is JSON: `seller`, `customer`, `bank`, and `version` (2), `language`, `layout` (`"1"`), `labels` (the words of the page in that language, by key), `currencyDecimals`, `accountingCurrency`, `correctedDocumentNumber`, `lines` (`lineId`, `productCode`, `productName`, `unit`, `taxRateName`) and `completedLater`. A snapshot without `version` is older than IS1.

## 4. What the database enforces and what it cannot

- **In the domain, for credit notes:** the limits of CN5 and the remainder rule of CN6. Confirming a credit note updates the invoice's credited totals in the same transaction under the invoice's concurrency token, so of two confirmations for one invoice one fails and is refused. No database constraint holds the limit, because loaded data may exceed it (G5).
- **In the database:** the unique keys and checks above, the foreign keys with the tenant in them, one default account, one active series, one price per product, list and currency, a unique number per seller, the shape of a draft and of a confirmed invoice (the check on the columns that are set together).
- **Not in the database, in the domain and the unit of work:** a confirmed invoice never changes (no trigger works the same on both databases; the application refuses and the contract test proves it); the totals equal the sums of the lines (checked at confirmation and by the migration check G3); the document number comes from the series under the platform's sequence service; the price resolution.

## 5. Lookups and the contract (ADR 0009)

| Lookup | Served by |
|---|---|
| Get by id, get many by ids | primary key; only confirmed invoices are returned (K5 has the same for credit notes, and neither returns the other) |
| Credit notes of an invoice (K5) | `(tenantId, correctsInvoiceId)` filtered to confirmed |
| Search by document number | `(tenantId, documentNumber)` |
| List by tax point date range (K1) | `(tenantId, taxPointDate)` filtered to confirmed |
| Resolve by legacy id (migration only) | the `(tenantId, legacyId)` indexes |
| Open a print link (I12) | the unique `tokenHash`, found without a tenant filter on purpose: the secret is the credential, the request has no tenant of its own, and the page is then loaded in the link's tenant (a tenant filter here would break the link; the tenant must also be active) |

The snapshot, not the live Parties company, is what a lookup returns for the parties of an issued invoice.

## 6. Notes for the implementations

- **PostgreSQL and SQL Server.** The nullable-marker unique indexes (`defaultMarker`, `activeMarker`) and the unique index on `currencyKey` need no filtered-index syntax of their own: PostgreSQL ignores nulls in a unique index, and the SQL Server provider of EF Core adds the `IS NOT NULL` filter to a unique index over a nullable column. The partial indexes marked "where confirmed" are filtered indexes on both products and are written once per provider by the application's migration, not by the module.
- **Concurrency.** The sequence service takes the counter inside the transaction of the confirmation. Two confirmations of the same invoice: the second finds the status changed (version check, X1) and is refused.
- **No deletes** of master data and confirmed invoices; a draft can be deleted together with its lines.
- **Events and audit** are written through the platform's outbox in the same transaction as the change.
