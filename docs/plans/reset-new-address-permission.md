# A permission for giving a new address when resetting a sign-in

Status: Proposed (decided by David, 2026-12-19: a permission, not a flag). N1 (hub, #204 and #207), N2 (eolent-dotnet#367), N3 (eolent-kotlin#193) and N4 (eolent-react#232) are merged on 2026-12-20. N5 (the conformance cases in the hub suite) is built and in review; the backends' change of their hub reference is the last step.

## 1. Why

[ADR 0037](../adr/0037-former-issuer-and-sign-in-reset.md) lets only a tenant administrator give a new e-mail address when resetting one person's sign-in: whoever controls that address then signs in as the person, with their id and history. The users screen has to know whether to show that field, and today it guesses. It shows the field to a caller who holds both `Identity.Roles.Grant` and `Identity.Users.AssignRoles`, and the Kotlin backend uses "holds every tenant permission" as its stand-in for the role. A role made by hand can hold those two permissions without being the administrator, and then the field appears and the server refuses. The access response lists permissions but no role, so a client cannot ask "is the caller the administrator?" directly.

## 2. The change

The new address becomes a permission of its own, so the screen asks the question it already knows how to ask (`usePermission()` on the list in `GET /api/v1/me/access`), and the response gets no new field.

- **The permission** `Identity.Users.ResetSignIn.NewAddress`, declared by the identity module, tenant scope, described as "give a new e-mail address when resetting a sign-in; whoever controls it signs in as that person". It is declared **with no `parent`**: an interface that grants a whole group expands it to every permission below the group at any depth ([permission contract](../../spec/permissions.md) section 1, groups in the interface), so a permission under `Identity.Users` or under `Identity.Users.ResetSignIn` would be given to a role together with the group, which is the outcome this plan prevents. A root permission is never part of a group grant and has to be granted on its own, as a separate decision. The price is that it does not appear under _Users_ in the roles screen's tree; the screen shows it as its own entry. It is also a separate permission, not a child that a holder of `Identity.Users.ResetSignIn` also passes: the [permission contract](../../spec/permissions.md) section 1 (exact match) already says a parent does not pass the check for a child and the other way round.
- **Who holds it by default:** the tenant administrator role, which holds every tenant permission, including one an upgrade adds later. No other role holds it until somebody grants it.
- **What the server checks:** a reset that carries `email` needs `Identity.Users.ResetSignIn` **and** `Identity.Users.ResetSignIn.NewAddress`. The check "the caller is a user principal who holds the tenant administrator role" is replaced by the permission check. A caller without the new permission who sends `email` gets `403 Eolent.PermissionNotHeld` naming it at `/email`, as the role check answers today. The operation's own permission `Identity.Users.ResetSignIn` is checked first, before anything in the body ([permission contract](../../spec/permissions.md) section 1, operation checks: a caller without it gets `403 Eolent.Forbidden`). After that the order of the refusals stays as it is in the identity module's notes: unknown user `404`; the permissions of the user's roles the caller does not hold `403`; the new address without the new permission `403`; then oneself, a disabled user, the last administrator and a taken address (`409`).
- **Giving it:** like every grant it follows [ADR 0011](../adr/0011-grants-within-the-callers-permissions.md): a role can be given the permission only by a caller who holds it, so only an administrator (or somebody an administrator gave it to) can hand it on.
- **Agents:** an agent acting for a user holds at most the intersection of the user's permissions and what was granted to the agent ([permission contract](../../spec/permissions.md) section 2, the agents rule), so it passes the check only when it was explicitly granted the permission. That keeps the rule of today, where an agent cannot give a new address, unless somebody grants it on purpose.
- **Host principals:** the permission is a tenant permission and no host role contains it. Whether a host principal acting within a tenant can reach the reset at all, and what it holds there, is decided by the tenancy and permission contracts exactly as for every other tenant permission; this plan changes nothing about that and gives host roles nothing.

This changes ADR 0037 decision 6 ("only a tenant administrator may give a new address"): the default is unchanged, but a deployment may now give the permission to another role, for example a help-desk role that must be able to move a person to a new address. That is a real widening and the ADR states it. **What a holder can do:** a caller who holds `Identity.Users.ResetSignIn` and the new permission, and who also holds every permission of the target's roles (the guard of the permission contract section 2, which stays), can take over that user: the new owner of the address signs in with that person's id, history, approvals and agent links, and nothing in this plan adds a separate protection for approvals or agents after a takeover. The guard is the protection: a help-desk role cannot take over somebody who holds a permission the help-desk role does not hold, so the administrator's own account stays out of reach unless the caller is an administrator. A deployment that gives the permission gives it knowing this. The ADR is amended in step N1 and says the same.

## 3. Decisions (answered 2026-12-19)

| # | Question | Answer |
| --- | --- | --- |
| 1 | A flag on the access response, or a new permission? | **A new permission** (this plan). The flag, its name and its values for host principals and agents are dropped |
| 2 | The name | `Identity.Users.ResetSignIn.NewAddress` (confirmed 2026-12-20; the shorter `...ResetSignIn.Address` was considered and not chosen, the long name says what it is for) |

## 4. Steps

| Step | Where | Content |
| --- | --- | --- |
| N1 | hub | Amend ADR 0037 (decision 6, and the security text of the plan `change-of-issuer`); `spec/permissions.md` section 2 (the reset bullet: the new address needs the permission); (the conformance cases are written here but added to the suite only in N5, see below) (the administrator passes with `email`, also one created before an upgrade that adds the permission and without any stored grant, a role with only `Identity.Users.ResetSignIn` gets `403` naming `/email`, a role that was given the new permission passes, an agent acting for the administrator without the grant gets `403`) |
| N2 | eolent-dotnet | Declare the permission (no `parent`; a test that granting the group `Identity.Users` does not give it), replace the role check in `ResetSignInAsync`, tests, `src/Eolent.Identity/AGENTS.md`, changelog, the committed manifest and description files |
| N3 | eolent-kotlin | The same, with the same group test; the "holds every tenant permission" stand-in goes |
| N4 | eolent-react | The new-address field is shown with `Identity.Users.ResetSignIn.NewAddress`; the stand-in on the two role permissions goes; the roles screens list the new permission (screenshots may change) |

N5 (hub, after N2 and N3 are merged): the conformance cases listed in N1 are added to the suite, so that the suite never fails against a released implementation that does not have the permission yet; until then the implementations carry the same cases as their own tests. N1 merges first and N2 and N3 follow at once and are released together, so that no release has the spec saying one thing and the code another. N2 and N3 run in parallel after N1. N4 needs the description of N2. An upgrade adds a permission, so the upgrade notes of both backends say that the administrator role has it and no other role does.

### Conformance cases written in N1, added in N5

N5 added them to the suite as the category "sign-in reset" ([`sign-in-reset.test.mjs`](../../conformance/tests/sign-in-reset.test.mjs); see [the suite README](../../spec/conformance/README.md), "Sign-in reset"). The category runs only for a deployment that claims the capability `signInReset`, so the suite never fails against a released implementation without the permission, and a backend runs it when it changes its hub reference. Case 4 (the agent) is in the suite as a skipped test with its reason: the suite has no agent to act as, so each implementation keeps that case in its own tests (N2, N3). The same holds for the administrator without a stored grant after an upgrade, and for the `409` of the last administrator, which the suite cannot reach (see the README). Until now each implementation carried them all as its own tests (N2, N3), and still does. The reset is called by a caller with `Identity.Users.ResetSignIn`; the target is a user whose roles the caller holds in full, unless the case says otherwise.

1. The tenant administrator resets a user with `email` and gets success, also when the administrator was created before an upgrade that added the permission and has no stored grant.
2. A caller whose role holds only `Identity.Users.ResetSignIn` sends `email` and gets `403 Eolent.PermissionNotHeld` with an item at `/email` naming `Identity.Users.ResetSignIn.NewAddress`; the same caller resets without `email` and succeeds.
3. A role that was given `Identity.Users.ResetSignIn.NewAddress` (by a caller who holds it) passes with `email`.
4. An agent acting for the administrator is explicitly granted `Identity.Users.ResetSignIn` (so the operation check passes) but not the new permission: it sends `email` and gets `403 Eolent.PermissionNotHeld` with an item at `/email`; once it is also explicitly granted the new permission, it passes. An agent granted neither gets `403 Eolent.Forbidden`, from the operation check, whatever the body holds.
5. A caller without `Identity.Users.ResetSignIn` gets `403 Eolent.Forbidden` whatever the body holds (the operation permission is checked first).
6. Granting the group `Identity.Users` to a role does not give it `Identity.Users.ResetSignIn.NewAddress`.
7. Refusal order: unknown user `404` before the new-address `403`; a permission of the user's roles that the caller lacks (`403`) before the new-address `403`; the new-address `403` before the `409` cases (oneself, disabled user, last administrator, taken address).

## 5. Open

- Whether to also show a warning in the roles screen when somebody grants the permission to a role. Not proposed here.

## 6. Out of scope

Other role-dependent checks, a host administrator permission, and any change to what the reset accepts for callers who hold both permissions.
