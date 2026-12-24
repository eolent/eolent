# ADR 0038: A built-in Everyone role

- **Status:** Accepted
- **Date:** 2026-12-24
- **Builds on:** [ADR 0011](0011-grants-within-the-callers-permissions.md) (a grantor gives only what they hold), [ADR 0017](0017-single-and-multi-tenant-deployments.md) (`boundTenant`).
- **Plan:** [everyone-role](../plans/everyone-role.md), which holds the full design and the conformance cases.

## Context

A permission reaches a user only through a role that an administrator assigned. That is right for anything that changes or exports data. It is wrong for the few read operations every member of a tenant is expected to have, first of all picking a colleague by name ([people-picker](../plans/people-picker.md)). Handing each of them out role by role leaves every new tenant unusable until an administrator grants it, and every new module repeats the instruction.

## Decision

1. **A built-in role, evaluated and not stored.** Every tenant has the system role Everyone, held by every active user and by nobody else. It has no assignments and no stored grants, so a new user and a permission added by an upgrade are covered without a write.
2. **It holds what declarations say and the spec lists.** A tenant permission sets `heldByEveryone: true`, and the permission is on the list in `spec/permissions.md`. Adding to that list is a change to the contract and needs a hub pull request. A host permission cannot set it, and neither can the permission of an operation that changes a `boundTenant` entity (any method but GET).
3. **Only harmless reads may carry it:** what the members of one tenant already see of each other, never a change, an export, an e-mail address or other contact data, or another tenant.
4. **A tenant cannot switch a default off, and an administrator cannot add to the role.** Both would be a second mechanism to specify, store and test. Revisit when a tenant asks.
5. **Agents and external sources.** An agent still needs an explicit grant (the intersection rule is unchanged). A deployment with an external grant source answers Everyone permissions locally, so an outage of the source does not block them.

## Consequences

- A second evaluation path exists next to role grants; the conformance suite covers it.
- ADR 0011 is unchanged: every active caller already holds these permissions, so granting one changes nothing.
- The statement that the administrator role is the only exception to "nothing changes until it is granted" now names two exceptions.
