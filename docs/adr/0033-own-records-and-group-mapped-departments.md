# ADR 0033: Own records: what is free, and sign-in groups mapped to departments as a planned commercial add-on

- **Status:** Accepted
- **Date:** 2026-12-17
- **Amends:** [ADR 0028](0028-commercial-features-and-contributions.md) (the list of planned commercial add-ons) and, through it, [ADR 0003](0003-free-and-commercial-boundary.md). It uses the rules of ADR 0028 as they are: it adds one item and changes nothing else.

## Context

Eolent is planned to let a person see only the records that are theirs: an entity declares that its records belong to a person or to a department, and the data layer shows each caller only their own, unless the caller holds a second permission that lifts the rule. A person's department has to come from somewhere. Two sources were considered:

- data that the application keeps: departments and who belongs to them, edited in the users screens or through the API;
- the groups of the sign-in token, mapped to departments the way [ADR 0016](0016-company-sign-in-and-permission-services.md) lets a deployment map groups to roles.

[ADR 0028](0028-commercial-features-and-contributions.md) decision 5 says that sign-in with OpenID Connect, **mapping company groups to roles** and taking permissions from a company's own service are always free. It says nothing about departments, because departments do not exist yet. The token contract ([`spec/tokens.md`](../../spec/tokens.md), section 4) allows groups "to be an input to role assignments only", so using them for anything else is a change of the specification too.

The decision was made by the project's owner on 2026-12-17 while planning the feature: the application keeps departments in the open-source version, and mapping sign-in groups to departments is planned as a commercial add-on.

## Decision

1. **The own-records rule is free, in full.** An entity owned by a person or by a department; the permissions that lift the rule for reading and for writing; the `404` for a record the caller may not see; the filtering of the audit log of an owned entity; departments and their members **kept in the application**, edited in the users screens and through the API. All of it is open source under the Apache License 2.0.
2. **One item is added to the list of planned commercial add-ons:** *sign-in groups mapped to departments*. An add-on that fills a person's departments from the groups of the sign-in token, so that membership follows a company directory without anyone keeping it in Eolent. It is offered no earlier than the first release, the same limit as the auth gateway and the other planned items, and no date is given; nothing in it is offered yet. What stays free next to it is written in the list.
3. **Mapping groups to roles stays free**, as ADR 0028 decision 5 says. This ADR does not touch it.
4. **The extension point is open.** The kernel resolves "which departments does this caller belong to" through an interface, and the free implementation reads the application's own membership. The commercial add-on supplies another implementation of that interface, and a third party can write one, as ADR 0028 decision 3 requires: the interface is documented and is not changed to put anyone at a disadvantage.
5. **The specification stays open.** When the own-records specification is written, the token contract gains an optional sentence (this ADR does not change `spec/tokens.md` itself): an implementation MAY use the groups claim to resolve departments, under the same rules as for roles (the claim's absence changes nothing, the lifetime rule of section 4 applies). Only the implementation is planned as commercial, not the contract (the rule "open standards" of the list's principles).
6. **The rules of ADR 0028 decision 4 apply** to this item: nothing already released can be added (checked below), and the item leaves the list after 24 months unless an ADR renews it, counted as that decision says.

## Consequences

- **The commercial list grows by one item.** This goes against the sentence of ADR 0003 that ADR 0028 replaced, and it is said here openly. It concerns a feature that was never released: no public repository of the project contains code or configuration for it (the check covers those files, not documents or plans), and the own-records feature itself is not built yet (see the check below).
- **A company that already maps groups to roles will expect departments to follow.** They get a free path: membership is kept in the application and can be set through the API, so a script of their own can copy it from their directory. What they pay for is not having to write and run that script. This is the cost of the line drawn here and it is accepted.
- The free version is complete for a department that keeps its own membership. Nothing in the own-records rule needs the paid add-on.
- Somebody may publish a free add-on that maps groups to departments; that is accepted.
- No commercial offering exists yet, and none is planned before the first release. This does not change.

## Alternatives considered

- **Everything free, including the mapping.** Rejected: the mapping is the part that carries ongoing work (a company's group names change, and memberships have to be reconciled whenever a token's groups differ from what was stored), which the free path does not need. No comparison with other products was made for this decision. It remains open to a later ADR that moves the item to the free side.
- **Departments only from sign-in groups, nothing kept in the application.** Rejected: an application without a company sign-in, or with groups it cannot read, would have no departments, and "my own requests" would be the only rule available.
- **Leave the mapping out of the list and decide when it is built.** Rejected: ADR 0028 says the list is public before the work starts, so that a contributor does not spend days on a feature that will not be merged.

## How the claim was checked

In a full clone of each repository (`git clone --bare`), the command is:

```bash
git log --branches --remotes --tags -m -i --extended-regexp --name-only --format='%h %cs' \
  -G'(groups?|group[ _-]?claim)[a-z_ .-]{0,30}(department|dept([^a-z]|$)|division|cost[ _-]?cent(re|er)|org(ani[sz]ation)?[ _-]?unit)|(department|dept([^a-z]|$)|division|cost[ _-]?cent(re|er)|org(ani[sz]ation)?[ _-]?unit)[a-z_ .-]{0,30}groups?|group[ _-]?to[ _-]?(department|dept([^a-z]|$)|division|team)|groups?[ _-]?(to|->|→)[ _-]?team' \
  -- ':(exclude,icase)*.md' ':(exclude,icase)*.lock' ':(exclude,icase)*package-lock.json'
```

The pattern looks for a sign-in group next to a department or one of its other names (division, cost centre, organisation unit, `dept`), in either order, and for "group to department" or "group to team". Two things were checked so that an empty output means something. A scratch repository holding the lines `func mapGroupsToDepartment(groups []string) {}` and `groups_to_dept = {}` printed both of its files; a file holding "permissions below a group at any depth" printed nothing. (A first version of the pattern used `\b`, which this regular-expression dialect does not understand, and it matched "depth" as `dept` in two places of the history of `eolent-dotnet` and `eolent-realworld`: both are the phrase "a group at any depth" in a comment of the permission catalogue. The final pattern ends `dept` with `([^a-z]|$)` instead.)

It was run on 2026-12-17 on all 30 public repositories of the `eolent` organization, the archived ones included, and the final pattern printed nothing. The organization's private repositories are not covered, as the checks of ADR 0028 and ADR 0031 did not cover them: anyone can repeat this one. Markdown files are left out because plans and requirements name the idea without containing code for it, and the own-records feature itself is not built. The check cannot prove that no released code does this under a name it does not look for; it shows that none uses these names.
