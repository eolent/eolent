# ADR 0036: The Helpdesk add-on: what is free and what is planned as commercial

- **Status:** Accepted
- **Date:** 2026-12-18
- **Amends:** [ADR 0028](0028-commercial-features-and-contributions.md) (the list of planned commercial add-ons) and, through it, [ADR 0003](0003-free-and-commercial-boundary.md). It uses the rules of ADR 0028 as they are: it adds three categories, and changes nothing else.
- **Builds on:** [ADR 0031](0031-crm-add-on-free-and-commercial-parts.md) (the CRM add-on, which this add-on requires).

## Context

A helpdesk module is planned: tickets with a shared inbox, e-mail in and out, a web form, a portal for requesters, a knowledge base and satisfaction ratings, built on top of the CRM add-on. It serves an internal service desk (IT or HR for a department), support for a product, and later support that a service company bills by contract. ADR 0028 says that the list of commercial items must be public before anyone writes code for them, so two questions are answered first:

- Which parts of the helpdesk are commercial?
- What stays free so that a team can run its support on the free add-on alone, safely and completely?

The market comparison is in the strategy plan for the helpdesk (`HELPDESK-PLAN.md` in the strategy repository, section 2, with its decisions HDQ1 to HDQ8 of 2026-12-18). In the open-core helpdesks that were compared, nobody charges for the ticket records themselves. The paid side is automation and AI, contracts and billing, service-level management, analytics, or extra channels.

## Decision

1. **Three new commercial categories.** An add-on, `helpdesk-pro`, is planned as commercial. It covers:
   - **service contracts and entitlements**: contracts with prepaid hours or tickets, balances, renewal, overage, approval of work beyond a balance, and invoicing of used time and overage through the [Invoicing](../prd/invoicing.md) add-on;
   - **service-level management for tickets**: service-level policies with response and resolution targets per priority, chosen by a rule or by contract; a clock that pauses by ticket status; warnings, breaches and escalation steps when a ticket's target is at risk or missed; compliance reports per policy, team and contract; breach forecasting;
   - **an AI support responder**: answers grounded in the knowledge base and the records linked to a ticket, an allow-list of actions per tenant, a budget per ticket and per day, kept transcripts, and handover to a person with a summary.

   It is planned for after version `1.0.0`. Nothing in it is offered yet.
