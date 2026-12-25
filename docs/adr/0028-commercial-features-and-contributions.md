# ADR 0028: Commercial features and outside contributions

- **Status:** Accepted
- **Date:** 2026-12-15
- **Amended:** 2026-12-17 by [ADR 0031](0031-crm-add-on-free-and-commercial-parts.md): one new commercial category (sales automation and forecasting), and mailbox and calendar sync with Microsoft 365 for the CRM add-on leaves the Microsoft 365 integration.
- **Amended again:** 2026-12-17 by [ADR 0033](0033-own-records-and-group-mapped-departments.md): one new commercial item, sign-in groups mapped to departments for the own-records rule; mapping groups to roles stays free.
- **Amended again:** 2026-12-18 by [ADR 0036](0036-helpdesk-add-on-free-and-commercial-parts.md): three new commercial categories for the Helpdesk add-on (service contracts, service-level management of tickets, an AI support responder).
- **Amends:** [ADR 0003](0003-free-and-commercial-boundary.md), and **supersedes** its sentence that the boundary "can only move toward more open-source, not less" (decision 8). The rest of ADR 0003 stays in force.

## Context

[ADR 0003](0003-free-and-commercial-boundary.md) says which parts of Eolent stay free and which kinds of features Eolentis Labs may offer commercially. It does not say what happens when somebody contributes a feature of the second kind to an open-source repository. Three things follow from that:

- A contributor can spend days on a feature before learning that it will not be merged.
- ADR 0003 says "A feature that is wanted in the core is added to the core". This was written to keep commercial code from reaching into the core, but it can be read as a promise to merge any useful feature.
- The public page names kinds of features ("compliance tooling"), which is too vague for a contributor to check an idea against. "Single sign-on federation" can even be read as including sign-in with OpenID Connect, which is free.

The Apache License 2.0 lets anyone build any of these features and publish it. This decision is only about what is merged into the project's own repositories.

## Decision

1. **A public list.** [What is free and what is commercial](../free-and-commercial.md) lists each feature that Eolentis Labs plans to offer commercially, and what stays free next to it. A product built on Eolent with its own repositories keeps its own list in its README.
2. **Features on the list are not merged** into the open-source repositories. Anyone may publish such a feature as their own add-on, under any licence.
3. **Limits on that rule.**
   - A contribution is refused for this reason only when the feature was on the public list at the time its issue or pull request was opened. An item is never added in answer to a contribution.
   - A refusal gives this reason openly and links to the list.
   - A fix that concerns security, correctness, or something an application needs to run safely is never refused because of a commercial offering.
   - Extension points stay open and documented, also when their first user is a commercial add-on. Third-party add-ons use the same ones, and an extension point is not changed to put one at a disadvantage.
4. **Changing the list takes an ADR.** Nothing that was released as open source can be added. An item that has not been offered leaves the list after 24 months, unless an ADR renews it. The 24 months start on the day version `1.0.0` of an Eolent kernel is published (the date of the GitHub release in `eolent-dotnet` or `eolent-kotlin`, whichever is first), or on the date of the ADR that adds the item, if that is later. Until `1.0.0` is published the time does not run, and the item stays on the list. A feature that has left the list is treated like any other: it can be contributed and merged.
5. **Sign-in stays free.** Sign-in with OpenID Connect, mapping company groups to roles, and taking permissions from a company's own service ([ADR 0016](0016-company-sign-in-and-permission-services.md)) are always free. The commercial item is narrowed to SAML federation and SCIM provisioning.
6. **A new commercial category: Microsoft 365 integration.** A ready-made add-on that connects an application to SharePoint lists and documents and other Microsoft 365 data through Microsoft Graph is planned as a commercial add-on. It includes the upload of files attached to a record to a SharePoint document library; attaching files itself, and keeping them in a folder or an S3-compatible store, is file storage and stays free ([ADR 0003](0003-free-and-commercial-boundary.md)). Three more things stay free even where they use Microsoft Graph: sign-in with Entra ID, outgoing e-mail, and Teams messages that the Approvals add-on sends about its own requests. Any other Teams feature belongs to the commercial add-on. *Amended by [ADR 0031](0031-crm-add-on-free-and-commercial-parts.md): mailbox and calendar sync with Microsoft 365 for the CRM add-on is free and is not part of this category.*
7. **What "wanted in the core" means.** The sentence in ADR 0003 means that commercial code does not reach into the core: what the core needs is built in the core, in the open. It is not a promise to merge every feature that someone wants.
8. **The one-way rule is replaced.** ADR 0003 says that the boundary "can only move toward more open-source, not less". Decision 6 does not fit that sentence, so this ADR supersedes it with two rules: nothing released as open source ever becomes commercial, and a feature that was never released can be added to the commercial list only by a public ADR (decision 4). ADR 0003 also says that a change to the boundary needs an ADR "that supersedes this one". That is met by an ADR that names the sentences it supersedes; it does not have to replace the whole of ADR 0003. The next change to the boundary follows the same procedure.

## Consequences

- A contributor can check an idea against the list before writing code, and knows the answer in advance.
- **The Microsoft 365 integration adds to what may be commercial.** This goes against the one-way rule of ADR 0003, which decision 8 replaces. People who relied on that sentence get a weaker promise than before. The item concerns a feature that was never released: no repository of the project contained code for it on the date of this decision. How this was checked is described [below](#how-the-microsoft-365-claim-was-checked). Everything ADR 0003 lists as free stays free. The rule that nothing released moves to a commercial offering holds without exception.
- The boundary also moves toward open source in two places: Teams messages and deadline dashboards for approvals will be open source when they are built. The approvals requirements had placed only the Teams messages in a commercial add-on; they listed deadline dashboards as out of scope for the first version, without naming an add-on.
- Somebody may publish a free add-on that competes with a commercial one. That is accepted.
- No commercial offering exists yet, and none is planned before the first release. This does not change.

## Alternatives considered

- **Decide case by case.** Rejected: a contributor could not know the answer in advance, and every refusal would be a negotiation.
- **Name only the kinds of features, as before.** Rejected: the refusal would come after the work was done.
- **A licence that restricts use, or a contributor licence agreement.** Rejected: neither stops anyone from rebuilding a feature, and both work against the promises of ADR 0002 and ADR 0003.

## How the Microsoft 365 claim was checked

The check was run on 2026-12-16, the day after this decision. It searches the whole history and not only the current files, so it also shows what existed on 2026-12-15. It covered every branch and tag of every repository of the `eolent` organization on GitHub. In a full clone of a repository, the command is:

```bash
git log --branches --remotes --tags -m -i --extended-regexp --name-only --format='%h %cs' \
  -G'sharepoint|microsoft[ .-]?graph|graph\.microsoft|msgraph|microsoft 365|office ?365|m365|onedrive|adaptive ?card|webhook\.office' \
  -- ':(exclude,icase)*.md'
```

A second search, for the word "Teams" with a capital letter, covered the same history. Markdown files are left out because plans and requirements name the integration without containing code for it.

The only match is in `agent/runs/rw9-20261128T211924Z/transcript.jsonl` in `eolent-realworld` (commits `870eee7` and `54e230a`) and in the archived copy of that repository. It is the letters "m365" inside a block of encoded data, not code. Anyone can repeat the check on the public repositories.
