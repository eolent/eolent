# A built-in Everyone role for permissions every member of a tenant holds

Status: Proposed (2026-12-23). Asked by David on 2026-12-23 while deciding the people picker (`docs/plans/people-picker.md`, eolent#215): the list of the people of a tenant must be open to every user, and "we might later want to have it for other lists as well". Nothing is built.

## 1. Why

Today a permission reaches a user only through a role that an administrator assigned. That is right for anything that changes data or shows private data. It is wrong for a small group of read operations that every member of a tenant is expected to have: picking a colleague by name, and later perhaps a list of teams or of public lookup values. Handing each of them out role by role makes every new tenant useless until an administrator grants it, and every new module repeats the instruction.

## 2. The change

A built-in system role, **Everyone**, with the same shape as the tenant administrator role ([permission contract](../../spec/permissions.md) section 2).

- **Who holds it.** Every **active user** of the tenant. An invited or a disabled user holds nothing, as everywhere. It is evaluated when a check is made and is **not stored**: there are no assignments and no stored grants, so a user created later, and a permission added by an upgrade, are covered without a write.
- **What it holds.** The tenant permissions whose declaration carries the new property **`heldByEveryone: true`** (default `false`). The identity module declares `Identity.People.Read` that way; a module may declare its own. A host permission that declares the property is refused at declaration (the manifest is rejected when loaded), so no role can ever name one; this is the same refusal shape as the `boundTenant` rule below (conformance case 6).
- **What may carry the property.** Only a **read** permission that returns what the members of one tenant already see of each other, and nothing that changes data, exports, reveals an e-mail address or other contact data, or reaches another tenant. The permissions that carry it are **listed in `spec/permissions.md`**, so that adding one is a visible change in a hub pull request, and the conformance suite checks that an implementation's list equals the spec's. A permission of an operation that changes a `boundTenant` entity (any method but GET) **cannot** carry the property (a declaration error): the tenancy rule that nobody holds it outside the bound tenant, the tenant administrator included, is not overridden by a role that every user holds.
- **What it cannot do.** Its permissions cannot be edited, it cannot be assigned to or taken from anyone, and it cannot be deleted (the refusals of the administrator role). It is **not offered** to agents: an agent acting for a user holds the intersection of the user's effective permissions, which now include the Everyone permissions, and what was explicitly granted to the agent, so an agent still needs an explicit grant ([permission contract](../../spec/permissions.md) section 2, the agents rule), unchanged.
- **Access endpoint and screens.** `GET /api/v1/me/access` lists the permissions of the Everyone role among the caller's `permissions`; the roles screen shows Everyone as a read-only role with its permissions.
- **Grants.** [ADR 0011](../adr/0011-grants-within-the-callers-permissions.md) is unchanged: every active caller already holds these permissions, so any role may be given one of them by whoever may grant roles, and giving it changes nothing.
- **Externally managed roles.** A deployment that takes grants from an external source ([permission contract](../../spec/permissions.md) section 2) still has the Everyone role: it is not a role assignment, so the external source neither supplies nor removes it. Its permissions are **answered locally**, with no call to the source and no cache: a user's activeness is known to the host, and the property is declared in the host's own manifests. This is a second evaluation path next to the source, by design, and it means that a source outage (the 503 of the contract) does not block the people picker or any other Everyone permission; the access endpoint merges the two lists.
- **ADR.** A new ADR, 0038, records the role, the rule on what may carry the property, and that a tenant cannot switch the defaults off (decision 1).

## 3. Decisions to take

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | May a tenant administrator remove a default from Everyone for the tenant (for an organisation that wants the list of names private)? | No in the first version. The set is small, read-only and limited to what colleagues see anyway; a switch is a second mechanism to specify, store and test. Add it when a tenant asks |
| 2 | May an administrator add further permissions to Everyone? | No. The set is what modules declare and the spec lists; an administrator gives other permissions to ordinary roles |

## 4. Steps

| Step | Where | Content |
| --- | --- | --- |
| E1 | hub | ADR 0038; `spec/permissions.md` (the role, the property, the list of permissions that carry it, the rule on what may carry it; and the sentences that call the administrator role the one exception, in sections 1 and 2 ("the administrator role below is the one stated exception", "the only exception to nothing changes until it is granted"), which now name both built-in roles); the manifest and description schema (`heldByEveryone` on a permission declaration); conformance cases written (added to the suite only in E5) |
| E2 | eolent-dotnet | The role evaluated at check time; the property on the declaration; the access endpoint and the roles list; tests on PostgreSQL and SQL Server; changelog, committed manifest and description files |
| E3 | eolent-kotlin | The same |
| E4 | eolent-react | The roles screen shows Everyone read-only; permission checks need no change |
| E5 | hub | The conformance cases are added to the suite once E2 and E3 are merged. **Part 1 done (2026-12-24):** category *everyone role* (capability `everyoneRole`) with the roles API cases (the list and the role by id with the fixed id, paging, the six `409 Identity.Roles.SystemRole` refusals, the reserved name `409 Identity.Roles.NameTaken`), the stub's role and fourteen faults. **Part 2 built with the people picker (P5, 2026-12-25):** the cases that need a permission that carries `heldByEveryone` (`Identity.People.Read`) run when the deployment claims `everyoneRole` and `peopleLookup`: case 8 (the Everyone role's `permissions` in the roles API equal the spec's list), cases 1 and 4 (a user whose own roles do not give it holds the permission and the access endpoint lists it; nothing else is held except through a role), case 2 (a disabled user, with the optional principal `peopleLookup.principals.disabledMember`: skipped without it, a failure under `EOLENT_REQUIRE_ALL_PRINCIPALS`) and case 3 stays in part 1. Case 10 is in the external grants category (fixtures `externalGrants.everyonePath`: while the source is down the path passes and another check is 503), because a deployment that takes its grants from a source cannot claim `everyoneRole`. Not expressible over HTTP: case 5 (the suite has no agent: skipped with a reason), case 7 (an upgrade) and cases 6 and 9 (the refusals at declaration: `scripts/manifest-checks.mjs` and each backend's tests). |

E1 merges first; E2 and E3 follow in parallel and are released together. The people picker's steps P2 and P3 start when E2 and E3 are merged.

### Conformance cases written in E1

1. A user with no role assigned holds `Identity.People.Read` and `GET /api/v1/me/access` lists it.
2. An invited user and a disabled user hold nothing of it.
3. Everyone cannot be edited, assigned, taken away or deleted (the refusals of the administrator role).
4. A permission that does not carry `heldByEveryone` is held only through a role.
5. An agent acting for any user passes a check for an Everyone permission only when the agent was explicitly granted it.
6. A host permission that carries the property is refused at declaration; a role operation cannot name one.
7. An upgrade that adds a permission with the property reaches existing users without a grant.
8. The list of permissions that carry the property equals the list in the spec.
9. A permission of an operation that changes a `boundTenant` entity (any method but GET) that carries the property is refused at declaration.
10. With an external grant source that is down, an active user still passes a check for an Everyone permission, and a check for any other permission answers 503 as before.

## 5. Out of scope

A tenant switch for the defaults (decision 1), permissions an administrator adds to Everyone (decision 2), roles for groups of users such as "all staff of a department", and any write or export permission.