2. **The Helpdesk add-on, `helpdesk`, is open source and complete for a support or service-desk team.** It requires the CRM add-on and stays free, under the Apache License 2.0:
   - tickets, public messages and internal notes, merge and links to records of any module ([ADR 0009](0009-cross-module-references.md));
   - e-mail in and out, a web form, and API and MCP tools to open, read and answer tickets;
   - the shared inbox with views, rule-based assignment (the trigger action `assignNext` over the CRM's round-robin), saved replies and teams;
   - a portal for employees, for customers with an account, and for outside requesters through a signed, expiring link to one ticket;
   - a knowledge base with public, signed-in and internal articles, and suggestions of articles by text match, for a requester and for an agent;
   - triggers and time-based rules;
   - **priorities, business hours per team, a first-response and a resolution due time on each ticket, set by hand, by a trigger or by a provider behind `IServiceLevel` (decision 3), with reminders before them, and the measured first-response and resolution times**. This is the free side of service levels; policies, the clock, breaches and escalations are the commercial item of decision 1;
   - time entries and satisfaction ratings;
   - the tickets on the CRM timeline, and the standard reports: volume, backlog, overdue tickets, first-response and resolution times, satisfaction.
3. **Extension points stay open.** The points where the commercial add-on plugs in are public and documented: `ITicketResponder` (propose or send an answer, run allowed actions, hand over), `IServiceLevel` (told about every create, priority change and status change; answers with due times and may record its own clock and breaches), `ITicketEntitlement` (is this requester entitled to support, on which service level and against which balance), the ticket events and the API, with which a module takes over assignment (the trigger action `assignNext` is the tenant's own rule; the CRM's `IAssignmentRule` serves the CRM's own records and is never given a ticket; decided 2026-12-28, helpdesk PRD AS4), the events, and incoming and outgoing webhooks. Our own hosting service uses them in private code: its support agent sits behind `ITicketResponder` and a small clock for its own targets per hosting tier sits behind `IServiceLevel`. That private code is never sold, and it is not `helpdesk-pro`. Third-party add-ons use the same points (decision 3 of ADR 0028). The Helpdesk add-on itself ships no provider behind `IServiceLevel`; a clock that someone else builds behind it is their own add-on or code and does not change what decision 1 reserves for `helpdesk-pro`.
4. **Where the commercial item stops.** The warnings, breaches and escalations of decision 1 are those that a service-level policy computes: from a target of a policy, a clock that pauses by status, or a forecast. A reminder or a notice tied to a plain due time, set by hand, by a trigger or by a provider, and the overdue mark when that due time passes, stay free, whoever sends them. Escalation of an approval step to a fallback role or user is part of the [Approvals](../prd/approvals.md) add-on, which is released, and stays free.
5. **Two candidates are not reserved.** Skills-based routing with workload balancing, and service analytics (compliance per contract and customer, agent productivity, backlog forecasting, gaps in the knowledge base), are common paid levers but pass the rules of ADR 0028 only partly. They are **not** on the list. They are tested before the plan for `helpdesk-pro` is written: an item that no ADR reserves by a decision of its own becomes commercial only if a working version needs more than one day of agent work, or needs upkeep across Eolent versions. An item that passes is added by a later ADR, before any code for it is written. An item that does not pass is free, and the free add-on may grow it.
6. **The list and the clock.** The three items of decision 1 are added to the [public list](../free-and-commercial.md#planned-commercial-add-ons) with this ADR, **one row each**, marked as planned, so that each has its own clock. Their 24 months run as decision 4 of ADR 0028 says: from the day version `1.0.0` of an Eolent kernel is published, or from the date of this ADR if that is later. An item leaves the list if it has not been offered by then, unless a public ADR renews it.

## Consequences

- **The commercial list grows by three new categories.** This is said here openly, as ADR 0028 and ADR 0031 did for theirs. It concerns features that were never released: a search of every branch and tag in the full history of every public repository of the `eolent` organization, archived ones included, on 2026-12-18, excluding Markdown files, found no code for service contracts, entitlements, service-level policies, a service-level clock, breaches or escalations of tickets, or a support responder. It did find a `Ticket` entity used as the example of a generated application, which is free anyway (decision 2). The command and a summary of what it printed are below. Nothing released moves to a commercial offering.
- **Service-level management is reserved by the owner's decision, not by the test of decision 5.** A simple clock is a short piece of work, and it would not clearly pass that test. It is reserved because it is the usual paid lever of the helpdesks compared, as open and click tracking was in ADR 0031: market position is the reason, and it is said here openly. The test of decision 5 is the rule for items that no ADR has reserved by such a decision, so skills-based routing and service analytics are reserved only if they pass it, or if a later ADR reserves them by a decision of its own and says so in the same way. What keeps the free add-on complete is decision 2: due times, reminders, business hours and the measured times are free, and `IServiceLevel` is public, so anyone may build a clock behind it.
- An outside developer can publish a free add-on with any of these three features, and an AI responder of their own behind `ITicketResponder`; both are accepted.
- No commercial offering exists yet, and none is planned before the first release. This does not change.

## How the claim was checked

In a full clone of each repository (`git clone --bare`), the command is:

```bash
git log --branches --remotes --tags -m -i --extended-regexp --name-only --format='%h %cs' \
  -G'help[ -]?desk|service[ -]?desk|service[ -]?level|\bsla\b|entitlement|prepaid|service[ -]?contract|ticket|support[ -]?(agent|responder)' \
  -- ':(exclude,icase)*.md' ':(exclude,icase)*.lock' ':(exclude,icase)*package-lock.json'
```

It was run on 2026-12-18 on all 30 public repositories of the `eolent` organization, the archived one included. The organization's private repositories are not covered, as the checks of ADR 0028 and ADR 0031 were not: anyone can repeat this one. Markdown files are left out because plans and requirements name a helpdesk without containing code for it. The search is wide on purpose. It printed matching commits in seven repositories; in summary, they are:

- **A ticket tracker as the example application.** `eolent-dotnet`, `eolent-kotlin`, `eolent-react` and this repository use a `Ticket` entity as the example of a generated application: the ticket tracker tutorial, its browser tests and CI checks, golden files of the frontend kit, examples in the tool descriptions and the conformance fixtures. `helpdesk` is the name of a database container in a test script of `eolent-dotnet`, and "Tickets of the help desk." is a module description in a test of the Kotlin command-line tool. These are records with a status and comments, which are free anyway (decision 2); none has due times, service levels, contracts or a responder.
- **Tickets of another kind.** The OCTO client repositories use "ticket" for the tickets of a booking, and two evaluation cases of `eolent-branchyard-reviews` quote the ticket tracker above.
- **Text, not code.** "service-level" appears only inside agent transcripts in `eolent-octo-client-harness`, as text that a search of the documentation returned.

No match is code for service contracts, entitlements, service-level policies, a service-level clock, breaches or escalations of tickets, or a support responder. `sla`, `entitlement`, `prepaid` and `service contract` matched nothing.

## Alternatives considered

- **Keep a simple service-level clock free, and reserve only escalations and forecasting.** This was the recommendation of the plan. Rejected by the owner of the product: service-level management is the paid lever in the helpdesks compared, and a free clock would leave little of the item to offer. The free side keeps everything that a team needs to see and meet a due time.
- **Everything free.** Rejected for contracts and the AI responder: both carry real upkeep (renewals, corrections of invoiced time; grounding, action limits, budgets and quality across models), and the helpdesks compared charge for them.
- **Reserve the portal and the knowledge base**, as some open-core helpdesks sell them as modules. Rejected: a portal is where every kind of requester follows a ticket, and a helpdesk without one would be rebuilt by the first outsider.
- **Put the helpdesk into `crm-pro`.** Rejected: the helpdesk is a free add-on with its own users, and its commercial items have nothing to do with sales automation.
