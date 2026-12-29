# PRD: Helpdesk

- **Module:** `helpdesk`
- **Status:** Draft
- **ERD:** [Helpdesk](../erd/helpdesk.md)
- **Code:** `eolent-helpdesk-dotnet` and `eolent-helpdesk-react`, to be created (Kotlin later). The catalog entry is added with the first release, because the catalog lists only modules that can be installed ([modules/catalog.json](../../modules/catalog.json)).
- **Date:** 2026-12-18
- **Plan:** `HELPDESK-PLAN.md` in the strategy repository (decisions HDQ1 to HDQ8, all decided on 2026-12-18). This PRD turns its sections 3 to 7 into testable requirements; where this text and the plan differ, the plan's decision wins and this text is corrected.
- **Depends on:** `crm` (**required**: tickets show on the CRM timeline, a requester may be a CRM lead, saved replies use the CRM's templates, and assignment uses the CRM's round-robin), `parties` (a requester is a person, their company a company), `identity` (Contracts: `IPrincipalDirectory`, who holds a role), `files` (message bodies and attachments are files that belong to a message, [ADR 0029](../adr/0029-files-on-a-record.md)), `jobs` (time-based rules, reminders, mailbox polling), `settings`. `mail` is an **optional** dependency ([ADR 0023](../adr/0023-optional-module-dependencies.md)): without it nothing is sent and tickets are answered in the portal only. `invoicing` is **not** a dependency: invoicing support time is a commercial item ([ADR 0036](../adr/0036-helpdesk-add-on-free-and-commercial-parts.md)).
- **Used by:** any module that wants tickets on its own records, and the customer's own product or agent, which opens tickets. The first private user is the hosting service's Console (plan section 8).

## 1. Purpose

A support team or an internal service desk needs one place where every question that reaches it becomes a **ticket**, is answered once, by the right person, before it is due, and can be found again later. The Helpdesk add-on adds that on top of the [CRM](crm.md): **tickets** with public **messages** and internal notes, **channels** (e-mail, a web form, the portal, the API and MCP tools), a **shared inbox** with **assignment** and **triggers**, **due times** in each team's business hours, a **portal** for requesters, a **knowledge base**, **time entries** and **satisfaction ratings**. A requester is a Parties person or a CRM lead, and every public message is also on the CRM timeline, so a salesperson sees open tickets before a call.

**Free and paid.** This add-on is open source and complete for a support or service-desk team ([ADR 0036](../adr/0036-helpdesk-add-on-free-and-commercial-parts.md)). The commercial `helpdesk-pro` add-on (service contracts and entitlements, service-level management, an AI support responder) comes after 1.0 and is **not** part of this PRD; this module only offers the hooks it needs: the events, the extension points `ITicketResponder`, `IServiceLevel` and `ITicketEntitlement`, and the read model.

**Only a person answers in a person's name.** An agent may open tickets, read them, add internal notes and propose answers, with the permissions it was granted; it sends a public message only through `ITicketResponder` under the tenant's switch (R1 to R3), and never as a person ([ADR 0008](../adr/0008-agent-posture.md)).

## 2. Users

| Who | What they do |
|---|---|
| A support agent | Works their queue from one inbox, answers from saved replies and articles, adds internal notes, sees the requester's history on the CRM timeline, logs time |
| The team lead | Sets teams, business hours, assignment rules, triggers and due-time rules; watches the backlog and overdue tickets; reads satisfaction |
| A requester | Sends an e-mail or fills a form, follows the ticket in the portal or by e-mail, answers, rates the answer |
| A salesperson or account manager (from `crm`) | Sees open tickets and their due times on a company's or person's record |
| The tenant administrator | Sets mailboxes, the web form, statuses' names, categories, the portal and who may do what |
| Central IT | Reads the audit log; knows that mailbox passwords are secrets, that a requester sees only their own or their company's tickets, and that personal data can be erased |
| The customer's own product or agent, or another module | Opens tickets, links them to its records, reacts to ticket events |

## 3. Concepts

