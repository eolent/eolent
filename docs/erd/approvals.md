# ERD: Approvals

- **Module:** `approvals`, tenant-scoped (every table has a `tenantId`)
- **PRD:** [Approvals](../prd/approvals.md). Requirement ids (S2, D3 and so on) refer to it.
- **Status:** Draft
- **Date:** 2026-12-11

## 1. Diagram

```mermaid
erDiagram
    ApprovalRequest ||--o{ ApprovalStep : "runs"
    ApprovalStep ||--o{ ApprovalAssignment : "is assigned to"
    ApprovalStep ||--o{ ApprovalDecision : "is decided by"
    Delegation
```

The record being approved is **not** a table here: the owning module's record is named by `subjectModule`, `subjectEntityType` and `subjectEntityId`, held as text without a foreign key ([ADR 0009](../adr/0009-cross-module-references.md), rule 1). People (the requester, the assignees, the deciders, the delegates) are ids of `identity` principals, also without a foreign key; their names and e-mail addresses are read through the Identity Contracts when needed and never copied, except the title and link of the subject, which the owning module supplies for lists and e-mails.

## 2. Conventions of every table

| Column | Type | Meaning |
|---|---|---|
| `id` | uuid | Primary key, time-ordered (version 7) |
| `tenantId` | uuid | The tenant; first column of every index; the key `(tenantId, id)` exists on every table so a foreign key between tables of this module carries the tenant |
| `createdAt` | timestamp (UTC) | Maintained by the platform |
| `version` | text | Concurrency token (X3) on `ApprovalRequest` and `Delegation` |

`ApprovalDecision` and `ApprovalAssignment` are written once and never changed, so they have no `version` (D7). Nothing is ever deleted except a `Delegation` (L1).

## 3. Tables

### ApprovalRequest

| Column | Type | Null | Notes |
|---|---|---|---|
| `flow` | text(100) | no | The flow's name |
| `flowVersion` | int | no | The version the request started with (F3) |
| `flowSnapshot` | jsonb / nvarchar(max) | no | The steps as they were when the request started: for each step its name, rule, approver roles, the names of the settings that hold named users and the fallback, the deadline, the reminder schedule and the escalation, and whether it had a skip condition. The module reads it, never the old code (F3) |
| `subjectModule` | text(50) | no | |
| `subjectEntityType` | text(100) | no | |
| `subjectEntityId` | text(100) | no | The owning module's id, kept as text because modules differ |
| `subjectTitle` | text(255) | no | Copied for lists and e-mails |
| `subjectLink` | text(500) | no | A path or URL of the record |
| `data` | jsonb / nvarchar(max) | yes | The small snapshot for the skip condition, at most 16 KiB (S1) |
| `requestedBy` | uuid | no | The person who is the requester: the caller, or for an agent the user it acts for (the agent itself is in `submittedByAgent`); four-eyes compares this person with the decider |
| `submittedByAgent` | uuid | yes | The agent that submitted for `requestedBy` (S6) |
| `requestedAt` | timestamp | no | |
| `state` | text | no | `pending`, `approved`, `rejected`, `withdrawn`, `cancelled` |
| `currentStepIndex` | int | yes | Not null exactly while `pending` |
| `endedAt` | timestamp | yes | Not null exactly when `state` is not `pending` |
| `endedBy` | uuid | yes | The person who withdrew or who made the deciding decision; null for approved by skipping and for cancelled |
| `cancelReason` | text(100) | yes | The owning module's reason code, only when `cancelled` |
| `pendingMarker` | boolean | yes | `true` while pending, null once final |

Checks: `state` in the five values; `currentStepIndex` and `pendingMarker` are set exactly when `state` is `pending`; `endedAt` is set exactly when it is not. **Unique `(tenantId, subjectModule, subjectEntityType, subjectEntityId, flow, pendingMarker)`** gives at most one pending request per subject and flow and any number of final ones (S2; PostgreSQL ignores nulls in a unique index, and the SQL Server provider adds the `IS NOT NULL` filter, as for the other modules). Indexes: `(tenantId, subjectModule, subjectEntityType, subjectEntityId, requestedAt)` for the history of a subject, `(tenantId, state, requestedAt)` for the department head's list of open requests, `(tenantId, requestedBy, requestedAt)`.

### ApprovalStep

One row per step of the snapshot, written when the request is submitted (steps that are skipped are written as `skipped` the moment they are passed; later steps as `waiting`).

| Column | Type | Null | Notes |
|---|---|---|---|
| `requestId` | uuid | no | Foreign key with the tenant |
| `stepIndex` | int | no | 0-based; unique `(tenantId, requestId, stepIndex)` |
| `name` | text(100) | no | |
| `rule` | text | no | `any` or `all` |
| `state` | text | no | `waiting`, `current`, `approved`, `rejected`, `skipped`, `cancelled` |
| `startedAt` | timestamp | yes | When it became current |
| `endedAt` | timestamp | yes | |
| `dueAt` | timestamp | yes | W1; null without a deadline |
| `escalatedAt` | timestamp | yes | Set once (W3); a second escalation is refused by the update that sets it only when it is null |
| `remindersSent` | int | no | 0 to 10 |
| `nextReminderAt` | timestamp | yes | When the reminder job next looks at the step; null when none is due or the step is not current |

