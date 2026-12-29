# ERD: Helpdesk

- **Module:** `helpdesk`, tenant-scoped (every table has a `tenantId`)
- **PRD:** [Helpdesk](../prd/helpdesk.md). Requirement ids (T2, CH2 and so on) refer to it.
- **Status:** Draft
- **Date:** 2026-12-18

## 1. Diagram

```mermaid
erDiagram
    Ticket ||--o{ TicketMessage : "conversation"
    Ticket ||--o{ TicketChange : "history"
    Ticket ||--o{ TicketLink : "links"
    Ticket ||--o{ TicketTag : "tagged"
    Ticket ||--o{ TimeEntry : "time"
    Ticket ||--o| SatisfactionRating : "rated"
    TicketMessage ||--o{ MessageParticipant : "between"
    Team ||--o{ TeamMember : has
    Team ||--o{ SupportAddress : receives
    Team ||--o{ Ticket : "owns"
    ArticleCategory ||--o{ Article : groups
    Article ||--o{ ArticleVersion : "published as"
    Mailbox ||--o{ MailboxFolder : reads
    Trigger ||--o{ TriggerFiring : "fired"
```

Nothing in this module has a foreign key to another module, and no other module has one to this module ([ADR 0009](../adr/0009-cross-module-references.md), rule 1). A requester is named by `requesterKind` (`person`, `lead` or `user`) and `requesterId`; a company by a Parties id; records of other modules by `module`, `entityType` and `entityId`, as text. People who act (assignees, authors, members) are ids of `identity` principals. A name or an address of a party or a lead is **read through the Parties and CRM Contracts** when needed and never copied, **except the addresses of a message's participants**, which are what the message was sent from and to.

**No service-level tables.** Policies, a clock, breaches and contracts are not here ([ADR 0036](../adr/0036-helpdesk-add-on-free-and-commercial-parts.md)). A provider behind `IServiceLevel` or `ITicketEntitlement` keeps its own tables in its own module; this module stores only the due times and the entitlement answer on the ticket.

## 2. Conventions of every table

| Column | Type | Meaning |
|---|---|---|
| `id` | uuid | Primary key, time-ordered (version 7) |
| `tenantId` | uuid | The tenant; first column of every index; the key `(tenantId, id)` exists on every table, so a foreign key between tables of this module carries the tenant |
| `createdAt`, `updatedAt` | timestamp (UTC) | Maintained by the platform |
| `version` | text | Concurrency token (X1) on every table that users change. `TicketChange`, `TicketMessage`, `MessageParticipant`, `TriggerFiring` and `ArticleVersion` are written once and have none |

Comparison keys (`addressKey`, tag keys, slugs) are computed by the application and stored. **Nothing here is deleted** except `TicketLink` and `TicketTag` rows, a user's own `TimeEntry` (TE1), `TeamMember` rows, a `Mailbox` and what hangs on it (D3), `BlockedSender` rows, `LoopGuard` rows older than a day (removed by the job), and rows removed by erasure (D1, D2).

## 3. Tables

### Ticket

| Column | Type | Null | Notes |
|---|---|---|---|
| `number` | bigint | no | Unique `(tenantId, number)` (T1, X3); taken from `TicketCounter` in the same transaction |
| `subject` | text(255) | no | Replaced by a placeholder on erasure (D1) |
| `requesterKind` | text | no | `person`, `lead`, `user` |
| `requesterId` | uuid | no | A Parties person, a CRM lead or an identity principal, no foreign key |
| `companyId` | uuid | yes | A Parties company, no foreign key |
| `status` | text | no | `new`, `open`, `waitingForRequester`, `waitingForThirdParty`, `solved`, `closed` |
| `priority` | text | no | `low`, `normal`, `high`, `urgent` |
| `category` | text(50) | yes | A code from the tenant's list (OL1) |
| `teamId` | uuid | yes | Foreign key with the tenant |
| `assigneeId` | uuid | yes | An identity principal; a member of the team, checked in the domain (T4) |
| `channel` | text | no | `email`, `form`, `portal`, `api`, `agent` |
| `token` | text(32) | no | The reply token of CH2, random; unique `(tenantId, token)` |
| `firstResponseDueAt`, `resolutionDueAt` | timestamp | yes | DU1 |
| `dueSetBy` | text | yes | `user`, `trigger`, `serviceLevel` |
| `firstRespondedAt`, `solvedAt`, `closedAt` | timestamp | yes | `solvedAt` is the last move to `solved` (DU4) |
| `firstResponseMinutes`, `firstResponseBusinessMinutes`, `resolutionMinutes`, `resolutionBusinessMinutes` | int | yes | DU4, written when the moment is reached |
| `entitled` | boolean | no | The answer of `ITicketEntitlement` (R5); default `true` |
| `serviceLevelName`, `entitlementRef` | text(100) | yes | What the provider answered (R5) |
| `mergedIntoId` | uuid | yes | Foreign key with the tenant; set by merge (T6) |
| `formFields` | jsonb / nvarchar(max) | yes | The values of the tenant's own form fields (CH6); cleared by erasure (D1) |
| `spam` | boolean | no | T8; default false |
| `lastMessageAt` | timestamp | no | For AS5 and the views |
| `erasedAt` | timestamp | yes | D1 |

