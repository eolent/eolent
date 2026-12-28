# PRD: CRM

- **Module:** `crm`
- **Status:** Draft
- **ERD:** [CRM](../erd/crm.md)
- **Code:** `eolent-crm-dotnet` and `eolent-crm-react`, to be created (Kotlin later). The catalog entry is added with the first release, because the catalog lists only modules that can be installed ([modules/catalog.json](../../modules/catalog.json)).
- **Date:** 2026-12-17
- **Plan:** `CRM-PLAN.md` in the strategy repository (decisions CRQ1 to CRQ10, all decided). This PRD turns its sections 3 to 7 into testable requirements; where this text and the plan differ, the plan's decision wins and this text is corrected.
- **Depends on:** `parties` (a lead becomes a person and a company there; the CRM keeps its own facts about them, keyed by their ids), `identity` (Contracts: `IPrincipalDirectory`, who holds a role and a person's e-mail address), `jobs` (reminders, mailbox polling, nurture steps), `settings`. `mail` and `files` are **optional** dependencies ([ADR 0023](../adr/0023-optional-module-dependencies.md)): without `mail` nothing is sent and logging still works; without `files` a logged message keeps its subject, participants and time but no body.
- **Used by:** any module that wants a timeline, tasks or leads on its own records, and the customer's own product, which records signals. The first private user is the hosting service's funnel (plan section 8).

## 1. Purpose

A sales or account team needs one place that says who the people and companies are that it works with, what has happened with each of them, what is planned next, and which deals are open. The CRM adds that on top of [Parties](parties.md): **leads** (people not yet known well), a **profile** of each party (owner, lifecycle stage, tags, score), **activities** and a **timeline**, **e-mail** logged to the records it concerns, **pipelines and opportunities**, and **signals** from the customer's own product. Parties stays small; every sales fact is CRM data keyed by the party's id ([ADR 0009](../adr/0009-cross-module-references.md)).

**Free and paid.** This add-on is open source and complete for a team ([ADR 0031](../adr/0031-crm-add-on-free-and-commercial-parts.md)). The commercial `crm-pro` add-on (sequences, forecasting with quotas, predictive scoring, territories, open and click tracking) comes after 1.0 and is **not** part of this PRD; this module only offers the hooks it needs: the events, the extension points `ILeadScorer` and `IAssignmentRule`, and the read model.

**Only a person acts in a person's name.** An agent may record signals, create leads and read, with the permissions it was granted; it never sends a message as a person without the person's own permission `Crm.Email.Send` ([ADR 0008](../adr/0008-agent-posture.md)).

## 2. Users

| Who | What they do |
|---|---|
| A salesperson or account manager | Works their leads and opportunities, logs calls and meetings, sends e-mail from a record, sees the next step of each deal |
| The team lead | Assigns leads, sees the pipeline and who has overdue tasks, reads conversion by source |
| The marketer | Captures leads from a website form, imports a list, reads which source brings leads that convert |
| The tenant administrator | Sets pipelines, lifecycle stages, rules, templates and mailboxes; decides who may do what |
| Central IT | Reads the audit log; knows that mailbox passwords are secrets, that personal data can be erased and that consent is recorded |
| The customer's own product, or another module | Creates leads, records signals, reads the lifecycle stage, puts the timeline on its own records |

## 3. Concepts

- **Lead.** A person (and, as text, a company) that the team does not yet know well: a sign-up, a form, a list. It has a **source**, a **status** and an **owner**. **Converting** a lead creates or links the [Parties](parties.md) person and company, optionally opens an opportunity, and makes the lead history.
- **Profile.** The CRM's facts about one Parties person or company: **owner**, **lifecycle stage**, **tags**, **score**. It is created when first needed.
- **Lifecycle stage.** Where a person or company stands with us: a tenant list (`lead`, `active`, `qualified`, `customer`, `former customer` to start). Every change is kept with its time.
- **Activity.** A `call`, `meeting`, `task`, `note` or `email`, linked to one or more records (a lead, a party, an opportunity, or a record of another module).
- **Timeline.** The activities, logged e-mail, signals and stage changes of a record in time order.
- **Pipeline, stage, opportunity.** A pipeline is an ordered list of stages, each `open`, `won` or `lost`, with a default probability. An opportunity is a possible sale in one pipeline, at one stage.
- **Signal.** A fact from the customer's own product: a sign-up, a first deployment, a plan change. It belongs to a lead or a party and can move a stage or add to a score.
- **Rule.** A tenant's own instruction of the form "when this happens, do this": add points, assign an owner, move a lifecycle stage, send a message.
- **Consent and suppression.** Whether an address may receive messages that are not one-to-one, and why.

## 4. Requirements

### Leads

- **L1.** A user can create, read, change and list leads. A lead has a **name** and/or an **e-mail** (at least one), a **phone**, a **company name** (text), a **country**, a **preferred language**, a **source** (from the tenant's list, OL1), a **note**, an **owner** (an active user) and a **status**. Nothing else is required.
- **L2.** The status is `new`, `working`, `nurture`, `qualified`, `disqualified`, `converted` or `merged`. A user moves a lead between the first four freely. `disqualified` needs a **reason** from the tenant's list; a disqualified lead can be moved back to `working`. `converted` and `merged` are final and are set only by conversion (L5) and merge (I2).
- **L3.** **Capture.** A website, form tool or the customer's product creates a lead through an endpoint that uses the kernel's incoming-webhook helper ([ADR 0021](../adr/0021-webhooks-in-and-out.md), decision 6): signed, size-capped, the tenant taken from the endpoint, idempotent. It takes the fields of L1, a source, and optionally a consent record (C1). A form posted twice, or a second capture with the same e-mail as an open lead, does not create a second lead: it adds a note activity to the first and answers with its id.
- **L4.** **Duplicate check when created by hand.** A lead whose normalised e-mail equals that of another lead that is not `converted`, `merged` or `disqualified` is refused with `409 Crm.Leads.Duplicate` naming the existing lead. The answer also lists, as a warning and without refusing, the Parties people and companies with the same e-mail. Normalisation is done by the application, as in Parties.
- **L5.** **Conversion.** A user with `Crm.Leads.Convert` converts a lead in one call: for the person, either an existing Parties person (by id) or a new one; for the company, the same (or none, for a private individual); and optionally a new opportunity (pipeline, stage, name, value, close date). Parties' own rules apply to what is created (C3 and P3 of the Parties PRD; a refusal names the existing record and nothing is converted). The lead gets the ids it was converted to and becomes `converted`; its activities, signals, score entries and tags move to the person (or the company when there is no person); consent records are kept per address (C1) and need no move. **Collisions on the move** never fail the conversion: a score entry for a rule and trigger the person already has is dropped (the person's stays); a tag the person already has is dropped; an activity already linked to the person keeps its one link; the new profile's lifecycle stage is the one named in the call, or the tenant setting `Crm.Conversion.Stage` (default `qualified`). Converting is audited and publishes `crm.lead.converted`.
- **L6.** **Owner.** A new lead gets an owner from the assignment rules (RL4) or, if none applies, from the user who created it; with neither, it has none and appears in an "unassigned" view. An owner must be an active user.
- **L7.** A lead is never deleted. It is disqualified, converted or merged, or erased on a data-protection request (D1).

### Profiles and lifecycle stages

- **P1.** A **profile** exists for a Parties person or company the CRM has something to say about. It is created the first time an owner, a stage, a tag, an activity link or a score is set for the party; reading a profile of a party that has none returns the empty defaults. A profile of a deactivated party stays readable and is left out of lists unless asked for.
- **P2.** The **owner** is an active user. Changing it is audited and publishes `crm.profile.owner-changed`.
- **P3.** The **lifecycle stage** comes from the tenant's list (`Crm.Options.Manage` keeps it, OL1). **Every change is kept** as a row with the old stage, the new stage, the time, who or what caused it (a user, a rule and the signal that fired it) and publishes `crm.profile.stage-changed`. A stage in use cannot be removed, only deactivated.
- **P4.** **Tags.** A person, company, lead or opportunity has up to 50 tags of up to 50 characters. Tags are created by use, matched without regard to case and accents, and listed per tenant. Filters and lists can select by tag.
- **P5.** The **score** of a lead or profile is the sum of its live score entries (RL3). It is shown with the entries that make it up, so "why is this 60" has an answer.

### Option lists

- **OL1.** The tenant keeps five short lists, each with a code and a display name in every language the tenant uses, **deactivated** rather than deleted when in use: **lifecycle stages**, **lead sources**, **disqualification reasons**, **lost reasons** and **signal kinds**. The module installs a starting set for each, so it works at once. Lead sources start with `web`, `import`, `referral`, `event`, `product`, `support`, `other` (`support` is used by the [Helpdesk](helpdesk.md) add-on for a sender it does not know).

### Activities and the timeline

- **A1.** A user can create, read, change and list activities of the kinds `call`, `meeting`, `task`, `note` and `email`. An activity has a **subject** (up to 255 characters), a **body** (up to 10,000 characters; for `email` the body is kept as in E5), an **owner**, and a time: a `task` has a **due time**, a `meeting` a start and an end, a `call` or `note` the time it happened. A `meeting` also has a location (text) and **attendees**: people (Parties ids), leads and users.
- **A2.** **Links.** An activity belongs to one to twenty **records**: a lead, a person, a company or an opportunity of this module, or a record of another module named by `module`, `entityType` and `entityId` (kept as text, no foreign key, ADR 0009). The existence of a record of this module is checked when linking; that of another module's record is not, and a link to a record that is later deleted is left as it is.
- **A3.** **Tasks.** A task is **open** until it is marked done (with who and when); a done task can be opened again. The job `Crm.Reminders.Run` (every 15 minutes) reminds the owner of a task that has become due: in the app (the count of "My tasks"), and by e-mail when `mail` is installed, once per task (the key holds no personal data, ADR 0027). A task that is done sends no reminder.
- **A4.** **Next step.** For a lead and for an opportunity the **next activity** is the earliest open task or future meeting linked to it. An open opportunity without one, or with only overdue ones, is **flagged**, and the list can be filtered to the flagged ones.
- **A5.** **Timeline.** For one record (a lead, a party, an opportunity, or a record of another module by `module`, `entityType` and `entityId`) a user reads the items in time order, newest first, with cursor pagination: activities, logged e-mail, signals, lifecycle stage changes, lead status changes, opportunity stage changes and conversions. A user without `Crm.Email.Read` sees a logged e-mail as its subject-less entry (the sender and time only); without `Crm.Signals.Read` a signal shows its kind and time without its data.
- **A6.** Deleting an activity is audited and needs `Crm.Activities.Delete`, except that the **owner of a task or note may delete their own** without it. A logged e-mail activity is never deleted this way (it goes with erasure, D1, D2). Deleting removes the activity with its links and attendees; the timeline of the records no longer shows it.

### Opportunities and pipelines

- **O1.** A tenant keeps one or more **pipelines**. A pipeline has a name and an ordered list of **stages**; each stage has a name, a **kind** (`open`, `won` or `lost`) and a default **probability** from 0 to 100 (100 for `won`, 0 for `lost`). A pipeline has at least one `open`, one `won` and one `lost` stage. The module installs a pipeline `sales` with the stages `new`, `qualified`, `proposal`, `negotiation`, `won` and `lost`.
- **O2.** A user creates an opportunity with a **name**, a **company** and/or a **person** (active Parties records, checked through the Parties Contracts, K4 of the Parties PRD), optional further **contacts**, a **pipeline** and an open **stage**, an optional **value** and **currency** (ISO 4217, required when a value is given), an **expected close date**, an **owner** and a **source**. The probability starts as the stage's and may be changed between 0 and 100 while the opportunity is open.
- **O3.** **Stage changes.** A user moves an opportunity to any stage of its pipeline. **Every move is kept** with the old stage, the new stage, the time and the user, and publishes `crm.opportunity.stage-changed`. Moving to a `lost` stage needs a **lost reason** from the tenant's list; moving to a `won` stage sets the close time. Moving out of `won` or `lost` into an open stage (**reopening**) needs `Crm.Opportunities.Reopen` and **clears `closedAt` and the lost reason**, so reports Q2 to Q4 do not count the deal as won or lost until it closes again; the stage change keeps what it was.
- **O4.** An opportunity is never deleted. It is closed as lost, or erased on a data-protection request (D1). A pipeline or a stage that opportunities use cannot be removed, only renamed; a stage cannot change its kind while opportunities are in it.
- **O5.** An opportunity can name **related documents** of other modules (a quote or an invoice of Invoicing, for example) by `module`, `entityType`, `entityId` and a title. The CRM does not keep products, prices or quotes: it has no dependency on Invoicing.
- **O6.** The value is not converted between currencies: totals and reports are per currency.

### E-mail

- **E1.** **Sending from a record.** A user with `Crm.Email.Send` writes a message to people or leads linked to the record, from the composer or from a template. With `mail` installed it is queued through the kernel's mail sender inside the unit of work ([ADR 0027](../adr/0027-outgoing-email.md)): a rolled-back change sends nothing. The **From** address is the tenant's configured sender (the mail contract does not let a caller choose it) and **Reply-To** is the sending user's address. The sent message is logged as an `email` activity on the records it concerns. Each message goes to the addresses of its recipients; the key has no personal data.
- **E2.** **Templates** have a name, a language, a subject and a body with merge fields (`{{lead.name}}`, `{{person.firstName}}`, `{{company.name}}`, `{{opportunity.name}}`, `{{owner.name}}`). The set of fields is fixed; a template cannot run code or read other data. Another module that prepares a message from a template through `RenderTemplate` (K1) passes values for **its own fields**, named `{{<module>.<field>}}`; the set of each module's fields is fixed by that module's PRD, and the CRM fills them with what the caller passed and nothing else. A field with no value is refused when the message is prepared, never sent as an empty gap. The template for a recipient is the one in their preferred language (Parties has one), then the tenant's default culture.
- **E3.** **Logging by forwarding.** A message is recognised as already logged only by an unchanged `Message-Id`; a manual forward gets a new one and is logged as a message of its own, which is accepted in v1. Each tenant has a **logging address**. The mail service's inbound-parse feature (or any service that can post a message) calls an endpoint of this module, built on the kernel's incoming-webhook helper; a small **adapter** per provider maps the provider's payload to the module's own. The message is matched to leads and people by the addresses in it (exact, normalised; domain matching is not in v1) and logged to every match as an `email` activity. A message that matches nobody goes to a **review list**, where a user links it to records or ignores it; unreviewed messages are erased after `Crm.Mail.UnmatchedRetentionDays` days (default 30).
- **E4.** **Mailbox sync over IMAP.** A tenant administrator registers a **mailbox** (server, port, user, folders to read). The password is a secret that belongs to the record ([ADR 0026](../adr/0026-secrets-that-belong-to-a-record.md)). The job `Crm.Mailboxes.Poll` reads new messages of the chosen folders over a TLS connection and logs the matching ones as in E3. It **never changes or deletes anything on the server**; it keeps the last position read per folder and recognises a message it has seen by its Message-Id, so a repeat is harmless. A mailbox that fails repeatedly is marked and the administrator is told through the audit log and an event, never with the credentials.
- **E5.** **Storage.** The body of a logged message is stored through the `files` module's Contracts as a file that belongs to the message ([ADR 0029](../adr/0029-files-on-a-record.md)), not in a table row. Attachments are not stored in v1: their names and sizes are listed. A message's addresses, subject and body are never written to a log, trace, event, audit entry or exception message ([ADR 0027](../adr/0027-outgoing-email.md), R2); only the message id and the number of recipients may be.
- **E6.** **Threads.** Messages are grouped by their `In-Reply-To` and `References` headers into a thread, shown together on the timeline.
- **E7.** **No tracking.** This add-on adds no tracking pixel and no link rewriting to any message. Open and click tracking is a commercial item (`crm-pro`).
- **E8.** **Calendar and mailbox sync** with Google Workspace and with Microsoft 365 is planned for this add-on after its first release (plan step R7) and is not part of this PRD yet. IMAP and forwarding are the supported ways to log mail.

### Signals

- **S1.** The customer's own product or another module **records a signal**: a `kind` from the tenant's list, the time it happened, an `externalId` (unique per kind, so a repeat is the same signal), a small `data` object (up to 4 KiB), and who it is about: a **lead**, a **person**, a **company**, or an **e-mail address**. An address that matches a lead or a person is attached to it; one that matches nobody creates a lead (source `product`) when the tenant setting `Crm.Signals.CreateLeadForUnknown` is on (default), and is refused when it is off.
- **S2.** A signal is stored once and never changed. It appears on the timeline (A5) and is available to rules (RL2). `data` carries only what the caller sends; the guide tells callers to keep personal data out of it, and the module never copies it into events.
- **S3.** The Contracts and the HTTP API offer the same operation. An agent or a service principal may record signals when it holds `Crm.Signals.Record`.
- **S4.** A signal kind is created by an administrator before use; a signal of an unknown kind is refused. The module installs `signed-up`, `first-deploy`, `plan-changed`, `production-requested`, `left` and `inactive` as examples; a tenant uses what it needs and deactivates the rest.

### Rules, scoring and assignment

- **RL1.** A **rule** is data that a tenant administrator keeps, not code: a **kind**, a name, an order, an on/off switch, a condition and an action. The kinds are `score`, `assign`, `stage` and `nurture`. Rules are audited when created, changed or switched.
- **RL2.** Rules run when a lead is created, when a lead's status or a profile's lifecycle stage changes, and when a signal is recorded. A rule fires at most once per record per triggering event, and the actions of rules can trigger further rules to a depth of three, after which the chain stops and the audit log says so.
- **RL3.** **Scoring.** A `score` rule adds **points** (positive or negative) to a lead or profile when its condition holds (a field has a value, a signal of a kind arrived, a tag is set). The points may **decay** over a number of days. Each addition is a **score entry** that names its rule and trigger, so the score is the sum of live entries (P5). A module may replace the scorer through the extension point `ILeadScorer`; the built-in one is the default.
- **RL4.** **Assignment.** An `assign` rule picks an owner for a new or unowned lead or profile: a fixed user, **round-robin** over the active holders of a role (in the order of who was assigned longest ago; another module uses the same round-robin over its own set of people through `NextAssignee`, K1), or by **the value of a field** mapped to a user (for example the country). The first rule that applies wins. An extension point `IAssignmentRule` lets a module decide instead. Record visibility by team (territories) is not part of this add-on.
- **RL5.** **Stage rules.** A `stage` rule moves a lead's status or a profile's lifecycle stage when a signal arrives or a condition holds, for example "`first-deploy` moves to `active`". By default it never moves a stage **backward** in the tenant's order of stages; a rule can say it may. The change is a normal stage change (P3) and names the rule and the signal.
- **RL6.** **Nurture steps.** A `nurture` rule sends **one** template to a lead or person after a delay when a signal arrives or a status changes, once per recipient and rule (a repeat of the trigger sends nothing more). It sends only under the conditions of C3. This is the whole of automation in this add-on: there are no multi-step sequences, which are commercial.
- **RL7.** A rule that cannot be evaluated (a field that does not exist) is switched off and audited, and never stops the event that triggered it.

### Consent and suppression

- **C1.** The module records, per address and **purpose** (`newsletter`, `product-updates`, `sales`, and others the tenant names), whether the person consented or another lawful basis applies (`consent`, `legitimateInterest`, `contract`), when, and from where. A capture (L3) may bring one. Withdrawal is a new record, not an edit.
- **C2.** A **suppression list** per tenant holds addresses that must not receive messages that are not one-to-one: reason `unsubscribed`, `bounced`, `complained` or `manual`, with the time. Adding an address is audited; removing one needs `Crm.Consent.Manage`.
- **C3.** A message that is **not one-to-one** (a nurture step, RL6) is sent only if the address is not suppressed and a record for its purpose exists that has not been withdrawn. Otherwise nothing is sent and the reason is recorded on the activity.
- **C4.** Every such message carries a plain **unsubscribe link** to an endpoint of this module (a signed token, no sign-in) that adds the address to the suppression list and withdraws its purposes. A message from a person, written in the composer to one recipient, does not need consent and is not blocked by suppression; the composer shows a warning for a suppressed address.
- **C5.** Whether and for which messages the law requires this is confirmed with an attorney together with the product's privacy page. The requirements above are the product's rules and are kept free ([ADR 0031](../adr/0031-crm-add-on-free-and-commercial-parts.md), decision 4).

### Duplicates, import and export

- **I1.** A user with `Crm.Leads.Import` imports leads from a file of rows. The file is read and **checked first**; the result lists, per row, what would be created, what is a duplicate (L4) and what is invalid, and **nothing is written until the person confirms**. Each row follows the rules of a lead created by hand and a source `import`. An import never changes an existing lead. Until the kit's import component exists, the same two steps are offered as an API that takes up to 1,000 rows per call.
- **I2.** **Merge.** A user with `Crm.Leads.Merge` merges two leads that are not final: the surviving lead keeps its own facts and gains the other's activities, signals, score entries and tags (consent is per address and needs no move, C1), with the collision rule of L5; the other becomes `merged` and points at the survivor. A merge is audited and cannot be undone. Merging two Parties records is not part of this module (Parties v1 has no merge).
- **I3.** **Export.** Lists of leads, opportunities and activities use the React kit's export to Excel (planned in the user-benefits work, not yet released), which runs the list's own operation with its own permission, filter and tenant. This module adds no separate export.

### Reports

- **Q1.** Reports are computed from the stored history (stage changes, status changes, activities), for a **date range** and optionally one owner, pipeline or source. They are read-only API operations and pages; none stores a snapshot.
- **Q2.** **Pipeline:** per stage the number of opportunities, their value and the value weighted by probability, per currency.
- **Q3.** **Conversion by source:** per lead source, the leads created in the range, how many became `qualified`, how many were converted and how many of those have a won opportunity.
- **Q4.** **Sales figures:** win rate (won divided by won plus lost, closed in the range), average value of won opportunities, **sales cycle** (days from creation to won, average and median) and **velocity**: the number of open opportunities, times the win rate, times the average won value, divided by the average cycle in days.
- **Q5.** **Activity:** activities done per owner and kind in the range; open tasks overdue.
- **Q6.** **Stale deals:** open opportunities with no next step (A4) or with no activity for `Crm.Stale.Days` days (default 14).
- **Q7.** **Lifecycle funnel:** the number of profiles that entered each lifecycle stage in the range, and the median time between consecutive stages, from the stage changes (P3). This is the report the hosting funnel uses.

### Erasure and deactivation

- **D1.** A user with `Crm.Erase` erases a lead or an opportunity's personal data on a data-protection request. Erasure is in place: names, e-mail (and its normalised key), phone, company name and notes of a lead are replaced by placeholders or cleared, the lead stops counting as open so its address is free for a new lead, and its country and language stay (they identify no one); for an opportunity, its name is replaced by a placeholder, its contacts and related-document titles are removed and the bodies of activities linked only to it are removed, while stage, value, dates and history stay; the bodies of activities linked only to it are removed, and its logged e-mail is treated as in D2: the lead's address is removed from every message, and a message the lead was the only participant of loses its subject and stored body, signals' `data` is cleared, consent records of the address are removed, a suppression of the address stays only as a keyed hash of the normalised address (no readable address, no link to the lead) so the address is still refused mail, and an `erased` event is published. Ids stay so references hold. Erasure cannot be undone.
- **D2.** When Parties publishes `parties.person.erased` or `parties.company.erased`, this module erases the profile, tags, score entries and signals' `data` of that party, removes the party's addresses from every logged message, and removes the body and subject of a message that no remaining participant is on. When Parties publishes `...deactivated`, the party's profile is hidden from lists but not changed.
- **D3.** Unmatched mail (E3) and records of a mailbox that is removed are erased with it.
- **D4.** **What each erasure clears.** Lead (D1): name, `email`, `emailKey`, phone, company name, note, and the open marker. Opportunity (D1): name, contacts, related-document titles. Party (D2): profile, tags, score entries, signal `data`, and the party's rows in `EmailParticipant` (address and key). Logged e-mail (D1, D2): the erased person's or lead's address rows always; subject, stored body and attachment names only once no participant remains. Unmatched mail (E3, D3): the whole row, including `fromAddress`, is deleted. Consent: the address's rows are deleted. Suppression: the address is replaced by a keyed hash of it and `addedBy` is cleared, so a suppressed address stays suppressed and nothing readable remains. The hash is **pseudonymous personal data, not anonymous**, like the tombstone of [ADR 0009](../adr/0009-cross-module-references.md): it is kept to honour the person's objection to mail (the retention basis is that objection, an obligation not to contact), it is protected data, and it is never shown in a list (the list shows `[erased]` with the row's id, reason and time). **Removal** (C2) is by that row id, so an operator can remove an erased entry without knowing the address, but cannot find one by address: the address filter of the list matches plain rows only. **Only erased rows are hashed; a live row keeps its normalised address**, which the mail check and the list need. So every suppression check, add and unsubscribe looks for **both forms** of the normalised incoming address (the plain key and the `h:` hash) and treats either as a hit, so a mail check, a re-subscribe and the unique key `(tenantId, addressKey)` all meet an erased row and never write a second row for the same address. **The key** is the per-tenant secret setting `Crm.Suppression.HashKey` (a credential, handled as ADR 0009 requires). **A production host sets it.** When it is empty a key derived from the tenant is used, which anyone who knows the tenant can recompute: it keeps the feature working in development and tests, but gives **no protection** of the hashed rows, so the hash then only hides addresses from a reader who cannot recompute it. It is per tenant on purpose, so that one tenant's key says nothing about another's, which differs from the installation-wide secret of the Parties tombstones. **Losing or changing the key** makes the erased rows match nothing, and they cannot be rehashed because the addresses are gone, so the key is kept like any credential and a change is a decision, not a routine rotation. **When the retention basis ends the hashed row is deleted**, as ADR 0009 does for a tombstone: the basis is the person's objection to mail, so it ends when they ask to receive mail again (removal from the list with `Crm.Consent.Manage`, C2, followed by a new consent) or when the tenant is removed; until then the row is kept. The ERD columns named are cleared in place or the row is deleted, as stated for each table.

