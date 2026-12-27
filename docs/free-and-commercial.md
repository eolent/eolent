# What is free and what is commercial

Eolent is open source. This page states where the line is between what the project provides for free and what Eolentis Labs may offer commercially, so that anyone can build on Eolent knowing what to expect. The reasoning is recorded in [ADR 0003](adr/0003-free-and-commercial-boundary.md), [ADR 0028](adr/0028-commercial-features-and-contributions.md), [ADR 0031](adr/0031-crm-add-on-free-and-commercial-parts.md), [ADR 0033](adr/0033-own-records-and-group-mapped-departments.md), [ADR 0036](adr/0036-helpdesk-add-on-free-and-commercial-parts.md) and [ADR 0040](adr/0040-professional-services-before-the-first-release.md).

## Always free (Apache License 2.0)

Everything needed to build, run and secure a multi-tenant application stays open source and free to use, including in commercial products:

- the specification and the conformance suite
- the kernel and every platform module: identity and access, tenants, permissions, features, settings, audit, localization, background jobs, file storage
- the own-records rule (a record owned by a person or by a department, so that people see only what is theirs), with departments and their members kept in the application
- the React frontend kit, the admin UI and the default theme
- the command-line tool, code generators and project templates
- the development-time MCP server and the `AGENTS.md` / `llms.txt` context files
- the basic agent runtime: agent identities with scoped tokens, audit entries for agent actions and the approval hook for destructive actions

This includes the ways a company usually connects its own accounts: **sign-in with OpenID Connect** (Keycloak, Microsoft Entra ID, ZITADEL and any other provider whose tokens follow the [token contract](../spec/tokens.md)), mapping company groups to roles, and taking permissions from a company's own service. See [company sign-in and permission services](company-sign-in-and-permission-services.md).

## Commercial offerings

Eolentis Labs offers one thing today:

- **Professional services:** workshops and training, studies, migration help, and building or setting up an application on Eolent, agreed with one customer and made for that customer.

It may offer the following separately, no earlier than the first release:

- **Hosting:** a managed service that runs Eolent applications for you.
- **Support:** support plans and service-level agreements.
- **Premium themes and starter applications:** ready-made themes and applications, offered to many customers.
- **Add-ons:** the optional modules in the list below.

### Planned commercial add-ons

All of these are planned; none is offered yet. This list is complete: a feature that is not on it is not reserved. The table is generated from [commercial-add-ons.json](commercial-add-ons.json), which sites that show the list read too.

<!-- commercial-add-ons:start (generated from commercial-add-ons.json; do not edit by hand) -->

