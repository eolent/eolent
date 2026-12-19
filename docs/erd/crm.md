# ERD: CRM

- **Module:** `crm`, tenant-scoped (every table has a `tenantId`)
- **PRD:** [CRM](../prd/crm.md). Requirement ids (L5, O3 and so on) refer to it.
- **Status:** Draft
- **Date:** 2026-12-17

## 1. Diagram

```mermaid
erDiagram
    Lead ||--o{ LeadStatusChange : "history"
    Lead ||--o{ Tag : "tagged"
    CrmProfile ||--o{ StageChange : "history"
    Pipeline ||--o{ PipelineStage : has
    Pipeline ||--o{ Opportunity : "holds"
    PipelineStage ||--o{ Opportunity : "is at"
    Opportunity ||--o{ OpportunityStageChange : "history"
    Activity ||--o{ ActivityLink : "belongs to"
    Activity ||--o{ ActivityAttendee : "with"
    EmailMessage ||--o{ EmailParticipant : "between"
    EmailThread ||--o{ EmailMessage : groups
    Mailbox ||--o{ MailboxFolder : reads
    Rule ||--o{ ScoreEntry : "explains"
```

Nothing in this module has a foreign key to another module, and no other module has one to this module ([ADR 0009](../adr/0009-cross-module-references.md), rule 1). A Parties person or company is named by `partyKind` (`person` or `company`) and `partyId`, held without a foreign key; records of other modules are named by `module`, `entityType` and `entityId`, as text. People who act (owners, authors, assignees) are ids of `identity` principals, also without a foreign key. A name or an address of a party is **read through the Parties Contracts** when needed and never copied, **except on a lead**, which has not yet been created in Parties and so keeps its own contact facts.

## 2. Conventions of every table

| Column | Type | Meaning |
|---|---|---|
| `id` | uuid | Primary key, time-ordered (version 7) |
| `tenantId` | uuid | The tenant; first column of every index; the key `(tenantId, id)` exists on every table, so a foreign key between tables of this module carries the tenant |
| `createdAt`, `updatedAt` | timestamp (UTC) | Maintained by the platform |
| `version` | text | Concurrency token (X1) on every table that users change. History tables, `Signal`, `ScoreEntry`, `ConsentRecord`, `EmailMessage` and `ActivityLink` are written once and have none |

Comparison keys (`emailKey`, tag keys) are computed by the application and stored, so the rules do not depend on the collation of a database. **Nothing here is deleted** except `Activity` rows with their links and attendees (A6), `Suppression` rows (C2), `ActivityLink` and `Tag` rows, a `Mailbox` and what hangs on it (D3), `UnmatchedMessage` rows, and rows removed by erasure (D1, D2).

## 3. Tables

### Lead

| Column | Type | Null | Notes |
|---|---|---|---|
| `name` | text(255) | yes | At least one of `name` and `email` is set (L1) |
| `email` | text(320) | yes | |
| `emailKey` | text(320) | yes | The normalised e-mail; null when `email` is null |
| `phone` | text(50) | yes | |
| `companyName` | text(255) | yes | Text: no company exists in Parties yet |
| `country` | text(2) | yes | ISO 3166-1 alpha-2 |
| `language` | text(10) | yes | BCP 47 |
| `source` | text(50) | no | A code from the tenant's source list (OL1) |
| `status` | text | no | `new`, `working`, `nurture`, `qualified`, `disqualified`, `converted`, `merged` |
| `disqualifyReason` | text(50) | yes | A code from the tenant's list; not null exactly when `status` is `disqualified` |
| `ownerId` | uuid | yes | An identity principal |
| `note` | text(2000) | yes | |
| `openMarker` | boolean | yes | `true` while the status is not `converted`, `merged` or `disqualified`, null otherwise |
| `convertedPersonId`, `convertedCompanyId`, `convertedOpportunityId` | uuid | yes | Written as each step of conversion completes (X3). The first two are Parties ids without a foreign key; the third is a foreign key with the tenant |
| `convertedAt` | timestamp | yes | Not null exactly when `status` is `converted` |
| `mergedIntoId` | uuid | yes | Foreign key with the tenant; not null exactly when `status` is `merged` |
| `score` | int | no | The sum of live `ScoreEntry` rows, kept in step (P5); default 0 |
| `erasedAt` | timestamp | yes | Set by erasure (D1), which sets `email`, `emailKey` and `openMarker` to null and replaces `name`, `phone`, `companyName` and `note` with placeholders |

Checks: `status` in its set; the not-null rules above. **Unique `(tenantId, emailKey, openMarker)`** gives at most one open lead per e-mail and any number of closed ones (L4, X4; PostgreSQL ignores nulls in a unique index and the SQL Server provider adds the `IS NOT NULL` filter, as for the other modules). Indexes: `(tenantId, status, createdAt)`, `(tenantId, ownerId, status)`, `(tenantId, source, createdAt)`, and `(tenantId, ownerId)` where `ownerId` is null for the unassigned view.

