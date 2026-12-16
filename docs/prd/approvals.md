# PRD: Approvals

- **Module:** `approvals`
- **Status:** Draft
- **ERD:** [Approvals](../erd/approvals.md)
- **Code:** [eolent-approvals-dotnet](https://github.com/eolent/eolent-approvals-dotnet) and [eolent-approvals-react](https://github.com/eolent/eolent-approvals-react) (Kotlin later); catalog entry in [modules/catalog.json](../../modules/catalog.json)
- **Date:** 2026-12-11
- **Plan:** `APPROVALS-PLAN.md` in the strategy repository (decisions APQ1 to APQ10, all decided). This PRD turns its sections 3 to 7 into testable requirements; where this text and the plan differ, the plan's decision wins and this text is corrected.
- **Depends on:** `identity` (Contracts: `IPrincipalDirectory`, who holds a role and a person's e-mail address), `jobs` (the reminder job), `settings` (named users and fallbacks per tenant). `mail` is an **optional** dependency ([ADR 0023](../adr/0023-optional-module-dependencies.md)): without it nothing is e-mailed and the inbox still works.
- **Used by:** any module that puts a record through an approval (a purchase request, a leave request, a contract). The first user is the purchase-request sample.

## 1. Purpose

Many business applications are, at heart, a form, a request, one or more people who must agree, reminders and a record of who decided what. Approvals is the single place that does it. A module that owns a record (the **owning module**) asks for an approval of that record and reacts to the outcome; Approvals keeps the request, the steps, the decisions and the deadlines, and **never reads or writes the owning module's data** ([ADR 0009](../adr/0009-cross-module-references.md)).

**Free and paid.** This add-on is open source and complete for a department: steps, roles and named users, deadlines, reminders, escalation, delegation, basic four-eyes, e-mail, inbox, events and audit. The commercial `approvals-compliance` add-on (segregation of duties across flows, evidence for auditors, retention) comes after 1.0 and is **not** part of this PRD; this module only offers the hooks it needs (the events, `IDecisionPolicy`, the read model). Teams messages about approval requests belong to this open-source add-on, in a later version, and not to the commercial Microsoft 365 integration ([ADR 0028](../adr/0028-commercial-features-and-contributions.md)).

**Only a person decides.** An agent can start a request and read it, never decide ([ADR 0008](../adr/0008-agent-posture.md), decision 3).

## 2. Users

| Who | What they do |
|---|---|
| The requester | Submits a record for approval, sees where it is and who has it, withdraws it while it is pending, is told the outcome |
| An approver | Sees requests waiting for them (**My approvals**), approves or rejects with a comment, is reminded before the deadline |
| An approver who is away | Names a delegate for a date range; the delegate decides in their own name |
| The department head | Sees open requests by age |
| The tenant administrator | Sets the named users and fallbacks of each flow in the tenant's settings; sees the flows |
| Central IT | Reads the audit log: every decision has the person, the time and the comment, and no agent ever decided |
| The owning module | Submits, withdraws or cancels a request through the Contracts; reacts to the events |

## 3. Concepts

- **Flow.** A named, versioned list of **steps**, declared in the application's code and registered with the module, never edited at run time (APQ3). It is reviewed in a pull request and versioned with the application.
- **Step.** One decision point: its **approvers** (one or more of: a **role**, meaning everyone who holds it in the tenant, or **named users**), a **rule** (`any`: the first decision of one approver decides the step; `all`: every approver must approve, one rejection rejects), an optional **skip condition** (`skipWhen`, evaluated by application code on the request's data), an optional **deadline** in working days of a calendar, an optional **reminder schedule** and an optional **escalation** to a fallback role or user.
- **Request.** One run of a flow for one **subject**: the record being approved (`module`, `entityType`, `entityId`, a title and a link that the owning module supplies). It keeps the flow version it started with.
- **Decision.** One person's `approve` or `reject` of one step, with a comment. Immutable.
- **Delegation.** An approver's authorisation of another person to decide for them for a date range, optionally for named flows only.
- **Outcome.** `approved` or `rejected` only. There is no "returned for changes" (APQ6): after a rejection the requester changes the record and submits a new request.

There is **no organisation chart and no resolver** (APQ2): "the requester's own manager" is a role per department, or named users that the tenant sets.

## 4. Requirements

### Flows

- **F1.** A module declares a flow in code: a name (`<module>-<flow>` style, lower-case, hyphenated), a version number, and an ordered list of one to ten steps. A step has a name (unique in the flow), its approvers, a rule (`any` default, or `all`), and optionally the skip condition, the deadline, the reminder schedule and the escalation. The module refuses at start-up a flow with no step, a step with no approvers, a duplicate step name, a role or setting that no installed module declares, or a reminder or escalation without a deadline.
- **F2.** The approvers of a step are one or more of: a **role** named in the flow, and **named users** read from a tenant setting that the flow names (the setting is declared, as a `string` setting of scope `tenant` holding comma-separated principal ids, in the manifest of the module that declares the flow, so the tenant sets them through the settings screen and the kernel's settings contract applies). The same holds for the escalation fallback. The admin screen shows flows read-only, with the settings they use.
- **F3.** A request keeps the version of the flow it started with. When the application is deployed with a changed flow, running requests finish on the version they started with; new requests use the new one. The request stores a snapshot of the steps it runs on (the ERD's `flowSnapshot`), so it never depends on old code being present.

### Submitting

- **S1.** The owning module submits a request through the Contracts with: the flow name, the subject (`module`, `entityType`, `entityId`, `title`, `link`), a small JSON `data` object for the skip condition, e-mails and lists (at most 16 KiB; not a copy of the record), and an idempotency key. The requester is the person (or the agent's user) who is calling.
- **S2.** One subject has **at most one pending request per flow**. Submitting a second returns `409 Approvals.Requests.AlreadyPending` naming the pending request. After a request is in a final state, a new one for the same subject is allowed and the history shows all of them.
- **S3.** When a request is submitted the module evaluates the steps' skip conditions in order, on the request's `data`, and records each skipped step. The first step that is not skipped becomes current. If **every** step is skipped the request is `approved` at once, with no decision, and `approvals.request.approved` is published.
- **S4.** When a step becomes current its approvers are **resolved and stored** (the people who hold the role at that moment, and the named users): an assignment per person. Later changes to who holds the role do not change this step's approvers. A step whose approvers resolve to nobody (an empty role, no named user set, every user disabled) is refused with `422 Approvals.Requests.NoApprover` naming the step, and nothing of that call is stored. At submit only the first step that is not skipped is resolved, so only it can fail the submit. A later step is resolved when the previous one is decided or skipped, inside the call of the person who decides: that decide call is refused with the same `422` and rolled back, so the earlier decision is not recorded, no event is published and no e-mail is queued; the request stays on its step, and the person (or a tenant administrator) fixes the role or the named users and decides again. A disabled user is never an approver.
- **S5.** The requester can **withdraw** a pending request (state `withdrawn`). The owning module can **cancel** the pending requests of a subject (every pending request of that subject, whatever their flows; state `cancelled`, with a reason code from the owning module), for example when the record was deleted. Both are refused on a request in a final state.
- **S6.** The default of the Contracts' submit is a person caller. An agent may submit when its granted permissions include `Approvals.Requests.Submit`; the request records the user it acts for as the requester (`requestedBy`, the person four-eyes compares with the decider) and the agent as `submittedByAgent`.

### Deciding

- **D1.** A person decides the current step with `approve` or `reject` and a comment (up to 2000 characters, **required** for `reject`). The person must be a current assignee of the step, or an active delegate of one (L2). Anyone else gets `403 Eolent.Forbidden` without learning whether the request exists, unless they took part in the request (the requester, an assignee of any step, a person who decided a step, or the active delegate of an assignee, for the flows the delegation covers) or hold `Approvals.Requests.Read`.
- **D2.** The decision names the step it is about (its index). When the current step is another one, because the step already finished while the person had the page open, the answer is `409 Approvals.Requests.StepChanged` and nothing is recorded.
- **D3.** Under `any`, the first decision settles the step: `approve` makes the next step current (or approves the request after the last one), `reject` rejects the request. Under `all`, every assignee must approve; the first `reject` rejects the request; the step is approved when every assignee has approved. A person decides a step at most once (`409 Approvals.Requests.AlreadyDecided`).
- **D4.** A rejection ends the request at once: later steps are not started, other assignees' pending decisions are void.
- **D5.** **Four-eyes (R2).** The requester cannot decide their own request in any step, whether as an assignee or as a delegate; the same holds for the user an agent acted for. The refusal is `403 Approvals.Requests.OwnRequest`. A tenant setting `Approvals.AllowSelfApproval` may allow it per flow (a comma-separated list of flow names, empty by default), so it is off unless the tenant turns it on for a named flow. The check is on the person who decides. One person deciding two steps of the same request, in their own name or as a delegate, is allowed in this free add-on; rules across steps and flows belong to `approvals-compliance`.
- **D6.** **An agent never decides (R1).** A decision from an agent principal is refused with `403 Approvals.AgentsCannotDecide` whatever permissions the agent holds, and a denied entry is audited. A request, a stored record or an e-mail never counts as an approval ([ADR 0008](../adr/0008-agent-posture.md)). This is separate from the kernel's approval of agent tool calls, which stays free and unchanged.
- **D7.** A decision is never changed or deleted, and a request in a final state is never reopened (R3).
- **D8.** The Contracts offer an optional `IDecisionPolicy`: a check called inside the decide transaction that may refuse a decision with a reason (a `403` with the policy's code). None is registered by default; `approvals-compliance` registers one.

### Delegation

- **L1.** A person can delegate to another person for a date range (from, to; inclusive, in the tenant's time zone), optionally for named flows only. The delegate must be an active person other than the delegator. A delegation can be removed; removing it does not undo decisions already taken.
- **L2.** A delegate may decide, in their own name, any current step where the delegator is an assignee, while the delegation is active and its flow filter allows. The decision records `onBehalfOf` (the delegator). A delegate's own delegates are **not** followed (no chains).
- **L3.** A person manages their own delegations; `Approvals.Delegations.Manage` allows managing others'. Setting, changing and removing a delegation are audited (R7).

### Deadlines, reminders, escalation

- **W1.** A step with a deadline gets a `dueAt` when it becomes current: the end of the n-th working day (a calendar of [spec/jobs.md](../../spec/jobs.md) section 6, `workingDays`, `workingDays:CZ` or `workingDays:US`) after the day it started, in the tenant's time zone (setting `Approvals.TimeZone`, an IANA name, `UTC` by default).
- **W2.** **Reminders.** A step with a reminder schedule sends a reminder to the assignees who have not decided, the first at `dueAt` minus `remindBefore` (a step that becomes current after that instant gets it at the next run of the reminder job, not several), then every `remindEvery` after the previous one was sent (ISO 8601 durations), at most ten per step, and none after the step is decided. A reminder is e-mailed (N1) and counted in the inbox.
- **W3.** **Escalation.** When `dueAt` has passed and the step is still current, the fallback (a role or named users) is **added as assignees** once (a person who is already assigned to the step keeps the assignment and is not duplicated; `addedCount` counts only the new ones), audited and announced (`approvals.step.escalated`). The original assignees keep their right to decide. Under `all`, the step then needs every original assignee **or** one decision of the fallback, so escalation can unblock a step and never makes it harder to complete; a fallback `reject` rejects the request.
- **W4.** One job `Approvals.Reminders.Run`, per tenant, every 15 minutes ([ADR 0019](../adr/0019-background-jobs-and-the-scheduler.md)), does both. It is safe to run again (R5): a reminder is keyed by request, step and reminder number, an escalation by request, step and the marker `escalation`, so each happens at most once.
- **W5.** A request that is withdrawn, cancelled, rejected or approved sends no further reminders.

### Notifications

- **N1.** With the `mail` module installed, the module e-mails: the assignees when a step becomes current (a link to the request), each assignee a reminder, the fallback on escalation, and the requester on the outcome (approved, rejected with the comment, withdrawn or cancelled). The mail is plain text and simple HTML, localized with the module's message files in the **tenant's default culture** (a person has no language of their own in v1, see open question 1), with a link (a relative link of a record is put after the tenant setting `Approvals.BaseUrl`, for example `https://app.example.com`, empty by default; while it is empty such links are left out), and **no tracking pixel or link rewriting**. The message carries the request's title and link, never the record or `data`.
- **N2.** Every message goes to one recipient and is queued under the key `approvals:<kind>:<requestId>:<stepIndex>:<n>:<recipient>`, where `<recipient>` is a one-way hash of the request id and the person's id, so that the key holds no identifier of a person (ADR 0027 forbids personal data in a key) and still differs per recipient, so a job that runs again or a retried transaction sends it once ([ADR 0027](../adr/0027-outgoing-email.md)). A queued message rolls back with the transaction that caused it.
- **N3.** **In the app:** **My approvals** lists the requests where the person is an assignee or an active delegate and the step is current; the navigation shows its count. There is no separate notification centre.
- **N4.** Every event of section 7 is available to outgoing webhooks ([ADR 0021](../adr/0021-webhooks-in-and-out.md)) without any code of this module.

### Audit, concurrency, repeats

- **A1 (R7).** Every submit, decision, withdrawal, cancellation, delegation change and escalation is an audit entry with the person, `onBehalfOf` (when a delegate or an agent acted) and the comment. A refused decision by an agent is a denied entry.
- **A2.** A tenant never sees another tenant's requests, decisions or delegations.
- **X1.** Submitting takes an `Idempotency-Key` ([API conventions](../../spec/api-conventions.md) section 7); withdrawing, deciding and creating a delegation take it as well. A repeat with the same key returns the first answer.
- **X2.** Two people deciding the same step at the same moment: one decision wins and the other gets `409 Approvals.Requests.StepChanged` or `AlreadyDecided`; the rules of D3 hold when requests race, so a step is never approved twice and the request never moves past a rejection. The unique index of the ERD enforces one pending request per subject and flow.
- **X3.** Changes to a request's state use the request's `version`; the Contracts' `Withdraw` and `Cancel` are safe to repeat.

### Contract offered to other modules (ADR 0009, ADR 0023)

- **K1.** The module's Contracts (`Eolent.Approvals.Contracts`) offer `IApprovals`: `Submit(subject, flowName, data, idempotencyKey)`, `Withdraw(requestId)`, `Cancel(subject, reasonCode)` (cancels every pending request of the subject and returns how many), `Get(subject)` (the requests for the subject, newest first, each with its steps, decisions and state), and the registration of a flow (`ApprovalFlow`) and of a skip condition.
- **K2.** The owning module reacts to the events of section 7 by `subject.module`. It never needs to poll, and Approvals never writes into its data. The owning module enforces its own states: a purchase request cannot become `ordered` without an `approved` event.
- **K3.** The dependency is optional (ADR 0023): a module that offers approval works without the add-on installed, and its own record then stays in its own "submitted" state.
- **K4.** `IDecisionPolicy` (D8) and the events (section 7), with the read model of requests and decisions, are the only extension points that `approvals-compliance` needs, and they are open and documented.

## 5. Lifecycles

| Entity | States | Transitions |
|---|---|---|
| Request | `pending`; final: `approved`, `rejected`, `withdrawn`, `cancelled` | pending → approved (last step approved, or every step skipped), → rejected, → withdrawn (requester), → cancelled (owning module). A final state never changes (D7) |
| Step | `waiting`, `current`, `approved`, `rejected`, `skipped`, `cancelled` | waiting → current (or skipped) → approved or rejected; cancelled when the request ends otherwise |
| Delegation | active within its dates, then expired; removed | removal ends it at once |

## 6. Permissions

| Permission | Allows |
|---|---|
| `Approvals.Requests.Submit` | submit through the API (the owning module checks its own permission before it calls the Contracts) |
| `Approvals.Requests.Read` | read any request of the tenant and the history of a subject (without it a person reads and lists the requests they took part in: as the requester, as an assignee of any step, as a person who decided a step, or as the active delegate of an assignee, for the flows the delegation covers) |
| `Approvals.Delegations.Manage` | manage other people's delegations (everyone manages their own) |
| `Approvals.Flows.Read` | the read-only flows page and `GET /api/v1/approvals/flows` |

**Deciding is not a permission.** Being a current assignee or an active delegate is the right to decide; no role gives it. The inbox is for any signed-in person and returns only their own steps.

## 7. Events

All are published in the same transaction as the change (outbox, R4), tenant-scoped, with the request id as `subject`. The `data` of each has: `requestId`, `flow`, `flowVersion`, `subject` (`module`, `entityType`, `entityId`, `title`, `link`), `requestedBy` (principal id), and the fields named here. No event has an e-mail address or the `data` object of the request.

| Event | When | Extra data |
|---|---|---|
| `approvals.request.submitted` | a request started | `currentStep` (name, index), `assigneeCount` |
| `approvals.step.decided` | one decision was recorded | `step`, `decisionId`, `decidedBy`, `onBehalfOf`, `outcome`, `comment` |
| `approvals.step.escalated` | the fallback was added | `step`, `dueAt`, `addedCount` |
| `approvals.request.approved` | the request ended approved | `decidedAt` |
| `approvals.request.rejected` | the request ended rejected | `decidedAt`, `step`, `decidedBy`, `comment` |
| `approvals.request.withdrawn` | the requester withdrew it | `withdrawnBy` |
| `approvals.request.cancelled` | the owning module cancelled it | `reasonCode` |

A comment is personal data the person chose to write; it is in the event so the owning module and `approvals-compliance` can use it, and it reaches webhook subscribers of the same tenant only (the payload rule of [ADR 0021](../adr/0021-webhooks-in-and-out.md)).

## 8. Screens (the React kit, `@eolent/approvals`)

**My approvals** (list and count), the **decision dialog** (approve or reject, comment), an embeddable **approval panel** for a record page (state, steps, history, submit and withdraw), the **delegation** page, and the read-only **flows** page.

## 9. Out of scope for v1

- Microsoft Teams messages. They are planned for this open-source add-on in a later version ([ADR 0028](../adr/0028-commercial-features-and-contributions.md)).
- Parallel branches, conditions beyond `skipWhen`, a graphical flow designer, flows edited at run time.
- An organisation chart or a resolver ("the requester's manager").
- Return for changes (APQ6), reopening a final request.
- Segregation of duties across steps and flows, evidence exports, sealed decisions, qualified signatures, retention and legal hold (`approvals-compliance`).
- SLA reports, and deadline dashboards (the dashboards are planned for this open-source add-on in a later version).

## 10. Open questions

1. **Roles and e-mail addresses from `identity`. Decided 2026-12-11.** `IPrincipalLookup` returns an id and a display name only, so Identity's Contracts gain an additive `IPrincipalDirectory`: the active users that hold a role by its name in the tenant (`GetRoleHolderIdsAsync`) and the contacts (e-mail address, display name) of active users (`GetContactsAsync`). A person has no language of their own in the identity module, so **every e-mail is written in the tenant's default culture**: a limitation of v1, lifted when the identity module gains a per-person culture. The address is personal data and goes to the mail sender only.

No other question is open for v1.

## 11. Enforced by

Each requirement is tagged on at least one test in the module repository once the module exists (`scripts/requirements-check.mjs`, as for the other PRDs). Before that, this table says what is meant to hold each one.

| Requirement | Check |
|---|---|
| S2, X2 (one pending request) | A unique index on the pending marker (see the [ERD](../erd/approvals.md)) and a contract test on PostgreSQL and SQL Server where two submits race |
| D3, X2 (one decision per step and person) | A unique index on `(tenantId, requestId, stepIndex, decidedBy)` and a concurrent-deciders contract test; the transition logic is in the domain and covered by domain tests |
| D5, D6, D7, F1, F3, S3, S4, L1, L2, W1, W3 | Domain and acceptance tests of the module |
| D6 | An acceptance test with an agent principal that holds every permission and is refused, and a test that the denied entry exists |
| W4, N2 | A test that runs the job twice and sends one message and one escalation |
| N1 | Template tests per culture and a test that a message carries no record data |
| A1, A2 | The platform's audit and tenant-isolation checks, and a conformance test that tenant B sees none of tenant A's requests |
| X1, X3 | The black-box conformance suite for idempotency and concurrency |
| K1, K3 | Contracts tests, and a test that an application without the module starts |
| Permissions, events | The module manifest, validated by `npm run validate` and by the manifest checks |