- **Ticket.** One question or problem of one requester, with a **number**, a **subject**, a **status**, a **priority**, a **category**, a **team** and an **assignee**, and **due times**.
- **Status.** `new`, `open`, `waiting for requester`, `waiting for third party`, `solved`, `closed` (codes `new`, `open`, `waitingForRequester`, `waitingForThirdParty`, `solved`, `closed`). A tenant may rename them but not change their meaning, because rules and a service-level provider act on the meaning.
- **Message.** A public message (in or out) or an **internal note**, with its author, time, body and attachments.
- **Requester.** The person the ticket is for: a Parties person, a CRM lead (before the person is known), or an employee who signs in. A requester may also be a user of the tenant who holds `Helpdesk.Requester`.
- **Team.** A group of support agents with a **business calendar**; a ticket belongs to one team at a time.
- **Due time.** When the first response, and the resolution, of a ticket are due. A due time is set by hand, by a trigger, or by a provider behind `IServiceLevel`.
- **Trigger.** A tenant's own rule of the form "when a ticket is created or changes and these fields match, do this", or "when a ticket has been in a state for this long, do this".
- **Article.** A page of the knowledge base, public, for signed-in requesters, or internal.
- **Saved reply.** A prepared answer with merge fields.

## 4. Requirements

### Tickets