Index for the job: `(tenantId, state, nextReminderAt)` and `(tenantId, state, dueAt)`, both filtered to `current` by the query.

### ApprovalAssignment

The people who may decide a step, stored when the step becomes current (S4) and extended once by an escalation (W3).

| Column | Type | Null | Notes |
|---|---|---|---|
| `requestId`, `stepIndex` | uuid, int | no | Foreign key to the step with the tenant |
| `principalId` | uuid | no | An `identity` principal; no foreign key |
| `source` | text | no | `role` (held a role named in the flow), `user` (a named user) or `escalation` |
| `viaRole` | text(100) | yes | The role name when `source` is `role` or the fallback is a role |

Unique `(tenantId, requestId, stepIndex, principalId)`: a person is assigned once to a step, whatever way they got there. The inbox query is `(tenantId, principalId)` joined to current steps, so the index `(tenantId, principalId, requestId)` exists.

### ApprovalDecision

| Column | Type | Null | Notes |
|---|---|---|---|
| `requestId`, `stepIndex` | uuid, int | no | Foreign key to the step with the tenant |
| `decidedBy` | uuid | no | The person who decided, in their own name |
| `onBehalfOf` | uuid | yes | The delegator, when a delegate decided (L2) |
| `outcome` | text | no | `approve` or `reject` |
| `comment` | text(2000) | yes | Required when `outcome` is `reject` (D1): a check |
| `decidedAt` | timestamp | no | |

**Unique `(tenantId, requestId, stepIndex, decidedBy)`**: a person decides a step once (D3). For a delegate who is also an assignee, the unique key holds for the person: they decide once for the step, in one of the two capacities (the PRD's D3 says a person at most once). The row is never updated or deleted (D7): the implementation's data layer refuses a change to it, and a deployment can also withdraw UPDATE and DELETE on the table from the application's database user.

### Delegation

| Column | Type | Null | Notes |
|---|---|---|---|
| `delegatorId`, `delegateId` | uuid | no | Principals; different (check) |
| `fromDate`, `toDate` | date | no | Inclusive, in the tenant's time zone; `toDate` not before `fromDate` (check) |
| `flows` | text(1000) | yes | Comma-separated flow names; null means every flow |
| `createdBy` | uuid | no | The person who set it (the delegator, or someone with `Approvals.Delegations.Manage`) |

Index `(tenantId, delegateId, fromDate, toDate)` for the question "for whom may this person decide today". The only table whose rows are deleted (L1); the audit log keeps the history (A1).

## 4. What the database enforces and what it cannot

- **In the database:** the unique key of one pending request per subject and flow (S2), one decision per person and step (D3), one assignment per person and step, the checks on state and on the pairs of columns that are set together, the comment required on a rejection, the foreign keys with the tenant, and that a delegator is not their own delegate.
- **Not in the database, in the domain and the unit of work:** that a step is decided only while it is current and its request is pending (D2); the rules `any` and `all` (D3); four-eyes (D5), which needs the requester and the decider; that an agent never decides (D6); that a final request never changes (D7; the database cannot say it without a trigger that behaves the same on both databases); that only an assignee or an active delegate decides (D1). The unit of work runs the decide use case so that two deciders racing cannot both move the request (X2): the loser meets the unique key or the version and gets the `409` of the PRD.
- **Events and audit** are written through the platform's outbox in the same transaction as the change (R4, A1). The reminder and escalation job updates `ApprovalStep` with a conditional write (`escalatedAt` is null, `remindersSent` equals the value it read), so two instances of the job never both act (W4).

## 5. Lookups and the contract (ADR 0009)

| Lookup | Served by |
|---|---|
| `Get(subject)` | `(tenantId, subjectModule, subjectEntityType, subjectEntityId, requestedAt)`, with the steps and decisions of each request |
| My approvals (N3) | `ApprovalAssignment` by `(tenantId, principalId)` joined to current steps, plus the assignments of the people who have an active delegation to the caller (`Delegation` by `delegateId`) |
| Open requests by age | `(tenantId, state, requestedAt)` |
| The reminder job (W4) | the two step indexes above |

## 6. Notes for the implementations

- **PostgreSQL and SQL Server.** `pendingMarker` follows the nullable-marker pattern of the other ERDs. Column names are camelCase in this document; the implementation maps them to its convention.
- **Concurrency.** A decision is one unit of work: load the request and the step, check the rules, insert the decision, update the step and the request, add the events and the mail, commit. The unique keys and the request `version` decide a race.
- **Retention.** Final requests are kept as long as the tenant's audit retention; there is no purge in this module. Retention and legal hold are `approvals-compliance`.