Checks: `status`, `priority`, `channel` in their sets; `closedAt` not null exactly when `status` is `closed`; `mergedIntoId` set only when `status` is `closed`. Indexes: `(tenantId, status, teamId, assigneeId)`, `(tenantId, assigneeId, status)`, `(tenantId, resolutionDueAt)` and `(tenantId, firstResponseDueAt)` where the ticket is not `solved` or `closed`, `(tenantId, requesterKind, requesterId)`, `(tenantId, companyId, status)`, `(tenantId, createdAt)`.

`TicketCounter`: `lastNumber` (bigint), one row per tenant, incremented under a row lock.

### TicketChange

| Column | Type | Null | Notes |
|---|---|---|---|
| `ticketId` | uuid | no | Foreign key with the tenant |
| `field` | text | no | `status`, `priority`, `team`, `assignee`, `firstResponseDue`, `resolutionDue`, `category`, `requester` (T9), `company` |
| `fromValue`, `toValue` | text(100) | yes | Codes and ids, never personal text |
| `changedAt` | timestamp | no | |
| `changedBy` | uuid | yes | The principal; null when a trigger or a provider did it |
| `triggerId` | uuid | yes | When a trigger did it |
| `source` | text | no | `user`, `trigger`, `serviceLevel`, `responder`, `system` |

Written once. Index `(tenantId, ticketId, changedAt)` and `(tenantId, field, toValue, changedAt)` for the reports (Q3 to Q5).

### TicketMessage and MessageParticipant

`TicketMessage`: `ticketId`, `direction` (`in`, `out`), `visibility` (`public`, `internal`), `authorKind` (`user`, `requester`, `agent`, `system`), `authorId`, `sentAt`, `bodyFileId` (a `files` file that belongs to this row, M2; removed by erasure), `htmlFileId` (null when there is no HTML), `attachments` (json: file ids, names, sizes; content absent above the mail limits, [ADR 0035](../adr/0035-inbound-mail.md) decision 5), `messageId` (text(255), the mail header for `email`; **unique `(tenantId, messageId)`** where not null, X2), `inReplyTo` (text(255)), `automatic` (boolean, R2), `crmActivityId` (uuid, the activity of M4, no foreign key). Written once, except erasure. Index `(tenantId, ticketId, sentAt)`.