### LeadStatusChange

| Column | Type | Null | Notes |
|---|---|---|---|
| `leadId` | uuid | no | Foreign key with the tenant |
| `fromStatus`, `toStatus` | text | yes / no | `fromStatus` is null for the first row |
| `changedAt` | timestamp | no | |
| `changedBy` | uuid | yes | The principal; null when a rule did it |
| `ruleId`, `signalId` | uuid | yes | What caused it, when a rule did |

Index `(tenantId, leadId, changedAt)`. One row per change of status (L2).

### CrmProfile

| Column | Type | Null | Notes |
|---|---|---|---|
| `partyKind` | text | no | `person` or `company` |
| `partyId` | uuid | no | A Parties id, no foreign key. Unique `(tenantId, partyKind, partyId)` |
| `ownerId` | uuid | yes | |
| `lifecycleStage` | text(50) | yes | A code from the tenant's list |
| `score` | int | no | As on `Lead` |
| `hidden` | boolean | no | `true` while the party is deactivated (D2); default false |
| `erasedAt` | timestamp | yes | |

Index `(tenantId, lifecycleStage)`, `(tenantId, ownerId)`.

### StageChange

| Column | Type | Null | Notes |
|---|---|---|---|
| `profileId` | uuid | no | Foreign key with the tenant |
| `fromStage`, `toStage` | text(50) | yes / no | |
| `changedAt` | timestamp | no | |
| `changedBy` | uuid | yes | Null when a rule did it |
| `ruleId`, `signalId` | uuid | yes | |

Index `(tenantId, profileId, changedAt)`, and `(tenantId, toStage, changedAt)` for the funnel report (Q7).

### Tag

| Column | Type | Null | Notes |
|---|---|---|---|
| `recordKind` | text | no | `lead`, `person`, `company`, `opportunity` |
| `recordId` | uuid | no | A lead or opportunity of this module (foreign key is by kind in the domain, not in the database), or a Parties id |
| `label` | text(50) | no | As typed |
| `labelKey` | text(50) | no | Lower case, without accents |

Unique `(tenantId, recordKind, recordId, labelKey)`; index `(tenantId, labelKey)`. At most 50 per record (P4), checked in the domain.

### OptionValue

The five lists of OL1.

| Column | Type | Null | Notes |
|---|---|---|---|
| `list` | text | no | `lifecycleStage`, `leadSource`, `disqualifyReason`, `lostReason`, `signalKind` |
| `code` | text(50) | no | Unique `(tenantId, list, code)` |
| `names` | jsonb / nvarchar(max) | no | Display name per language |
| `sortOrder` | int | no | The order of stages and of the lists |
| `active` | boolean | no | A value in use is deactivated, never removed (P3, OL1) |

### Pipeline and PipelineStage

`Pipeline`: `name` (text(100), unique per tenant), `active`.
`PipelineStage`: `pipelineId` (foreign key with the tenant), `name` (text(100), unique in the pipeline), `kind` (`open`, `won`, `lost`), `probability` (int 0 to 100), `sortOrder`. Unique `(tenantId, pipelineId, sortOrder)`, and unique `(tenantId, pipelineId, id)`, the key that `Opportunity`'s composite foreign key points to.

Checks: `kind` in its set; `probability` is 100 when `kind` is `won` and 0 when `lost`. A pipeline holding at least one stage of each kind (O1) and a stage that opportunities use keeping its kind (O4) are domain rules in one transaction; a stage with opportunities cannot be deleted (the foreign key from `Opportunity` is restrictive).

### Opportunity

| Column | Type | Null | Notes |
|---|---|---|---|
| `name` | text(255) | no | |
| `companyId`, `personId` | uuid | yes | Parties ids, no foreign key; at least one is set (O2) |
| `pipelineId`, `stageId` | uuid | no | Foreign keys with the tenant; the stage belongs to the pipeline (composite foreign key `(tenantId, pipelineId, stageId)` to `PipelineStage`) |
| `value` | decimal(19,4) | yes | |
| `currency` | text(3) | yes | Not null when `value` is not null |
| `probability` | int | no | 0 to 100; starts as the stage's |
| `expectedCloseDate` | date | yes | |
| `closedAt` | timestamp | yes | Not null exactly when the stage's kind is `won` or `lost` |
| `lostReason` | text(50) | yes | Not null when the stage's kind is `lost` (O3) |
| `ownerId` | uuid | yes | |
| `source` | text(50) | yes | |
| `erasedAt` | timestamp | yes | Set by erasure (D1), which also replaces `name` with a placeholder |

