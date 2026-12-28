# Picking a colleague: a names-only lookup for the people of a tenant

Status: Proposed (2026-12-23). Asked by David on 2026-12-23 after the CRM's React screens (R3) had to leave the owner of a lead as a typed id. Decisions 1-4 answered by David on 2026-12-23 (section 3). P0 (the Everyone role) is built and merged; P1 (hub#224), P2 (eolent-dotnet#389) and P3 (eolent-kotlin#222) are merged; P5 (this plan's conformance category) is in review; P4 is in progress; P6 follows the release.

## 1. Why
Note (2026-12-26): the path was first `/api/v1/people`. It collided with the Parties module's `/api/v1/people` resource (a full contact resource) when both modules are in one host, so the lookup was renamed to `/api/v1/user-lookup`. The contract is otherwise unchanged: operationId `identityPeopleList`, permission `Identity.People.Read`, capability `peopleLookup` and the `{ id, displayName }` shape stay.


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
- **Operation.** `GET /api/v1/user-lookup` (`identityPeopleList`), tenant scoped, a **list operation under section 5 of the API conventions**: `limit`, `cursor`, `sort` (only `displayName`, which is also the default), `includeTotal`, `q` declared with `x-eolent-searchable: true`, no `filter` properties, and the `items` / `nextCursor` envelope with items `{ id, displayName }`. A picker asks for a small page (`limit=20`) on each keystroke; the default stays the convention's 50. A caller that needs the users with their addresses and roles still uses `GET /api/v1/users`.
- **Permission.** `Identity.People.Read`, tenant scope, described as "see the display names of the active people of this tenant, to pick one". It is declared **with no `parent`**, for the reason the plan for `Identity.Users.ResetSignIn.NewAddress` gives: granting the group `Identity.Users` must not hand it out ([permission contract](../../spec/permissions.md) section 1).
- **Who holds it.** Every active user of the tenant, through the built-in **Everyone** role of the [plan for that role](everyone-role.md): the permission is declared as held by everyone, so no grant is needed and no administrator has to hand it out. (Decided by David on 2026-12-23, decision 1; he expects other lists to follow.) An invited or disabled user holds nothing, as everywhere.
- **Grants, agents, host principals.** Unchanged: a role gets it only from a caller who holds it ([ADR 0011](../adr/0011-grants-within-the-callers-permissions.md)); an agent holds the intersection of its user's permissions and what was granted to it; no host role contains it.
- **What it does not do.** It gives no e-mail address, status, role or any other field, it does not replace `IPrincipalDirectory` (routing and sending stay there), and it does not change `GET /api/v1/users`.
- **Privacy.** A display name is personal data, but it is what colleagues in one tenant already see of each other. The lookup returns the least that lets a person be picked, never reaches another tenant, and writes no name into a log, event or audit entry.
- **The screens.** `eolent-react` gets a `PersonPicker` (a search box over `identityPeopleList` that returns an id and shows the name). The CRM's owner fields use it; Helpdesk's assignee will. A screen shows the picker only to a caller who holds the permission (`usePermission()`); without it the field stays a read-only name or a typed id, as today.

## 3. Decisions to take

| # | Question | Answer |
| --- | --- | --- |
| 1 | Who may use the lookup by default? | **Decided (David, 2026-12-23): every active user, through a built-in Everyone role** (not only administrators, which was the recommendation). The role is its own plan, [everyone-role.md](everyone-role.md), because other lists will want it |
| 2 | May the query also match the e-mail address? | **Decided: no (as recommended, 2026-12-23).** It would let any holder test whether an address is a user of the tenant. For the same reason a display name that contains `@` is never matched |
| 3 | Is a user with no display name offered? | **Decided: only in the empty-query list (as recommended, 2026-12-23),** with a null name, so that an organisation that never set names can still pick; the picker shows "(no name)" and the id's start. Revisit if that proves confusing |
| 4 | Both backends? | **Decided: yes (as recommended, 2026-12-23):** the .NET and the Kotlin backend, with conformance cases, as for the other identity operations |

## 4. Steps

| Step | Where | Content |
| --- | --- | --- |
| P0 | hub, eolent-dotnet, eolent-kotlin, eolent-react | The Everyone role ([everyone-role.md](everyone-role.md)); this plan's P2 and P3 start when its steps E2 and E3 are merged |
| P1 | hub | `spec/permissions.md` (the permission), the identity operation in the spec and description files, this plan's conformance cases written (added to the suite only in P5). **Done:** hub#224 |
| P2 | eolent-dotnet | `SearchAsync`, the operation, the permission (with the group test), tests on PostgreSQL and SQL Server, `src/Eolent.Identity/AGENTS.md`, changelog, committed manifest and description files. **Done:** eolent-dotnet#389 (`adb1e91`) |
| P3 | eolent-kotlin | The same, with the same group test. **Done:** eolent-kotlin#222 (`3ee2a14`) |
| P4 | eolent-react | `PersonPicker`, the roles screens list the permission. **In progress** |
| P5 | hub | The conformance cases are added to the suite once P2 and P3 are merged (as N5 did for the reset permission). **Built:** category *people lookup* (capability `peopleLookup`) with cases 1 to 8 (cases 2 and 7 for an agent, and case 2 for an invited user, are skipped with a reason: the suite has no agent and an invited user has no token) and the deferred cases of the Everyone role ([everyone-role.md](everyone-role.md), E5 part 2). The backends run it when they bump their hub reference and claim `peopleLookup` |
| P6 | eolent-crm-react, later eolent-helpdesk | The owner and assignee fields use `PersonPicker`; nothing to grant: the Everyone role carries the permission. After the release |

P1 merges first. P2 and P3 run in parallel and are released together, so that no release has the spec saying one thing and the code another. P4 needs the description of P2. P6 needs a released kernel and React kit that contain P2 and P4, which is David's release.

### Conformance cases written in P1 (in the suite since P5)

1. Any active user of the tenant, whatever roles it holds (also none), gets the active users of the tenant, each as `{ id, displayName }` and no other field.
2. An invited or disabled user, and an agent that was not explicitly granted the permission, get `403 Eolent.Forbidden`; the group `Identity.Users` does not contain the permission.
3. `q` matches the display name without regard to case; it does not match an e-mail address.
4. An invited or a disabled user is not returned.
5. Another tenant's users are never returned.
6. `limit` above 200 is `400 Eolent.Validation`; the order is the masked display name with unnamed users last, then id; the page carries `nextCursor`, and `totalCount` only with `includeTotal=true`.
7. An agent holds the permission only when it was granted explicitly.
8. A user whose display name is an address (it contains `@`) is not found by a `q` that matches that text, and is returned with a null name like an unnamed user; an address typed as `q` finds nobody.

## 5. Out of scope

A built-in role for every user, a list of groups or teams (the Helpdesk team picker is the Helpdesk plan's), and any change to `GET /api/v1/users`.
