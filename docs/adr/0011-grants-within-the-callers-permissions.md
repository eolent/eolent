# ADR 0011: A grantor gives only what they hold

- **Status:** Proposed
- **Date:** 2026-11-30

## Context

The first security review of a generated application (GL7, finding S1, severity Medium) found that three permissions together are as good as the tenant administrator role. A user whose role held only `Identity.Roles.Create`, `Identity.Roles.Grant`, `Identity.Roles.Read`, `Identity.Users.AssignRoles` and `Identity.Users.Read` created a role, granted it a permission that the user did not hold (`Tracker.Tickets.Read`), assigned the role to themselves and, after the permission cache expired (at most 60 seconds, see the [permission contract](../../spec/permissions.md)), could read tickets. Nothing refused any of the three calls. The same sequence gives such a user every tenant permission. The built-in administrator role can also be assigned to a user by a caller who holds `Identity.Users.AssignRoles`, which is the short way to the same result: the contract says the role is assigned "by a caller who may manage role assignments".

The specification did not say that a grantor may give only what they hold, so this is not a defect of an implementation. It is a property of the model that the permission names do not announce: `Identity.Users.AssignRoles` reads like a clerical permission and is, in effect, the permission to become an administrator.

A tenant has to be able to start with an administrator and to add more: the first administrator is assigned when the tenant is created (from the host's bootstrap setting, or by the host operation that creates a tenant), and a host operator can invite a tenant administrator without acting inside the tenant. These paths do not depend on a tenant caller's grants.

## Decision

**A grant or an assignment succeeds only if the caller holds every permission that it gives.**

1. **Grants.** Granting permissions to a role needs the permission of the operation (`Identity.Roles.Grant`) and every permission named in the request.
2. **Assignments.** Giving a role to a user needs the permission of the operation (`Identity.Users.AssignRoles`) and every permission of the role. The tenant administrator role holds every tenant permission of the installed modules, so assigning it, to another user or to themselves, needs a caller who holds all of them: in practice a tenant administrator (the set of such callers changes with grants and assignments, and an upgrade that adds a permission can only remove callers from it, because a custom role does not grow when a module adds a permission). The same applies to any operation with the same effect: creating or inviting a user with roles, creating a role with permissions.
3. **What "holds" means.** The caller's effective permissions for the request. For a tenant principal these are the ones the access endpoint returns; a host principal that acts without a tenant cannot call that endpoint, so its effective permissions are the host permissions that its host-level roles give it (how a host principal is bound while it acts inside a tenant is the open question named "How a host principal that acts within a tenant is bound" in "Not decided here"). An agent is bound by the same rule on its own effective permissions (the intersection with the user it acts for, ADR 0008), so an agent can never give more than it holds.
4. **Atomic, early.** The check runs before anything changes and is all or nothing.
5. **Refusal.** `403` with the new platform code `Eolent.PermissionNotHeld` and an `errors` array, one item per permission that the caller does not hold.
6. **Exempt.** The first administrator of a new tenant, the host operation that invites a tenant administrator (it needs a host permission, not a tenant permission), the first host principal of a deployment, from its bootstrap setting (see the paragraph on host-level roles), and a development seed. They are not grants made by a tenant caller.
7. **Removal.** Taking a permission from a role, or a role from a user, is not an addition, and is not bound by the rule, with one exception, the administrator role: taking it from a principal needs the same as giving it, a caller who holds every permission of that role, so that a role manager cannot demote administrators. For tenant roles that role is the tenant administrator role (in practice only a tenant administrator holds every tenant permission). For host roles the exception exists only in an implementation that has a built-in host administrator role, whose holder holds every host permission; it is not a general rule for host roles (see the paragraph on host-level roles below). Because that role belongs to an implementation and not to the contract, no conformance case is written for it until the follow-up defines it in the specification; the conformance cases of the specification cover the tenant administrator role. The last administrator of a tenant still cannot be removed.
8. **Point in time.** The rule is checked when the request is made. It does not review existing assignments, and a role that later receives more permissions keeps its assignments.

**Host-level roles.** The rule is about an operation that gives a permission to a role or a role to a principal, so it also holds for the roles of host principals, which exist outside every tenant: a host principal who may manage host roles and host principals gives only the host permissions it holds. This goes beyond what [spec/permissions.md](../../spec/permissions.md) says today on two points (b and c) and differs from it on one (a), and a follow-up change to that file should state all three ([eolent/eolent#62](https://github.com/eolent/eolent/issues/62)):

- **(a) Ownership (differs from the contract).** The contract says that host-level roles are "managed by the tenants module", while the reference implementation keeps them in its identity module (`HostService` of the `Eolent.Identity` module, eolent-dotnet#153, whose tests `HostGrantsWithinCallerTests` exercise the rule). The ADR does not choose the owning module and leaves that to the follow-up.
- **(b) A host administrator role.** The contract defines the tenant administrator role only. The reference implementation has a built-in host administrator role that holds every host permission and cannot be left without an active holder (the same `HostService`, and its test `Only_a_caller_who_holds_every_host_permission_gives_or_takes_the_host_administrator_role`). For such a role, where an implementation has one, giving it and taking it both need a caller who holds every host permission (decision 7).
- **(c) The bootstrap exemption.** The first host principal, who comes from the deployment's bootstrap setting, is exempt like the first tenant administrator, because it is not a grant made by a caller (decision 6).

The reference implementation's behaviour is cited as it stands in the open pull request eolent-dotnet#153 (not merged at the date of this decision; the tenant side is merged as #152), so these claims describe a proposed implementation until that pull request is merged. The citations record where these claims were checked on the date of this decision; if the implementation changes, the ADR is amended and the citations are updated with it.

## Options considered

- **A. Write it down only** (the recommendation of the review for the first alphas): the permissions are documented as administrator-grade, in the manifest descriptions and in the tutorial. Costs nothing and fixes nothing: the tenant still has no way to give a person the power to manage roles without giving them the power to become an administrator.
- **B. The rule above (chosen).** The usual defence in role systems. A role manager can delegate only a subset of their own permissions, and "who can make administrators" has one answer: administrators. Cost: one look at the caller's effective permissions per grant or assignment, a new error code, and a role manager who holds no business permissions cannot hand them out.
- **C. Scoped delegation:** a manager may assign only roles from a list ("may assign Clerk and Viewer"). More precise and more to build and to administer: a new concept, new screens, new conformance. It can come later on top of B without breaking it.
- **D. Two-person approval** for every grant of a sensitive permission. Does not fit a request/response API without a workflow; it is the job of the agent approval of ADR 0008 for agents and of the deployment's own process for people.

## Consequences

- The reviewed path (create a role, grant, assign to oneself) ends with `403 Eolent.PermissionNotHeld` at the second call. A caller can give only the permissions they hold, so a manager who holds a business permission can still delegate it; and the administrator role can be given only by a caller who holds every tenant permission, in practice a tenant administrator, which matches what an application owner expects.
- A tenant that wants a "role manager" who is not an administrator gives that person the manager permissions **and** the permissions they will delegate. This is the price of the rule, and it is explicit.
- An implementation needs a way to compute the caller's effective permissions inside the grant and assignment services. The identity module already has one (the access endpoint and the permission check use it).
- The conformance suite gains cases (see the [permission contract](../../spec/permissions.md), section 6) and needs a fixture principal that may grant and assign but holds no business permission.
- Applications that have relied on a role manager who can grant anything are broken by this change. This is allowed for a draft contract (`0.x`, alpha) and goes into the release notes with the upgrade note.
- Until an implementation follows the rule, the limitation is stated where an application owner configures roles: the known limitations of the first alphas on the stability page of eolent-dotnet (`docs/stability.md`, section 8) and the tutorial's part on roles. Both are changed in eolent-dotnet, not in this repository, and the sentences go when the rule is implemented.
- The permission names do not need to change.

## Not decided here

- **The follow-up change of the specification for host-level roles** ([eolent/eolent#62](https://github.com/eolent/eolent/issues/62)): who manages them, the built-in host administrator role, and the bootstrap exemption. Decisions 3, 6 and 7 depend on it only for host roles; this item records that dependence in full, and the decisions refer to it.
- Whether removal of anything other than the administrator role should be bound as well (decision 7 binds only that role). A strict rule is simpler to state and may stop a legitimate offboarding by a manager who does not hold what the departing user held. It can be tightened later.
- Scoped delegation (option C).
- How a host principal that acts within a tenant is bound: it holds the tenant permissions it was given, normally none, and uses the host operation to invite a tenant administrator. Whether a host operator should be able to grant inside a tenant is a question for the tenancy contract.
- The implementation (eolent-dotnet, the identity module) and its migration notes, which follow the acceptance of this ADR.