`MessageParticipant`: `messageId` (the row's id), `role` (`from`, `to`, `cc`), `address` text(320), `addressKey`. Index `(tenantId, addressKey)`. Erasure removes the rows (D1). **No log, event or audit entry ever holds an address, subject or body** (M3).

### TicketLink and TicketTag

`TicketLink`: `ticketId`, `kind` (`related`, `duplicateOf`, `mergedInto`, `followUpOf`, `external`), `targetTicketId` (foreign key with the tenant, for the first four), `module`, `entityType`, `entityId` (text, for `external`), `linkKey` (text(300), not null: `ticket:<id>` or `external:<module>:<entityType>:<entityId>`). Unique `(tenantId, ticketId, linkKey)`; index `(tenantId, module, entityType, entityId)` for `ListTickets(record)` (K1). At most twenty per ticket (T5), checked in the domain.

`TicketTag`: `ticketId`, `label` text(50), `labelKey` text(50). Unique `(tenantId, ticketId, labelKey)`; index `(tenantId, labelKey)`.

### Team, TeamMember, SupportAddress

`Team`: `name` (text(100), unique per tenant), `calendar` (text(50): a kernel calendar name, DU2), `timeZone` (text(64), IANA), `openingHours` (json: per weekday, a list of from–to times), `defaultPriority`, `active`.

`TeamMember`: `teamId`, `userId`, `away` (boolean, AS3). Unique `(tenantId, teamId, userId)`.

`SupportAddress`: `teamId`, `address` text(320), `addressKey`; unique `(tenantId, addressKey)`. Also the list against which CH4 checks the tenant's own addresses.

### AssignmentRule

`name` (unique per tenant), `sortOrder`, `enabled`, `condition` (json), `teamId`, `assigneeMode` (`fixed`, `roundRobin`, `byField`, `none`), `assigneeId` (for `fixed`), `fieldMap` (json, for `byField`), `disabledReason`. **The round-robin order is not stored here**: it is the CRM's `AssignmentCursor` under the pool key `helpdesk:team:<teamId>`, which the CRM forms from this module's name and the pool name `team:<teamId>` (AS3, [CRM ERD](crm.md)).

### Trigger and TriggerFiring

`Trigger`: `name` (unique per tenant), `sortOrder`, `enabled`, `event` (`created`, `changed`, `requesterMessage`, `supportMessage`, `time`), `condition` (json), `actions` (json), `disabledReason` (TR2).

`TriggerFiring`: `triggerId`, `ticketId`, `firingKey` (text(150): the event id, or for a time-based rule the condition and the due time or status entry it refers to), `firedAt`. **Unique `(tenantId, triggerId, ticketId, firingKey)`** makes a trigger fire once per ticket and event, and a time-based rule once per condition (TR2, TR3, X3).

### SavedReply

`name`, `teamId` (null for everyone), `crmTemplateId` (uuid, the CRM template that holds subject and body, SR1, no foreign key), `active`. Unique `(tenantId, teamId, name)`.

### ArticleCategory, Article, ArticleVersion

`ArticleCategory`: `name` (per language, json), `sortOrder`, `visibility` (the most open visibility its articles may have).

`Article`: `categoryId`, `slug` (text(150); unique `(tenantId, language, slug)`), `language`, `visibility` (`public`, `signedIn`, `internal`), `state` (`draft`, `published`), `title` text(255), `bodyFileId` (the current draft), `publishedVersionId`, `views` (int), `helpfulYes`, `helpfulNo` (int, KB4).

`ArticleVersion`: `articleId`, `title`, `bodyFileId`, `publishedAt`, `publishedBy`. Written once (KB1).

### TimeEntry

`ticketId`, `userId`, `minutes` (int, 1 to 1440), `workDate` (date), `note` text(500), `billable` (boolean). Index `(tenantId, ticketId)`, `(tenantId, userId, workDate)`.

### SatisfactionRating

`ticketId` (**unique `(tenantId, ticketId)`**, SA1, X3), `score` (`good`, `bad`; null until the requester has rated), `comment` text(2000) (cleared by erasure), `ratedAt` (null until rated), `requestSentAt`. The row is written when the request is made (SA1), so a ticket asked but not yet rated has a row with no score.

### Mailbox and MailboxFolder

As in the [CRM ERD](crm.md) (`Mailbox`, `MailboxFolder`), with a `teamId`: the password is a **secret that belongs to the record** ([ADR 0026](../adr/0026-secrets-that-belong-to-a-record.md)), never in a column; no private or loopback host until PRD section 10, question 1 is settled.

### InboundEndpoint and Form

`InboundEndpoint`: `teamId`, the endpoint's configuration of the incoming-webhook helper ([ADR 0021](../adr/0021-webhooks-in-and-out.md), [ADR 0035](../adr/0035-inbound-mail.md)): verification mode and the name of its secret setting, the body limit. `Form`: `teamId`, `slug` (unique per tenant), `fields` (json, up to ten, CH6), `signedInOnly`, `active`.

### BlockedSender and LoopGuard

`BlockedSender`: `addressKey` (unique per tenant), `addedAt`, `addedBy` (T8, CH5). `LoopGuard`: `addressKey`, `windowStart`, `count`, `blockedUntil` (CH4); rows older than a day are removed by the job.

### OptionValue

`list` (`category`, `closeReason`, `statusName`), `code` (unique `(tenantId, list, code)`), `names` (json, per language), `sortOrder`, `active`. For `statusName` the six codes are fixed and only `names` changes (T3).

### PortalLinkKey

The keys that sign portal links (PO3) are **secret settings** of the tenant ([ADR 0020](../adr/0020-secret-settings.md)) and are not in a table of this module. A link holds the tenant, the ticket id, the expiry and a signature; nothing personal.

## 4. What the database itself enforces

| Rule | By |
|---|---|
| One number per ticket (T1, X3) | Unique `(tenantId, number)` |
| One reply token per ticket (CH2) | Unique `(tenantId, token)` |
| A mail message is stored once (CH2, X2) | Unique `(tenantId, messageId)` on `TicketMessage` |
| One rating per ticket (SA1) | Unique on `SatisfactionRating` |
| A trigger fires once per ticket and event (TR2, TR3) | Unique on `TriggerFiring` |
| One team per support address | Unique `(tenantId, addressKey)` on `SupportAddress` |
| Status, priority, channel sets and the not-null rules above | Check constraints |
| Tenant isolation (AU2) | `tenantId` in every key and every query |

Rules that span rows (the assignee is a member of the team, the twenty-link limit, the depth of three in TR2, a merge keeping one requester) are checked in the domain in one transaction.