Indexes `(tenantId, pipelineId, stageId)`, `(tenantId, ownerId, closedAt)`, `(tenantId, companyId)`, `(tenantId, personId)`. Contacts beyond the first person are rows in `OpportunityContact` (`opportunityId`, `personId`, `role`), unique per person; related documents (O5) are rows in `OpportunityDocument` (`opportunityId`, `module`, `entityType`, `entityId`, `title`).

### OpportunityStageChange

`opportunityId`, `fromStageId` (null for the first), `toStageId`, `changedAt`, `changedBy`, `lostReason`, `value` and `currency` at that time. Index `(tenantId, opportunityId, changedAt)` and `(tenantId, toStageId, changedAt)` (O3, Q2 to Q4).

### Activity, ActivityLink, ActivityAttendee

`Activity`: `kind` (`call`, `meeting`, `task`, `note`, `email`), `subject` text(255), `body` text(10000) null, `ownerId`, `occurredAt` (calls, notes, emails), `startsAt` and `endsAt` (meetings), `dueAt` (tasks), `location` text(255), `doneAt` and `doneBy` (tasks, null while open), `emailMessageId` (null unless `kind` is `email`; foreign key with the tenant), `reminderSentAt`. Checks per kind: a task has `dueAt`; a meeting has `startsAt` and `endsAt` after it. Index `(tenantId, ownerId, doneAt, dueAt)` for My tasks and the reminder job.

`ActivityLink`: `activityId`, `recordKind` (`lead`, `person`, `company`, `opportunity`, `external`), `recordId` (uuid, for the first four), `module`, `entityType`, `entityId` (text, for `external`). Add a column `recordKey` (text(300), not null: `<recordKind>:<recordId>` or `external:<module>:<entityType>:<entityId>`) and make it **unique with `(tenantId, activityId, recordKey)`**, so external links, where `recordId` is null, are covered too. Index `(tenantId, recordKind, recordId, occurredAt)` for the timeline; a second index on `(tenantId, module, entityType, entityId)`. At most twenty per activity (A2), checked in the domain.

`ActivityAttendee`: `activityId`, `attendeeKind` (`person`, `lead`, `user`), `attendeeId`.

### Signal

| Column | Type | Null | Notes |
|---|---|---|---|
| `kind` | text(50) | no | A code from the tenant's list (S4) |
| `occurredAt` | timestamp | no | |
| `externalId` | text(100) | no | Unique `(tenantId, kind, externalId)` (S1, X2) |
| `leadId` | uuid | yes | Exactly one of `leadId`, `personId`, `companyId` is set |
| `personId`, `companyId` | uuid | yes | Parties ids |
| `data` | jsonb / nvarchar(max) | yes | At most 4 KiB; cleared by erasure (D1, D2) |

Written once (S2). Index `(tenantId, leadId, occurredAt)`, `(tenantId, personId, occurredAt)`, `(tenantId, companyId, occurredAt)`, `(tenantId, kind, occurredAt)`.

### Rule and ScoreEntry

`Rule`: `kind` (`score`, `assign`, `stage`, `nurture`), `name`, `sortOrder`, `enabled`, `condition` (json), `action` (json), `disabledReason` (RL7). Unique `(tenantId, name)`.

`ScoreEntry`: `targetKey` (text(60), not null: `lead:<id>`, `person:<id>` or `company:<id>`, so one column names the target and a unique index has no nulls in it), `leadId` or (`partyKind`, `partyId`) with a check that exactly one of them is set and that it agrees with `targetKey`, `ruleId` (foreign key with the tenant), `points`, `triggerKey` (text(150): the signal or event that fired it), `createdAt`, `expiresAt` (null when no decay). **Unique `(tenantId, ruleId, triggerKey, targetKey)`** makes a rule add its points once per trigger (RL2, X4). The `score` columns on `Lead` and `CrmProfile` are the sum of entries not past `expiresAt`, recomputed by the same unit of work that adds an entry and by the job that expires them.

`RuleFiring`: `ruleId`, `triggerKey`, `targetKey` (as on `ScoreEntry`), `firedAt`; unique on those three so a nurture step is sent once per recipient and rule (RL6) and an assignment is not repeated.

### EmailTemplate

`name` (unique per tenant and language), `language`, `subject` text(255), `body` text(20000), `active`, `purpose` text(50) (a consent purpose, for nurture steps).

### EmailMessage, EmailParticipant, EmailThread

`EmailThread`: `threadKey` (text(255), the root Message-Id), unique per tenant.

