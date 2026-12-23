# Picking a colleague: a names-only lookup for the people of a tenant

Status: Proposed (2026-12-23). Asked by David on 2026-12-23 after the CRM's React screens (R3) had to leave the owner of a lead as a typed id. Nothing is built.

## 1. Why

A module that assigns work to a person (the CRM owner of a lead or deal, the Helpdesk assignee of a ticket, an approver) has to let a user **pick that person by name**. The kernel offers three things today and none of them fits:

| What exists | Why it does not fit a picker |
| --- | --- |
| `GET /api/v1/users` (`Identity.Users.Read`) | an administrator's list: e-mail address, status, roles; a salesperson does not hold the permission and should not |
| `IPrincipalLookup` (`GetAsync`, `GetManyAsync`) | by id only: it can show a name that is already chosen, not search for one |
| `IPrincipalDirectory` (`GetRoleHolderIdsAsync`, `GetContactsAsync`) | by role name or by id, built for routing work and sending a message, and it returns e-mail addresses |

The CRM's React screens therefore ask for a guid (eolent-crm-react, `docs/using.md`). Helpdesk and approvals will meet the same wall.

## 2. The change

A lookup that returns **only an id and a display name**, searchable by name, for **active** users of the current tenant, behind a permission of its own.

- **Contract.** `IPrincipalLookup` gets `SearchAsync(string? query, string? cursor, int limit, CancellationToken)`, returning a page of `PrincipalSummary` (id and display name, nothing else) and the next cursor; `limit` is 1 to 200 (default 50), as for every list ([API conventions](../../spec/api-conventions.md) section 5). The order is the masked display name (a name that contains `@` sorts as no name), then id; users with no name sort together after every named user, by id, so the order is total and cursor paging neither skips nor repeats a row. The query matches the **display name only**, never an e-mail address.
- **A display name that looks like an address is not matched.** A display name is free text that an administrator or an invitation may set; the kernel never fills it from the address (it is null unless somebody gave one), but nothing stops somebody typing an address into it. For matching, a display name that contains `@` counts as no name: the user is not found by a query, and is returned like an unnamed user. This is what makes it true that the lookup cannot be used to find out whether an address belongs to a user. Only active users are returned: an invited or disabled user is not offered. A user with no display name is returned, with a null name, only when the query is empty and is never matched by a query.
- **Operation.** `GET /api/v1/people` (`identityPeopleList`), tenant scoped, a **list operation under section 5 of the API conventions**: `limit`, `cursor`, `sort` (only `displayName`, which is also the default), `includeTotal`, `q` declared with `x-eolent-searchable: true`, no `filter` properties, and the `items` / `nextCursor` envelope with items `{ id, displayName }`. A picker asks for a small page (`limit=20`) on each keystroke; the default stays the convention's 50. A caller that needs the users with their addresses and roles still uses `GET /api/v1/users`.
- **Permission.** `Identity.People.Read`, tenant scope, described as "see the display names of the active people of this tenant, to pick one". It is declared **with no `parent`**, for the reason the plan for `Identity.Users.ResetSignIn.NewAddress` gives: granting the group `Identity.Users` must not hand it out ([permission contract](../../spec/permissions.md) section 1).
- **Who holds it by default.** The tenant administrator, as for every tenant permission. **No other role holds it until somebody grants it** (decision 1 below).
- **Grants, agents, host principals.** Unchanged: a role gets it only from a caller who holds it ([ADR 0011](../adr/0011-grants-within-the-callers-permissions.md)); an agent holds the intersection of its user's permissions and what was granted to it; no host role contains it.
- **What it does not do.** It gives no e-mail address, status, role or any other field, it does not replace `IPrincipalDirectory` (routing and sending stay there), and it does not change `GET /api/v1/users`.
- **Privacy.** A display name is personal data, but it is what colleagues in one tenant already see of each other. The lookup returns the least that lets a person be picked, never reaches another tenant, and writes no name into a log, event or audit entry.
- **The screens.** `eolent-react` gets a `PersonPicker` (a search box over `identityPeopleList` that returns an id and shows the name). The CRM's owner fields use it; Helpdesk's assignee will. A screen shows the picker only to a caller who holds the permission (`usePermission()`); without it the field stays a read-only name or a typed id, as today.

## 3. Decisions to take

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | Who may use the lookup by default? (a) only administrators, and every module's guide says "grant `Identity.People.Read` to the roles that assign work"; (b) every active user of the tenant, without a grant | (a). It follows ADR 0011 and least privilege and costs one grant per role. (b) needs a built-in role for everyone, which the kernel does not have; a change that adds one belongs in its own plan |
| 2 | May the query also match the e-mail address? | No. It would let any holder test whether an address is a user of the tenant. For the same reason a display name that contains `@` is never matched |
| 3 | Is a user with no display name offered? | Only in the empty-query list, with a null name, so that an organisation that never set names can still pick; the picker shows "(no name)" and the id's start. Revisit if that proves confusing |
| 4 | Both backends? | Yes: the .NET and the Kotlin backend, with conformance cases, as for the other identity operations |

## 4. Steps

| Step | Where | Content |
| --- | --- | --- |
| P1 | hub | `spec/permissions.md` (the permission), the identity operation in the spec and description files, this plan's conformance cases written (added to the suite only in P5), a short ADR if decision 1 is (b) |
| P2 | eolent-dotnet | `SearchAsync`, the operation, the permission (with the group test), tests on PostgreSQL and SQL Server, `src/Eolent.Identity/AGENTS.md`, changelog, committed manifest and description files |
| P3 | eolent-kotlin | The same, with the same group test |
| P4 | eolent-react | `PersonPicker`, the roles screens list the permission |
| P5 | hub | The conformance cases are added to the suite once P2 and P3 are merged (as N5 did for the reset permission) |
| P6 | eolent-crm-react, later eolent-helpdesk | The owner and assignee fields use `PersonPicker`; their guides tell the administrator to grant `Identity.People.Read` |

P1 merges first. P2 and P3 run in parallel and are released together, so that no release has the spec saying one thing and the code another. P4 needs the description of P2. P6 needs a released kernel and React kit that contain P2 and P4, which is David's release.

### Conformance cases written in P1

1. A caller with `Identity.People.Read` gets the active users of the tenant, each as `{ id, displayName }` and no other field.
2. A caller without the permission gets `403 Eolent.Forbidden`; granting the group `Identity.Users` does not give it.
3. `q` matches the display name without regard to case; it does not match an e-mail address.
4. An invited or a disabled user is not returned.
5. Another tenant's users are never returned.
6. `limit` above 200 is `400 Eolent.Validation`; the order is the masked display name with unnamed users last, then id; the page carries `nextCursor`, and `totalCount` only with `includeTotal=true`.
7. An agent holds the permission only when it was granted explicitly.
8. A user whose display name is an address (it contains `@`) is not found by a `q` that matches that text, and is returned with a null name like an unnamed user; an address typed as `q` finds nobody.

## 5. Out of scope

A built-in role for every user, a list of groups or teams (the Helpdesk team picker is the Helpdesk plan's), and any change to `GET /api/v1/users`.