- **T1.** A user with `Helpdesk.Tickets.Create` creates a ticket with a **subject** (up to 255 characters), a **requester** (a Parties person, a CRM lead, or an address from which the module finds or creates a lead, CH2), a first **message**, and optionally a **priority** (`low`, `normal`, `high`, `urgent`; default `normal`), a **category** (from the tenant's list, OL1), a **team**, an **assignee**, **tags** and the **company** (a Parties company; by default the requester's only company, if they have exactly one). The ticket gets a **number** unique in the tenant and increasing; gaps are possible.
- **T2.** **Statuses.** A new ticket is `new`. A public answer from the support side moves a `new` or `open` ticket to `waiting for requester` unless the agent picks another status; a public message from the requester moves a ticket in `waiting for requester`, `waiting for third party` or `solved` to `open`. An agent moves a ticket between `open`, `waiting for requester`, `waiting for third party` and `solved` freely. A `solved` ticket becomes `closed` after `Helpdesk.Close.Days` days without a message from the requester (default 7, a time-based rule run by the job, TR3); a requester's message to a `closed` ticket opens a **new** ticket that links to it (`followUpOf`), except for a merged ticket (T6). **Every status change is kept** with the old and new status, the time, and who or what caused it.
- **T3.** **Status names.** A tenant can rename each status in each of its languages. The meaning, the transitions of T2 and the six codes do not change.
- **T4.** **Priority, category, team, assignee and tags** can be changed while a ticket is not `closed`. Every change of priority, team or assignee is kept like a status change and publishes an event (section 7). An assignee is an active user who is a member of the ticket's team, or none.
- **T5.** **Links.** A ticket can be linked to up to twenty **records**: another ticket (`related`, `duplicate of`), or a record of another module named by `module`, `entityType` and `entityId` (ADR 0009, held as text without a foreign key, like the CRM's activity links).
- **T6.** **Merge.** A user with `Helpdesk.Tickets.Merge` merges a ticket into another of the same requester: its messages, time entries and links move to the surviving ticket, the merged ticket becomes `closed` with a link `merged into`, and a message to it is added to the survivor instead of opening a new ticket. A merge is audited and cannot be undone.
- **T7.** A ticket is never deleted. It is closed, merged, or erased on a data-protection request (D1).
- **T8.** **Spam.** A ticket can be marked as spam: it becomes `closed`, leaves every view and report, and its sender address can be put on the tenant's **blocked senders** list, from which no new ticket is opened (CH5).
- **T9.** **A lead becomes a person.** When the CRM publishes `crm.lead.converted`, every ticket whose requester is that lead, closed ones included, gets the person (and the company, if it had none) as its requester; the change is kept like a status change. This and erasure (D1) are the only changes a `closed` ticket takes.

### Messages

- **M1.** A support user adds to a ticket a **public message** (needs `Helpdesk.Tickets.Reply`) or an **internal note** (needs `Helpdesk.Tickets.Update`). A note is never shown to the requester, never sent and never in the portal.
- **M2.** A message has a **body** (text and, for e-mail, HTML that is sanitised before it is shown), an author (a user, the requester, an agent principal, or `system`), a time and attachments within the limits of the mail contract ([ADR 0032](../adr/0032-mail-copies-and-attachments.md)). The body and the attachments are stored through the `files` module as files that belong to the message ([ADR 0029](../adr/0029-files-on-a-record.md)), not in a table row.
- **M3.** **Nothing personal outside the module.** A message's addresses, subject and body are never written to a log, trace, event, audit entry or exception message ([ADR 0027](../adr/0027-outgoing-email.md) rule 2, [ADR 0035](../adr/0035-inbound-mail.md) rule 1); only ids, sizes and counts may be.
- **M4.** **Timeline.** Every public message is also logged on the CRM timeline of the requester and of the ticket's company, through `ICrm.LogActivity` ([CRM](crm.md) K1), as an activity that links back to the ticket. Internal notes are not.
- **M5.** A public message from the support side is sent to the requester by e-mail when `mail` is installed (CH3), and in every case is shown in the portal (PO1).

### Channels

- **CH1.** **E-mail in.** Each team can have one or more **support addresses**. A message to one arrives either through the kernel's inbound mail ([ADR 0035](../adr/0035-inbound-mail.md): an incoming webhook, the neutral message, one provider adapter) on an endpoint of this module, or through an IMAP **mailbox** that this module polls (the job `Helpdesk.Mailboxes.Poll`, with the rules of [CRM](crm.md) E4: TLS, nothing changed on the server, the last position kept per folder, the password a secret that belongs to the record, [ADR 0026](../adr/0026-secrets-that-belong-to-a-record.md)).
- **CH2.** **Threading.** A message is a reply to a ticket when it carries the ticket's **token** (in the reply-to address or the subject), then when its `In-Reply-To` or `References` headers name a message of the ticket. Otherwise it opens a new ticket for the team of the address. A reply to a `closed` ticket follows T2. The requester is the Parties person or open CRM lead whose normalised address equals the sender's; with none, a CRM lead with source `support` (a code the CRM installs, [CRM](crm.md) OL1) is created through `ICrm.CreateLead`.
- **CH3.** **E-mail out.** An answer is queued through the kernel's mail sender inside the unit of work ([ADR 0027](../adr/0027-outgoing-email.md)), so a rolled-back change sends nothing. It goes to the requester, with copies to the people the agent adds ([ADR 0032](../adr/0032-mail-copies-and-attachments.md)). The **Reply-To** carries the ticket's token, so the reply comes back to the ticket. Each answer also carries the portal link of PO3.
- **CH4.** **Loops.** A message with `Auto-Submitted` other than `no`, a `Precedence` of `bulk`, `junk` or `list`, or from an address of the tenant's own support addresses, does not open a ticket and is not answered. More than `Helpdesk.Mail.LoopLimit` messages (default 20) from one address in one hour stop opening tickets from it for an hour, and the tenant administrator is told through the audit log.
- **CH5.** A message from a **blocked sender** (T8) is dropped and counted, never stored.
- **CH6.** **Web form.** The tenant can publish a **form** per team: name, e-mail, subject, message, category and up to ten fields the tenant defines. Without signing in, a form is limited by address and by source network (`Helpdesk.Form.RateLimit`, default 5 per hour per address); a signed-in variant takes the requester from the sign-in. No captcha is required by this module.
- **CH7.** **API and MCP tools.** The HTTP API and the module's MCP tools offer opening, reading, answering and listing tickets with the same permissions as the screens. A customer's own agent can open a ticket in its own tenant.

### The portal

- **PO1.** A **requester** reads their own tickets, answers them, attaches files, marks them solved and rates them (SA1). Internal notes, the assignee's notes and the audit are never shown.
- **PO2.** **Three kinds of requester.** (1) An **employee** signs in with the application's normal sign-in and holds `Helpdesk.Requester`. (2) A **customer with an account** is a user of their own tenant with `Helpdesk.Requester`. (3) An **outside person without an account** opens the portal through a **signed link** (PO3). A requester who also holds `Helpdesk.Requester.Company` sees the tickets of their company.
- **PO3.** **Signed link.** Each answer by e-mail carries a link that opens **that ticket only**, for `Helpdesk.Portal.LinkDays` days (default 30), with no password and no account created. The token is signed, names the tenant and the ticket, and is never put in an address that also carries personal data. Following an expired link offers to send a fresh one to the ticket's requester address.
- **PO4.** The portal also shows the knowledge base (KB2) and the web form (CH6).

### Assignment and the shared inbox

- **AS1.** **Views.** A support user sees the tickets they may read in **views**: "mine", "my teams' unassigned", "all open", "overdue", "waiting", and views a tenant defines by filters (status, priority, category, team, assignee, tag, due before). A view is a saved filter of the list; the list can be exported through the kit's export.
- **AS2.** **Assignment rules.** An assignment rule is data a tenant administrator keeps: an order, an on/off switch, a condition on the ticket's fields (channel, support address, category, priority, company, tag) and an action: a **team**, and an **assignee** that is a fixed user, **round-robin over the team's members who are available** (AS3), or a user mapped from a field. The first rule that applies wins. It runs when a ticket is created and when its team changes without an assignee.
- **AS3.** **Round-robin is the CRM's.** The module asks the CRM for the next person of a team through `ICrm.NextAssignee` ([CRM](crm.md) K1, RL4), passing `team:<teamId>` as the pool name (stored by the CRM as `helpdesk:team:<teamId>`) and the team's available members as the candidates; it keeps no round-robin order of its own. A member is available unless they marked themselves away.
- **AS4.** **A module may decide instead.** The CRM's `IAssignmentRule` is the extension point for the CRM's own records (leads and profiles) and is never given a ticket. A module that must choose the assignee itself listens to `helpdesk.ticket.created` and changes the ticket through the API. The tenant's own rule for the common case is the trigger action `assignNext` (TR1, AS3), not an extension point. If an AS2 assignment rule, `assignNext` and a module's API change act on one new ticket, they run in this order: the AS2 rule when the ticket is created, then the trigger on the `created` event in the same unit of work, then the module after the commit; the last change wins; the history says which one made each change. This is recorded in [ADR 0036](../adr/0036-helpdesk-add-on-free-and-commercial-parts.md).
- **AS5.** **Collision.** When two agents open the same ticket, each sees that the other is viewing or writing. A public message is refused with `409` if a message arrived since the agent opened the composer, and shown to them first.

### Triggers and time-based rules

- **TR1.** A **trigger** is data: a name, an order, an on/off switch, an **event** (created, changed, a message from the requester, a message from support), a **condition** on the ticket's fields and the event, and **actions**: set status, priority, category, team, assignee or a due time; give an unassigned ticket to the next available member of its team (`assignNext`, AS3); add or remove a tag; add an internal note; send a saved reply to the requester; notify users or a team by e-mail (one mail per person, with the rule's text and the ticket number only; the in-app notification follows when the kernel has such a channel, see question 4; built in eolent-helpdesk-dotnet#48). Triggers are audited when created, changed or switched.
- **TR2.** Triggers run in order after the change that fired them, in the same unit of work. A trigger fires at most once per ticket per event, and the changes of triggers fire further triggers to a depth of three, after which the chain stops and the audit says so. A trigger that cannot be evaluated is switched off and audited, and never stops the change.
- **TR3.** **Time-based rules** are triggers with a condition on time: "N business hours before a due time", "N days in `waiting for requester`", "N days in `solved`". The job `Helpdesk.Rules.Run` (every 5 minutes) evaluates them; each fires once per ticket and condition, so a repeat of the job changes nothing.

### Due times

- **DU1.** A ticket has a **first-response due time** and a **resolution due time**, each optional. They are set by hand (needs `Helpdesk.Tickets.Update`), by a trigger (TR1: "in N business hours of the team's calendar"), or by a provider behind `IServiceLevel` (K3). The last to set a due time wins, and the change is kept like a status change.
- **DU2.** **Business hours.** A team has a **calendar**: a working-day calendar of the kernel (`workingDays:CZ`, `workingDays:US` or a tenant's own, [ADR 0019](../adr/0019-background-jobs-and-the-scheduler.md)), opening hours per weekday and a time zone. "N business hours" counts only the hours the team is open.
- **DU3.** **Reminders.** Before a due time, a time-based rule (TR3) can remind the assignee or the team. A ticket past a due time that is not met is **overdue** and shows in the overdue view (AS1).
- **DU4.** **What is measured.** The **first response time** (from creation to the first public message from support) and the **resolution time** (from creation to the last move to `solved`) are recorded on each ticket in calendar time and in the team's business hours, from the status history (T2). Nothing pauses them in this module; pausing by status is the work of a provider behind `IServiceLevel`.
- **DU5.** **No service-level policies.** This module has no policies with targets, no clock that pauses, no breaches and no escalations: those are commercial ([ADR 0036](../adr/0036-helpdesk-add-on-free-and-commercial-parts.md)). A provider behind `IServiceLevel` may add them, in any add-on or in an application's own code.

### Knowledge base

- **KB1.** A user with `Helpdesk.Articles.Manage` writes **articles** in **categories**: a title, a body (rich text, sanitised), a language, a **visibility** (`public`, `signedIn`, `internal`) and a **state** (`draft`, `published`). Each published version is kept, and an article shows who published it and when.
- **KB2.** A published `public` article is readable without signing in, at an address made of the tenant's portal address and the article's slug; a `signedIn` article needs `Helpdesk.Requester` or any support permission; an `internal` one needs `Helpdesk.Tickets.Read`. Search covers the articles the reader may see, in their language first.
- **KB3.** **Suggestions.** When a ticket is opened in the portal or by an agent, the module suggests up to five articles by text match on the subject and the first message. This is the only built-in responder (R1).
- **KB4.** An agent can insert a link to an article in an answer; the portal counts how often an article was opened and whether the reader found it helpful.

### Saved replies

- **SR1.** A **saved reply** is a CRM e-mail template ([CRM](crm.md) E2), kept by this module with a team or for everyone, with the merge fields of the CRM and the fields of this module under its prefix: `{{helpdesk.ticketNumber}}`, `{{helpdesk.ticketSubject}}`, `{{helpdesk.portalLink}}`, `{{helpdesk.agentName}}`. The module prepares the message through `ICrm.RenderTemplate` ([CRM](crm.md) E2, K1), passing the values of its own fields. The CRM's template rules hold: a fixed set of fields, no code, a field without a value is refused, never sent as a gap.

### Teams

- **TM1.** A user with `Helpdesk.Teams.Manage` keeps **teams**: a name, members (active users; a user may be in several teams), a calendar (DU2), support addresses (CH1) and a default priority. A team in use is deactivated, never deleted.

### Time entries

- **TE1.** A support user logs **time** on a ticket: a duration in minutes, a date, a note and a **billable** flag. Each person edits only their own entries unless they hold `Helpdesk.Time.Manage`. Entries are listed per ticket, person and period and are exported through the kit's export.
- **TE2.** This module does not invoice time and has no balance: that is a commercial item (service contracts, [ADR 0036](../adr/0036-helpdesk-add-on-free-and-commercial-parts.md)).

### Satisfaction

- **SA1.** When a ticket becomes `solved`, the requester is asked once to rate it (`good` or `bad`, and a comment), in the e-mail and in the portal, unless the tenant switched ratings off (`Helpdesk.Satisfaction.Enabled`, default on). A rating can be changed until the ticket is `closed`. The request is not repeated when a ticket is reopened and solved again.

### Responder, service levels and entitlement

- **R1.** **Responder.** When a ticket is created or the requester writes, the module calls the registered `ITicketResponder` providers (K3) after the change is stored, outside its transaction. A provider may **propose** an answer (shown to the agent as a draft), **send** one (only when the tenant switched `Helpdesk.Responder.MaySend` on for that provider), add an internal note, run actions the tenant allowed for it, or **hand over** to a person. The free module ships one provider, the article suggestions of KB3.
- **R2.** A message sent by a provider is a public message whose author is the provider's agent principal, is audited with it, and is marked as automatic in the portal. A provider never acts with more permissions than its principal holds ([ADR 0011](../adr/0011-grants-within-the-callers-permissions.md)).
- **R3.** The tenant can switch each provider off. A provider that fails or times out never stops a ticket; the failure is audited without the ticket's text.
- **R4.** **Service levels.** On every creation, change of priority, team or status, and public message, the module tells the registered `IServiceLevel` provider (at most one per tenant) and stores the due times it answers (DU1). A provider may also record its own clock and breaches in its own tables and publish its own events. The free module ships none.
- **R5.** **Entitlement.** When a ticket is created, the module asks the registered `ITicketEntitlement` provider (at most one per tenant) whether the requester is entitled to support, and stores the answer's service-level name and balance reference on the ticket. A ticket of a requester who is not entitled is still created, gets the tag `not-entitled` and is shown so in the views; what happens next is up to the tenant's triggers. The free module's answer is "entitled".

### Option lists

- **OL1.** The tenant keeps **categories** and **close reasons**, each with a code and a display name per language, deactivated rather than deleted when in use. The module installs a starting set (`question`, `problem`, `request`, `other`).

### Reports

- **Q1.** Reports are computed from the stored history for a date range and optionally a team, assignee, category, channel or company. They are read-only API operations and pages; none stores a snapshot.
- **Q2.** **Volume:** tickets created and solved per day and per channel.
- **Q3.** **Backlog:** open tickets per status, team and age band, now and at the end of each day in the range.
- **Q4.** **Times:** first response time and resolution time (DU4), median and 90th percentile, in calendar time and in business hours.
- **Q5.** **Due times:** tickets that met or missed their due times, and the overdue tickets now.
- **Q6.** **Satisfaction:** the share of `good` ratings and the comments.
- **Q7.** **Time:** logged time per person, team, company and billable flag.

### Erasure

- **D1.** A user with `Helpdesk.Erase` erases a ticket's personal data on a data-protection request: the subject is replaced by a placeholder, the bodies and attachments of its messages are removed from file storage, the addresses of its participants and the values of its form fields (CH6) are removed, satisfaction comments are cleared; the number, times, team, priority and history stay, so reports hold; the status stays too, except that a ticket that is not closed becomes closed (below). An `erased` event is published. A ticket that is not closed is closed first (history source `system`, its closed time is set, and the requester can no longer change a rating, SA1), so that nothing is added to it later; mail that arrives for an erased ticket opens a follow-up ticket. Erasure cannot be undone.
- **D2.** When Parties publishes `parties.person.erased` or the CRM publishes `crm.lead.erased`, this module erases every ticket of that requester as in D1. A ticket of a company is erased when Parties publishes `parties.company.erased` and the ticket has no requester left.
- **D3.** Records of a mailbox that is removed and blocked-sender rows are erased with it or on request.

### Audit, concurrency, repeats

- **AU1.** Every change of a ticket, team, rule, trigger, article, saved reply, mailbox, form and option, every merge, erasure and every sent message is an audit entry with the person (or the agent and the person it acts for). A message's addresses, subject and body are never in an audit entry (M3).
- **AU2.** A tenant never sees another tenant's data. A requester never sees a ticket that is not theirs or, with `Helpdesk.Requester.Company`, their company's (PO2).
- **X1.** Every change of a ticket, team, rule, trigger, article, saved reply, mailbox or option requires the version the user last saw; a stale change is refused (`412`/`428`, as the API conventions define). Adding a message does not need the ticket's version (AS5 covers collisions).
- **X2.** Creating a ticket, adding a message, logging time, merging and opening a ticket through the form or the API take an idempotency key ([API conventions](../../spec/api-conventions.md) section 7); a message that arrives by mail is idempotent by its message id ([ADR 0035](../adr/0035-inbound-mail.md) decision 3, and the unique message id of the ERD for IMAP).
- **X3.** The rules that span rows (one ticket number per tenant, one message per message id, one rating per ticket, one firing of a time-based rule per ticket and condition) hold when two requests race: a unique index backs each, and a violation is answered with the same validation error as the check that runs first, never a `500`.

### Contract offered to other modules (ADR 0009, ADR 0023)

- **K1.** The module's Contracts (`Eolent.Helpdesk.Contracts`) offer `IHelpdesk`:
  - `OpenTicket(requester, subject, body, links)`, `AddMessage(ticketId, body, visibility)`;
  - `GetTicket(ticketId)`, `ListTickets(record)` for the tickets linked to another module's record, which that module shows on its own record pages.
- **K2.** The dependency is optional for the caller (ADR 0023): a module that shows tickets works without the add-on installed.
- **K3.** The **extension points** are public and documented, whatever uses them first (decision 3 of [ADR 0036](../adr/0036-helpdesk-add-on-free-and-commercial-parts.md)):
  - `ITicketResponder`: given a ticket and its new message, answers with a proposal, a message to send, a note, actions or a handover (R1 to R3);
  - `IServiceLevel`: given a ticket and what changed, answers with its due times (R4);
  - `ITicketEntitlement`: given a new ticket's requester and company, answers whether they are entitled, with a service-level name and a balance reference (R5).
  Each receives ids and fields; a responder also receives the text of the ticket's public messages, because it cannot answer without it, and is the only one that does.
- **K4.** The module reads parties only through the Contracts of [Parties](parties.md), and leads, templates, the timeline and the round-robin only through the Contracts of the [CRM](crm.md) (K1 there). It never reads their tables.

## 5. Lifecycles

| Entity | States | Transitions |
|---|---|---|
| Ticket | `new`, `open`, `waiting for requester`, `waiting for third party`, `solved`; final: `closed` | as T2; a `closed` ticket's status, priority, category, team and assignee never change (its requester changes only by T9, its content only by erasure, D1); a message to a closed ticket opens a new one, except a merged ticket, whose messages go to the survivor (T6) |
| Article | `draft`, `published` | draft → published; published → draft (unpublish); each published version kept |
| Mailbox | active, failing, removed | as in the CRM (E4 there) |
| Team | active, inactive | either way |

**The four states of a hosting console.** An application that shows its customers only four states maps them so: new → `new`; waiting for us → `open` and `waiting for third party`; waiting for the customer → `waiting for requester`; solved → `solved` and `closed`.

## 6. Permissions

All permissions follow the [permission contract](../../spec/permissions.md).

| Permission | Allows |
|---|---|
| `Helpdesk.Tickets.Read` / `Create` / `Update` | ticket operations, internal notes (`Update`) |
| `Helpdesk.Tickets.Reply` | public messages |
| `Helpdesk.Tickets.Merge` | merge (T6) |
| `Helpdesk.Requester` | the portal: one's own tickets |
| `Helpdesk.Requester.Company` | the portal: one's company's tickets |
| `Helpdesk.Teams.Manage` | teams, calendars, support addresses |
| `Helpdesk.Rules.Manage` | assignment rules, triggers and time-based rules |
| `Helpdesk.Articles.Manage` | the knowledge base |
| `Helpdesk.Replies.Manage` | saved replies |
| `Helpdesk.Mailboxes.Manage`, `Helpdesk.Forms.Manage` | mailboxes and the inbound endpoint; web forms |
| `Helpdesk.Options.Manage` | categories, close reasons, status names |
| `Helpdesk.Time.Manage` | other people's time entries |
| `Helpdesk.Responders.Manage` | switching responders on and off, `MaySend` and their allowed actions |
| `Helpdesk.Reports.Read` | reports |
| `Helpdesk.Erase` | erasure (separate on purpose) |

A support user who may read tickets reads all tickets of the tenant. Restricting a support user to their teams' tickets uses the kernel's own-records rule ([ADR 0034](../adr/0034-own-records.md)) once this module adopts it; that is free.

## 7. Events

All are published in the same transaction as the change (outbox), tenant-scoped, with the ticket id as `subject`. An event carries ids and what changed, **never an address, a subject, a body or a name** (M3).

| Event | When |
|---|---|
| `helpdesk.ticket.created` | a ticket is opened; carries its channel, team, priority and category |
| `helpdesk.ticket.assigned` | the team or assignee changes |
| `helpdesk.ticket.status-changed` | the status changes; carries the old and new status code |
| `helpdesk.ticket.priority-changed` | the priority changes |
| `helpdesk.ticket.replied` | a public message is added; carries its direction and author kind, not its text |
| `helpdesk.ticket.solved`, `.closed`, `.merged`, `.erased` | the ticket reaches that point |
| `helpdesk.ticket.due-reminder` | a reminder before a due time fired (TR3) |
| `helpdesk.ticket.rated` | a requester rated a ticket |
| `helpdesk.mailbox.failing` | a mailbox started to fail (its id, no credentials) |

A provider behind `IServiceLevel` publishes its own warning and breach events under its own module name. Every event is available to outgoing webhooks ([ADR 0021](../adr/0021-webhooks-in-and-out.md)) without code of this module.

## 8. Screens (the React kit, `@eolent/helpdesk`)

The **inbox** with views; the **ticket page** with the conversation, internal notes, the requester's CRM timeline, links, time entries and the composer with saved replies and article suggestions; a **tickets panel** that another module can put on its own record pages; the **portal** (my tickets, a ticket, the knowledge base, the form); the **knowledge base** editor; settings pages for **teams and calendars**, **assignment rules**, **triggers**, **saved replies**, **mailboxes and forms**, **options** and **responders**; and the **report** pages.

## 9. Out of scope for v1

- Service contracts and entitlements, service-level management, and an AI support responder: the commercial `helpdesk-pro` ([ADR 0036](../adr/0036-helpdesk-add-on-free-and-commercial-parts.md)). Skills-based routing and service analytics are candidates and not reserved; they are not in v1 either.
- Chat, voice, social and messaging channels; a community forum; a report builder; IT service management (assets, configuration items, change and problem management); a general workflow designer.
- Projects and timesheets for work that is not a ticket.
- Domain matching of a sender to a company; storing attachments above the mail contract's limits (their names and sizes are kept, [ADR 0035](../adr/0035-inbound-mail.md) decision 5).

## 10. Open questions

1. **IMAP and private networks.** Settled in the mailbox step (eolent-helpdesk-dotnet#46): the address check of ADR 0025 applies to the IMAP connection. The reader asks the kernel's outgoing-address guard, under the outgoing client name `helpdesk-imap` that the module registers, for the allowed addresses and connects to them over its own socket, not through the HTTP client. A private address is reachable only when the operator lists its network for that client (`AllowedNetworks`, ADR 0025); loopback, link-local, unspecified, multicast and the cloud metadata addresses stay refused whatever the list says. The list comes only from the deployment's configuration, never from the mailbox's own settings (ADR 0025), and the question was settled on 2026-12-28. The CRM's question 1 is the same and is settled the same way (its own step).
2. **Own records for support users.** Whether v1 restricts support users to their teams' tickets with the own-records rule, or reads all as written in section 6, is decided when the rule has been built in both kernels.
3. **The form's abuse limit.** CH6 relies on a rate limit without a captcha; whether the kernel's rate limiting is enough for a public form is checked in the build step of the form.
4. **In-app notification.** The `notify` action (TR1) sends e-mail only, because the kernel has no in-app notification channel. Whether the module waits for a kernel channel or keeps its own is decided when the kernel plans one; until then a rule that must reach someone uses e-mail.

## 11. Enforced by

Each requirement is tagged on at least one test in the module repository once the module exists (`scripts/requirements-check.mjs`, as for the other PRDs). Before that, this table says what is meant to hold each one.

| Requirement | Check |
|---|---|
| T1, X3 (one number per ticket) | A unique index on `(tenantId, number)` (see the [ERD](../erd/helpdesk.md)) and a contract test where two creates race on PostgreSQL and SQL Server |
| T2, T4, DU1 (every change kept) | Domain tests, and a test that no code path changes a status, priority, team, assignee or due time without writing its history row |
| M1, PO1 (a note is never shown) | A test that reads a ticket with a note through the portal, the API as a requester, the e-mail sent and the events, and finds the note in none |
| M3 (nothing personal in logs, events, audit) | A test that opens, answers and fails a ticket by mail and searches the log, trace, event and audit output for its addresses, subject and body |
| CH2, X2 (threading, once per message) | Tests that deliver a reply with a token, with headers only and with neither, and the same message twice, by webhook and by IMAP |
| CH4 (loops) | A test with an auto-reply and with a burst from one address |
| PO2, PO3, AU2 (who sees what) | Conformance tests that a requester sees only their tickets, a company requester their company's, and a signed link one ticket until it expires |
| AS3 (the CRM's round-robin) | A test that two teams keep separate orders and that the CRM's cursor table holds them |
| TR2, TR3 (depth, once) | A test with two triggers that fire each other, which stops at depth three, and a time-based rule run twice that fires once |
| DU2, DU4 (business hours) | Tests on fixed calendars across a weekend and a public holiday |
| R1 to R5 (extension points) | Contracts tests with test providers, including a responder that fails and one that may not send |
| D1, D2 | Tests of erasure of a ticket and of the reaction to `parties.person.erased` and `crm.lead.erased` |
| Q2 to Q7 | Report tests on fixed histories |
| X1, X2 | The black-box conformance suite for concurrency and idempotency |
| K1, K2 | Contracts tests, and a test that an application without the module starts |
| Permissions, events | The module manifest, validated by `npm run validate` and by the manifest checks |