| Planned add-on | What it covers | What stays free next to it |
|---|---|---|
| **SAML federation and SCIM provisioning** | Accepting SAML sign-in directly; creating and removing accounts from a company directory | OpenID Connect sign-in, group mapping, permissions from a company's own service. An identity provider that accepts SAML and issues OpenID Connect tokens works too |
| **Auth gateway** | Turning the opaque session of a company sign-in into the signed token that Eolent accepts. Offered no earlier than the first release | Your own proxy, or a sign-in that already gives out tokens ([guide](company-sign-in-and-permission-services.md)) |
| **Sign-in groups mapped to departments** | Filling a person's departments, for the rule that a person sees only the records of their own department, from the groups of the sign-in token, so that membership follows a company directory without anyone keeping it in Eolent. Offered no earlier than the first release | The own-records rule itself (a record owned by a person or a department, the permissions that lift it, the `404` for a record the caller may not see, the audit filter), departments and their members kept in the application, in the users screens and through the API, and mapping company groups to roles ([ADR 0033](adr/0033-own-records-and-group-mapped-departments.md)) |
| **Compliance for approvals** | Segregation of duties across steps and flows, sealed evidence and exports for auditors, retention and legal hold | The Approvals add-on: steps, deadlines, reminders, escalation, delegation, basic four-eyes, e-mail, audit, and Teams messages and deadline dashboards when they are built |
| **Microsoft 365 integration** | A ready-made connection to SharePoint lists and documents, upload of attached files to a SharePoint library included, and other Microsoft 365 data through Microsoft Graph | File storage, in a folder or an S3-compatible store; sign-in with Entra ID; outgoing e-mail; mailbox and calendar sync with Microsoft 365 in the CRM add-on; the Teams messages that the Approvals add-on sends about its own requests (no other Teams feature); and the kernel's [support for calling outside services](adr/0022-calls-to-outside-services.md), with which you can write your own Microsoft Graph client |
| **CRM sequences (`crm-pro`)** | Multi-step follow-up with e-mail, task and call steps, delays and sending windows, that stops when the person replies or books a meeting | The CRM add-on, including a single template sent after a signal or a status change, and everything else in it: leads, activities, pipelines, e-mail from a record, logging by forwarding or IMAP, mailbox and calendar sync with Google Workspace and Microsoft 365, signals, rule-based scoring and assignment, consent and unsubscribe, import and the standard reports ([ADR 0031](adr/0031-crm-add-on-free-and-commercial-parts.md)) |
| **CRM forecasting with quotas (`crm-pro`)** | Forecast categories, quotas per person and team, roll-ups and snapshots by period | The pipeline report, win rate, sales cycle and velocity, and weighted pipeline value in the CRM add-on |
| **CRM predictive lead scoring (`crm-pro`)** | A lead score learned from a tenant's own won and lost history | Rule-based scoring, with its explanation and its extension point `ILeadScorer` |
| **CRM territories (`crm-pro`)** | Record visibility and assignment by team and region | Assignment rules, and an owner on every record, in the CRM add-on |
| **CRM open and click tracking (`crm-pro`)** | Tracking pixels and link rewriting in e-mail, with reports of opens and clicks | Sending and logging mail, replies and signals as the measures of interest, and consent and unsubscribe |
| **Helpdesk service contracts (`helpdesk-pro`)** | Contracts with prepaid hours or tickets, balances, renewal, overage, approval of work beyond a balance, and invoicing of used time and overage through the Invoicing add-on | The Helpdesk add-on: tickets, messages and internal notes, e-mail in and out, the web form, API and MCP tools, the shared inbox, rule-based assignment, saved replies, teams, the portal, the knowledge base, triggers, time entries, satisfaction ratings, the standard reports, and the extension point `ITicketEntitlement` ([ADR 0036](adr/0036-helpdesk-add-on-free-and-commercial-parts.md)) |
| **Helpdesk service-level management (`helpdesk-pro`)** | Service-level policies with response and resolution targets per priority, a clock that pauses by ticket status, warnings, breaches and escalation steps of tickets, compliance reports, breach forecasting | Priorities, business hours per team, a first-response and a resolution due time on each ticket with reminders, the measured response and resolution times, the extension point `IServiceLevel`, and escalation of approval steps in the Approvals add-on |
| **Helpdesk AI support responder (`helpdesk-pro`)** | Answers grounded in the knowledge base and linked records, an allow-list of actions per tenant, budgets, kept transcripts, handover to a person with a summary | Article suggestions by text match, and the extension point `ITicketResponder`, behind which anyone may put their own responder |
| **Advanced agent governance and usage metering** | Governance and metering of agents beyond the basic agent runtime | The basic agent runtime listed above |
| **Oracle Database support** | Oracle as a database, planned for 2027 | The databases supported today: PostgreSQL, SQL Server and MySQL; which one on which backend is in [architecture](architecture.md) |

<!-- commercial-add-ons:end -->

## Contributing a feature on this list

We do not merge a feature on this list into the open-source repositories. You are free to build it and publish it as your own add-on, under any licence you choose, and contributions that improve the extension points it needs are welcome. We hold ourselves to these limits ([ADR 0028](adr/0028-commercial-features-and-contributions.md)):

- The list counts as it was when you opened your issue or pull request. We never add an item in answer to a contribution.
- A fix that concerns security, correctness, or something an application needs to run safely is never refused because of a commercial offering.
- Adding an item takes a public decision record, and nothing already released as open source can be added.
- An item that has not been offered 24 months after version `1.0.0` is published (or after it was added, if that is later) leaves the list, unless a public decision record renews it. Until `1.0.0` the time does not run. After that it can be contributed like any other feature.

## Principles

- **Nothing moves from free to commercial.** A feature released under the Apache License 2.0 stays under it.
- **The core is complete without the extras.** The commercial offerings add capabilities; they do not remove or limit anything in the open-source modules.
- **Separate code.** Commercial code lives in separate repositories and packages, never inside the open-source ones.
- **Contributions stay open.** Code contributed to the open-source repositories is not moved into a commercial product.
- **Open standards.** Commercial offerings use the same public specification as everyone else, so alternatives can be built.

## Status

Eolent is in alpha (versions `0.x.0-alpha.N`). Professional services are the only commercial offering, and they do not change the alpha status. Hosting, support plans and commercial add-ons do not exist yet. The one with a date is Oracle Database support, planned for 2027. The auth gateway has no date.