### Audit, concurrency, repeats

- **AU1.** Every change of a lead, profile, owner, stage, opportunity, rule, pipeline, template, mailbox, consent record and suppression, every conversion, merge, erasure and every sent message is an audit entry with the person (or the agent and the person it acts for). A message's addresses, subject and body are never in an audit entry (E5).
- **AU2.** A tenant never sees another tenant's data.
- **X1.** Every change of a lead, profile, opportunity, pipeline, rule, template, mailbox or option requires the version the user last saw; a stale change is refused (`412`/`428`, as the API conventions define).
- **X2.** Creating a lead, an activity, an opportunity or a record of any list, capturing a lead, converting, merging, sending a message and recording a signal take an idempotency key ([API conventions](../../spec/api-conventions.md) section 7); a signal is also idempotent by its `externalId` (S1). The creates that conversion makes in Parties are not covered by this key: they use a record id the CRM derives (X3, Parties K6).
- **X3.** **Conversion is safe to repeat.** Each create call to Parties carries a **record id derived from the lead's id and the step** (the CRM derives it, as a name-based UUID of `crm-convert:<leadId>:person`, `:company` or `:membership`; Parties only requires a non-nil UUID), and Parties answers a repeat of an id with the record it created the first time (Parties K6). The lead also stores the ids as each step completes. So a conversion that stopped half way, even between the Parties create and the lead storing the id, is finished by repeating the call and creates nothing twice. Parties' own refusals (a duplicate number, for example) still stop a conversion and name the existing record. Whether the Parties write can also join this module's transaction is an open question (section 10); the idempotency key is required either way.
- **X4.** The rules that span rows (one open lead per e-mail, one score entry per rule and trigger, one logged message per Message-Id) hold when two requests race: a unique index backs each (a conversion racing another is settled by the lead's version token, X1), and a violation is answered with the same validation error as the check that runs first, never a `500`.

### Contract offered to other modules (ADR 0009, ADR 0023)

- **K1.** The module's Contracts (`Eolent.Crm.Contracts`) offer `ICrm`:
  - `CreateLead`, `RecordSignal`, `GetProfile(partyKind, partyId)`;
  - `LogActivity(record, kind, subject, body)`;
  - `GetTimeline(record)`, which other modules show on their own record pages;
  - `NextAssignee(name, candidates)`: the round-robin of RL4 over a set of people that the caller names, such as a team of the [Helpdesk](helpdesk.md) add-on. It is offered on the client a module obtains for itself at registration (`ICrm.ForModule(moduleName)`), and the pool is stored as `<moduleName>:<name>`, so two modules cannot share a pool by choosing the same name; the module name `crm` is reserved for the CRM's own rules. Modules of one application are trusted code of that application ([ADR 0009](../adr/0009-cross-module-references.md)): the prefix keeps them from colliding by mistake and is not a defence against a hostile module. The caller gives the active candidates; the CRM answers the one assigned longest ago (a candidate never assigned first) and records the turn in the same unit of work, so one round-robin engine serves every module. It writes no `RuleFiring` row: the caller decides when to assign, and assigns once per record in its own unit of work;
  - `RenderTemplate(templateId, recipient, fields)`: a template prepared for one recipient with the caller's own fields (E2).
- **K2.** The extension points are `ILeadScorer` and `IAssignmentRule` (RL3, RL4), the events of section 7 and the read model of leads, profiles, opportunities and stage changes. They are open and documented, so a commercial add-on or anyone else can build on them.
- **K3.** The dependency is optional (ADR 0023): a module that offers a timeline or a signal works without the add-on installed.
- **K4.** The module reads parties only through the Contracts of [Parties](parties.md) (K1, K4 there) and never their tables. Conversion (L5) also has to **create** a person, a company and a membership, through `IPartyWriter` of the Parties Contracts (Parties K5 and K6: the HTTP rules, idempotent by the id the caller chooses).

## 5. Lifecycles

| Entity | States | Transitions |
|---|---|---|
| Lead | `new`, `working`, `nurture`, `qualified`, `disqualified`; final: `converted`, `merged` | the first four move freely; → `disqualified` with a reason, back only to `working`; → `converted` by conversion; → `merged` by merge. A final state never changes |
| Lifecycle stage of a profile | the tenant's list | any move, each kept; a stage rule moves forward only unless it says otherwise |
| Opportunity | open (in an `open` stage), won, lost | open → won or lost by a stage change; won or lost → open only with `Crm.Opportunities.Reopen` |
| Task | open, done | open ⇄ done |
| Mailbox | active, failing, removed | active → failing after repeated errors; back to active when a poll succeeds |

## 6. Permissions

All permissions follow the [permission contract](../../spec/permissions.md).

| Permission | Allows |
|---|---|
| `Crm.Leads.Read` / `Create` / `Update` | lead operations |
| `Crm.Leads.Convert` / `Merge` / `Import` | the three operations of L5, I2, I1 |
| `Crm.Leads.Capture` | capture through the signed endpoint (given to a service principal, L3) |
| `Crm.Profiles.Read` / `Update` | profiles, owners, stages and tags |
| `Crm.Activities.Read` / `Create` / `Update` / `Delete` | activities and the timeline; `Delete` removes any activity (an owner may delete their own task or note without it, A6) |
| `Crm.Opportunities.Read` / `Create` / `Update` / `Reopen` | opportunity operations |
| `Crm.Pipelines.Manage` | pipelines and stages |
| `Crm.Options.Manage` | the five option lists |
| `Crm.Email.Send` / `Read` | sending a message; reading logged messages (subject and body) |
| `Crm.Email.Templates.Manage`, `Crm.Mailboxes.Manage` | templates; mailboxes and the logging address |
| `Crm.Signals.Record` / `Read` | recording signals; reading their `data` |
| `Crm.Rules.Manage` | rules |
| `Crm.Consent.Read` / `Manage` | consent records and the suppression list |
| `Crm.Reports.Read` | reports |
| `Crm.Erase` | erasure (separate on purpose) |

There is no row-level restriction in v1: a user who may read leads reads all leads of the tenant. Territories (record visibility by team) are part of the commercial add-on and use the kernel's own-records rule when it exists.

## 7. Events

All are published in the same transaction as the change (outbox), tenant-scoped, with the record id as `subject`. An event carries ids and what changed, **never an e-mail address, a subject, a body, a phone number or a name** ([ADR 0027](../adr/0027-outgoing-email.md), R2).

| Event | When |
|---|---|
| `crm.lead.created`, `.status-changed`, `.assigned`, `.converted`, `.merged`, `.erased` | the lead changes; `converted` carries the ids of the person, company and opportunity |
| `crm.profile.owner-changed`, `.stage-changed` | a party's owner or lifecycle stage changes; `stage-changed` names the rule and signal that caused it |
| `crm.activity.created`, `.completed` | an activity is logged or a task is done |
| `crm.opportunity.created`, `.stage-changed`, `.won`, `.lost`, `.reopened` | the opportunity changes |
| `crm.email.logged`, `.sent` | a message is logged or queued (ids and counts only) |
| `crm.signal.recorded` | a signal arrived (its kind and the record it belongs to, not its data) |
| `crm.score.changed` | a score entry was added or expired |
| `crm.consent.changed`, `crm.suppression.added` | a consent record or a suppression changed |
| `crm.mailbox.failing` | a mailbox started to fail (its id, no credentials) |

Every event is available to outgoing webhooks ([ADR 0021](../adr/0021-webhooks-in-and-out.md)) without code of this module.

## 8. Screens (the React kit, `@eolent/crm`)

Lists with filters for **leads**, **opportunities** and **activities**; the **pipeline board**; the **record page** of a lead, person, company or opportunity with the **timeline**; a **timeline panel** that another module can put on its own record pages; the **e-mail composer** and the **activity dialog**; **My tasks**; the **unassigned** and **review-list** views; settings pages for **pipelines and options**, **rules**, **templates**, **mailboxes** and **consent**; and the **report** pages.

## 9. Out of scope for v1

- Sequences, forecasting with quotas, predictive scoring, territories, and open and click tracking: the commercial `crm-pro` ([ADR 0031](../adr/0031-crm-add-on-free-and-commercial-parts.md)).
- Mailbox and calendar sync with Google Workspace and Microsoft 365: planned for this add-on after its first release (E8).
- Products, price lists, quotes and orders (they stay in [Invoicing](invoicing.md)), a dialer and call recording, AI notes, enrichment from outside data, mass marketing campaigns, a report builder.
- Merging two Parties records, matching mail by domain, storing attachments, a public sign-up form hosted by the module.
- Currency conversion in reports (O6).

## 10. Open questions

1. **Outgoing connections that are not HTTP.** ADR 0025 (private networks for outgoing calls) is written for the kernel's outgoing HTTP calls. Settled by the Helpdesk's mailbox step: the same address check applies to an IMAP connection, through the kernel's outgoing-address guard under the mailbox's own client name, with the same `AllowedNetworks` list and the same floor (see the Helpdesk PRD, section 10, question 1). A mailbox names a private address only when the operator lists its network for that client.
2. **Writing to Parties.** The shape is decided (2026-12-17): L5 uses `IPartyWriter` of the Parties Contracts (Parties K5, K6), idempotent by the id the caller chooses. Whether the Parties write joins the caller's unit of work is **to verify** against the Parties implementation; X3 is written so that the answer changes only the code, not the behaviour.
3. **The import component.** I1 says the kit's import comes later; if the user-benefits work has built it by step R3, this module uses it, otherwise the API form ships first.
4. **Language of a message.** E2 uses the recipient's preferred language where Parties has one, and the tenant's default otherwise. A lead has its own language field (L1).

## 11. Enforced by

Each requirement is tagged on at least one test in the module repository once the module exists (`scripts/requirements-check.mjs`, as for the other PRDs). Before that, this table says what is meant to hold each one.

| Requirement | Check |
|---|---|
| L4, X4 (one open lead per e-mail) | A unique index on the normalised e-mail and an open marker (see the [ERD](../erd/crm.md)) and a contract test on PostgreSQL and SQL Server where two creates race |
| L5, X3 (conversion safe to repeat) | A test that stops a conversion after the person is created and repeats it, and one where Parties refuses the company |
| L2, O3, P3 (every change kept) | Domain tests, and a test that no code path changes a status or stage without writing its history row |
| O1, O4 (pipelines and stages) | Constraints on stage kind and pipeline completeness (ERD) and domain tests |
| E1, E5 (nothing personal in logs, events, audit) | A test that sends, logs and fails a message and searches the log, trace, event and audit output for its address, subject and body |
| E3, E4 (log once) | A test that delivers the same message twice by forwarding and twice by polling and finds one activity |
| C3, C4 (consent and unsubscribe) | Domain tests, and a test that a nurture step to a suppressed address sends nothing and records why |
| RL2 (depth and once per event) | A test with two rules that trigger each other, which stops at depth three and audits it |
| RL3, P5 (the score has an explanation) | A test that the score equals the sum of live entries after decay |
| D1, D2 | Tests of erasure of a lead and of the reaction to `parties.person.erased`, including a message shared by two participants |
| Q2 to Q7 | Report tests on fixed histories, including a stage change that moves back |
| AU2 | The platform's tenant-isolation checks and a conformance test that tenant B sees none of tenant A's leads |
| X1, X2 | The black-box conformance suite for concurrency and idempotency |
| K1, K3 | Contracts tests, and a test that an application without the module starts |
| Permissions, events | The module manifest, validated by `npm run validate` and by the manifest checks |
