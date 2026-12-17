# ADR 0031: The CRM add-on: what is free and what is planned as commercial

- **Status:** Accepted
- **Date:** 2026-12-17
- **Amends:** [ADR 0028](0028-commercial-features-and-contributions.md) (the list of planned commercial add-ons, and decision 6, the Microsoft 365 integration) and, through it, [ADR 0003](0003-free-and-commercial-boundary.md). It uses the rules of ADR 0028 as they are: it adds a category and narrows another, and changes nothing else.

## Context

A CRM module is planned: leads, activities, e-mail integration and business opportunities, built on the Parties add-on. The Parties requirements already name "a later CRM module" as a user. Two questions have to be answered before anyone writes code, because ADR 0028 says that the list must be public before the work starts:

- Which parts of the CRM are commercial?
- Does the CRM touch the Microsoft 365 integration that ADR 0028 reserved? Mail and calendar sync with Microsoft 365 is standard in every CRM that was compared, and the open-source CRMs that were compared offer it in their free part.

The market comparison is in the strategy plan for the CRM. Of the CRMs compared, none charges for records or for the lead flow. They charge for automation and analytics, for commerce, and for enterprise governance.

## Decision

1. **A new commercial category: sales automation and forecasting.** An add-on, `crm-pro`, is planned as commercial. It covers:
   - **sequences**: multi-step follow-up with e-mail, task and call steps, delays and sending windows, stopping when the person replies or books a meeting;
   - **forecasting with quotas**: forecast categories, quotas per person and team, roll-ups and snapshots by period;
   - **predictive scoring**: a lead score learned from a tenant's own won and lost history;
   - **territories**: record visibility and assignment by team and region;
   - **open and click tracking** of e-mail.

   It is planned for after version `1.0.0`. Nothing in it is offered yet.
2. **The CRM add-on, `crm`, is open source and complete for a sales or account team.** It stays free, under the Apache License 2.0:
   - leads and their conversion into Parties records, and a lifecycle stage on a person or company;
   - activities, tasks with reminders, and the timeline on any record;
   - pipelines and opportunities, with every stage change kept;
   - e-mail sent from a record, templates, logging of mail by forwarding or by IMAP;
   - mailbox and calendar sync with Google Workspace and with Microsoft 365;
   - signals from a customer's own product (a sign-up, a first deployment, a plan change) recorded on a lead or a party;
   - rule-based scoring and assignment, with their extension points;
   - **one** template sent automatically after a signal or a status change, once per recipient and rule, subject to consent and unsubscribe. This is a single step; follow-up in several steps with delays and stopping on a reply is the commercial sequences of decision 1;
   - import, export, duplicate check and merge, and the standard reports.
3. **Mailbox and calendar sync with Microsoft 365 leaves the commercial Microsoft 365 integration.** Decision 6 of ADR 0028 reserved "other Microsoft 365 data through Microsoft Graph". Mailbox and calendar sync for the CRM add-on is now free. SharePoint lists and documents, the upload of attached files to SharePoint, and the rest of the Microsoft 365 integration stay commercial as decided there. This moves the boundary toward open source.
4. **Consent and unsubscribe are always free.** A message that is not one-to-one, such as a step of a nurture sequence, checks a list of consent and of suppressed addresses and carries an unsubscribe link. This is a decision of this ADR about the product, not a statement of what the law requires; that is checked with an attorney and is not claimed here. A paid add-on never needs to remove it.
5. **Extension points stay open.** The points where the commercial add-on plugs in (a lead scorer, an assignment rule, events, signals) are public and documented, whatever uses them first. Our own hosting service will use them in private code for its own funnel; third-party add-ons use the same ones (decision 3 of ADR 0028).
6. **The list and the clock.** The five items of decision 1 are added to the [public list](../free-and-commercial.md#planned-commercial-add-ons) with this ADR, **one row each**, marked as planned, so that each has its own clock. Their 24 months run as decision 4 of ADR 0028 says: from the day version `1.0.0` of an Eolent kernel is published, or from the date of this ADR if that is later. An item leaves the list if it has not been offered by then, unless a public ADR renews it.

## Consequences

- **The commercial list grows by a new category.** This goes against the sentence of ADR 0003 that ADR 0028 replaced, as the Microsoft 365 integration did, and it is said here openly. It concerns features that were never released: a search of every branch and tag in the full history of every public repository of the `eolent` organization, archived ones included, on 2026-12-17, excluding Markdown files, found no code for a CRM, sequences, forecasting, lead scoring, territories or e-mail tracking. The command is below. Nothing released moves to a commercial offering.
- **The Microsoft 365 integration is smaller than ADR 0028 left it.** People who planned around mailbox and calendar sync being commercial get more, not less.
- An outside developer can publish a free add-on with these five features, and someone can build Google or Microsoft mailbox sync outside the project; both are accepted.
- No commercial offering exists yet, and none is planned before the first release. This does not change.

## How the claim was checked

In a full clone of each repository (`git clone --bare`), the command is:

```bash
git log --branches --remotes --tags -m -i --extended-regexp --name-only --format='%h %cs' \
  -G'\bcrm\b|lead[ -]?scor|sales[ -]?sequence|email[ -]?sequence|cadence|forecast|territor|open[ -]tracking|click[ -]tracking|tracking[ -]pixel|opportunit' \
  -- ':(exclude,icase)*.md' ':(exclude,icase)*.lock' ':(exclude,icase)*package-lock.json'
```

It was run on 2026-12-17 on all 29 public repositories of the `eolent` organization, the archived one included, and printed nothing. The organization's four private repositories are not covered, as the check of ADR 0028 was not: anyone can repeat this one. Markdown files are left out because plans and requirements name a CRM without containing code for it.

## Alternatives considered

- **Everything free.** Rejected for the sequences and forecasting: they carry real upkeep, and every CRM compared that offers them charges for them. It remains open to a later ADR that moves an item to the free side.
- **Reserve mailbox sync with Microsoft 365, as ADR 0028 did.** Rejected: the CRMs compared offer it free, the open-source ones included, and a CRM without it would lack a standard feature for the people Eolent is for. Reserving it would only push an outsider to build it.
- **Keep open and click tracking free.** Rejected: it needs consent handling to be correct, which is upkeep, and replies and signals, which stay free, are the better measures. The CRMs compared differ here: some charge for it, others include it.
- **Name the add-on after the feature (`sequences`).** Rejected: one add-on for all the planned items is simpler to describe and to keep apart from the free one.