`EmailMessage`: `threadId`, `messageId` (text(255), the header; **unique `(tenantId, messageId)`**, so a repeat from forwarding or polling is the same message, E3, E4), `direction` (`inbound`, `outbound`), `sentAt`, `subject` text(500) (cleared by erasure), `bodyFileId` (uuid, a `files` module file that belongs to this row, E5; null without `files`), `attachmentNames` (json: names and sizes only), `source` (`composer`, `forward`, `imap`), `mailboxId` (null unless `imap`), `participantCount`. Written once, except erasure.

`EmailParticipant`: `messageId`, `role` (`from`, `to`, `cc`, `bcc`), `address` (text(320)), `addressKey`, `leadId` / `personId` (the matched record, null when none). Index `(tenantId, addressKey)` and `(tenantId, personId)`, `(tenantId, leadId)`. Erasure removes the row (D1, D2). **No log, event or audit entry ever holds an address, subject or body** (E5).

### UnmatchedMessage

The review list of E3: `messageId`, `receivedAt`, `fromAddress`, `subject`, `bodyFileId`, `expiresAt`. Rows past `expiresAt` are removed by the job.

### Mailbox and MailboxFolder

`Mailbox`: `name`, `host` (no private or loopback address until PRD section 10, question 1 is settled; the application refuses one), `port`, `security` (`tls` or `starttls`), `username`, the password as a **secret that belongs to the record** ([ADR 0026](../adr/0026-secrets-that-belong-to-a-record.md); never in a table column of this module), `state` (`active`, `failing`; removing a mailbox deletes the row with its folders, D3, so `removed` is not stored), `consecutiveFailures`, `lastPolledAt`, `lastError` text(200) without credentials. `MailboxFolder`: `mailboxId`, `name`, `uidValidity`, `lastUid`. Unique `(tenantId, mailboxId, name)`.

### ConsentRecord and Suppression

`ConsentRecord`: `addressKey`, `purpose` text(50), `basis` (`consent`, `legitimateInterest`, `contract`), `givenAt`, `source` text(100), `withdrawnAt` (null while in force). A withdrawal sets `withdrawnAt`, and a new consent is a new row; rows are never changed otherwise (C1). Index `(tenantId, addressKey, purpose)`. Consent is kept **per address**, not per record, so it needs no link to a lead or person and nothing moves when a lead is converted (L5).

`Suppression`: `addressKey`, `reason` (`unsubscribed`, `bounced`, `complained`, `manual`), `addedAt`, `addedBy` (**nullable**: erasure clears it). Unique `(tenantId, addressKey)`. An address in `ConsentRecord` is personal data and its rows are deleted by erasure (D1, D2); in `Suppression` it is replaced by a keyed hash (`h:` and the hexadecimal HMAC-SHA-256 of the normalised address). The hash is pseudonymous protected data, not anonymous, and no readable address or link to the lead remains (D1, D4). **Lookup:** a live row keeps the plain normalised address and only erased rows are hashed, so every suppression check, add and unsubscribe looks for both forms of the normalised address (the plain key and the `h:` hash) and treats either as a hit; an add or unsubscribe that finds an erased row returns it and writes no second row, so the unique key above also catches a duplicate. The key, its scope and what losing it means are in D4. Removing an address from the suppression list is a deletion of the row, allowed with `Crm.Consent.Manage` (C2) and audited.

### AssignmentCursor

`poolKey` (text(150): `crm:rule:<ruleId>` for an `assign` rule of this module, or `<moduleName>:<name>` for a pool another module names through `NextAssignee`, K1, where the CRM sets `<moduleName>` from the client the module obtained and the caller gives only `<name>`, for example `helpdesk:team:<teamId>`), `userId` and `lastAssignedAt`, for the round-robin order (RL4). Unique `(tenantId, poolKey, userId)`: one row per person and pool, so the next person is the candidate with the oldest `lastAssignedAt` or no row.

## 4. What the database itself enforces

| Rule | By |
|---|---|
| One open lead per e-mail (L4, X4) | Unique `(tenantId, emailKey, openMarker)` |
| One profile per party | Unique `(tenantId, partyKind, partyId)` |
| An opportunity's stage belongs to its pipeline (O2) | Composite foreign key |
| A stage in use cannot be removed (O4) | Restrictive foreign key |
| A signal is recorded once (S1) | Unique `(tenantId, kind, externalId)` |
| A message is logged once (E3, E4) | Unique `(tenantId, messageId)` |
| A rule scores once per trigger (RL3, X4) | Unique on `ScoreEntry` |
| Status, kind and probability sets and the not-null rules above | Check constraints |
| Tenant isolation (AU2) | `tenantId` in every key and every query |

Rules that span rows (a pipeline having one stage of each kind, the 20-link and 50-tag limits, the depth of three in RL2) are checked in the domain in a serialisable transaction, because SQL Server has no equivalent of every PostgreSQL constraint.
