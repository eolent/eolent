# Permission and feature contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how permissions and features are named, granted and checked, and the endpoint that tells a client what the current caller may do. Permissions and features are declared in the [module manifest](module.schema.json). It builds on the [API conventions](api-conventions.md), the [tenancy contract](tenancy.md) and the [error format profile](error-format.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Permissions

A permission is a named right to perform a kind of action, for example `Identity.Users.Create`.

- **Name.** Names follow [ADR 0004](../docs/adr/0004-naming-and-versioning-conventions.md): PascalCase segments separated by dots, starting with the module's PascalCase name, by convention `Module.Resource.Action`. A module declares only permissions with its own prefix.
- **Declaration.** A module declares every permission it checks in the `permissions` array of its manifest. A permission that is not declared does not exist: it cannot be granted and checking it is an error.
- **Hierarchy.** A permission can name a `parent` in the same module. The parent chain MUST NOT contain a cycle and MUST end at a permission with no parent. The hierarchy groups permissions for the interface and for menus. It grants nothing.
- **Exact match.** A check for permission `P` succeeds only if the caller holds `P`. Holding a parent does not pass the check for a child, and holding a child does not pass the check for the parent. A permission added to a module in a later release therefore changes nobody's access until it is granted (the administrator role below is the one stated exception).
- **Groups in the interface.** An interface that grants a whole group (a parent and its children) expands it when the grant is made, to every permission below the group at any depth (children, grandchildren and so on) that exists then, as separate grants, so each one is a recorded decision. It grants only permissions whose scope suits the role: a tenant role never receives a host permission this way.

### Operation checks

An operation that declares `x-eolent-permission` requires the caller to pass a check for that permission. The checks run in this order, and the first failure decides the response:

1. authentication (`401`)
2. tenant resolution (tenancy contract)
3. the permission check (`403 Eolent.Forbidden`)
4. the feature check (section 3)

The permission is checked before the feature so that the response to a caller without the permission is the same whatever the feature state. Feature values are not secret from authenticated callers of a tenant: the access endpoint (section 4) returns them to every one of them.

## 2. Grants

- **Roles.** Permissions are granted to roles, and roles are assigned to users. In 0.1 there are no permissions granted directly to a user and no deny rules; grants are only additive. A user's effective permissions are the union of the permissions of all their roles.
- **Per tenant.** Roles, role assignments and therefore grants belong to a tenant. A user's permissions in tenant A say nothing about tenant B.
- **Host permissions.** A host permission is one that only a host principal can hold. Host principals are granted permissions through host-level roles, which exist outside every tenant and are managed by the identity module; tenant roles never contain host permissions. The owner is the identity module, which replaces "the tenants module" of the earlier draft ([ADR 0011](../docs/adr/0011-grants-within-the-callers-permissions.md), point (a)). A manifest marks a host permission with `scope` `host`; the platform host permissions are listed in section 5. An implementation MUST refuse to add a host permission to a tenant role, with `400 Eolent.Validation` and an `Eolent.Validation.UnknownValue` item for the permission, and MUST NOT let a tenant principal pass a check for one.
- **A grantor gives only what they hold ([ADR 0011](../docs/adr/0011-grants-within-the-callers-permissions.md)).** An operation that gives a permission to a role, or a role to a user, succeeds only if the caller holds every permission that is given: the permissions named in a grant, and every permission of the role in an assignment (for the tenant administrator role, every tenant permission that the installed modules declare, so assigning it needs a caller who holds all of them: in practice a tenant administrator, because a custom role does not grow when a module adds a permission, so a caller who holds every permission today stops being able to assign the administrator role when an upgrade adds one). This covers every operation that has this effect, whatever its name: a grant, an assignment, and a create or an invitation of a user that names roles, or of a role that names permissions. "Holds" means the caller's effective permissions for this request, the set that the access endpoint (section 4) returns for a tenant principal, and for a host principal acting without a tenant, which cannot call that endpoint, the host permissions that its host-level roles give it, so an agent holds at most what the user it acts for holds and what was granted to the agent (an agent is bound by the same rule and cannot exceed it). The check runs before anything changes and is all or nothing: if one permission is not held, nothing is granted or assigned, and the response is `403 Eolent.PermissionNotHeld` with an `errors` array of the error format profile, one item per permission that the caller does not hold (`code` `Eolent.PermissionNotHeld`, a `pointer` to the permission in the request body when it came from one, and the permission's name in `detail`). The caller's permission to call the operation (`Identity.Roles.Grant`, `Identity.Users.AssignRoles`, and so on) is checked first and decides a `403 Eolent.Forbidden` as before. The rule is evaluated at the time of the request: it does not review assignments that exist, and a role that later receives more permissions keeps its assignments. A grant or an assignment that changes nothing because it exists already is checked like any other and succeeds or fails the same way. The tenant's first administrator, assigned when the tenant is created (or by the host operation that invites a tenant administrator, which needs a host permission and no tenant), is not a grant made by a tenant caller and is exempt, as is the first host principal of a deployment, which comes from its bootstrap setting (ADR 0011, point (c)), and a development seed. Taking a permission from a role or a role from a user is not an addition and is not bound by this rule, except that taking the tenant administrator role from a user needs the same as giving it (a caller who holds every tenant permission of the installed modules, in practice an administrator), so a role manager cannot demote administrators. The same applies to the built-in host administrator role of an implementation that has one (see the host administrator bullet below).
- **Evaluated on the server.** Permissions are not carried in the access token. The server evaluates them for each request, so a change takes effect without waiting for a new token. Implementations MAY cache grants, and a change MUST take effect within 60 seconds. The same bound applies to the administrator's computed set: a permission that a module installation or upgrade adds reaches administrators within 60 seconds.
- **Assignments from groups ([ADR 0016](../docs/adr/0016-company-sign-in-and-permission-services.md)).** An implementation MAY let a deployment map the groups in the `groups` claim of the [token contract](tokens.md) to roles, including the tenant administrator role and, where the implementation has one, the host administrator role. The mapping is one list for the deployment; the tenant is the one the token's principal belongs to, and a mapped role that does not exist in that tenant is skipped, never created. The assignments it makes are *external*, and only external assignments are changed by it; an assignment made by hand is never touched. The rules:
  - **When.** The implementation reconciles a principal's external assignments with the token's groups whenever they differ from the set it last reconciled for that principal, which it keeps with the principal (not only in a cache) together with the `iat` of the token it came from, and not only at the first sign-in. **Newest token wins:** only a token whose `iat` is later than the stored one changes the assignments. A token with an earlier or the same `iat` never does, so a token issued before a removal (or in the same second, since `iat` counts whole seconds), still valid for a few seconds, cannot restore what a newer token removed. A change at the issuer can therefore wait for the next token with a later `iat`, which still falls within the 60-second bound. Reconciling gives the assignments the groups call for and removes those whose group is gone, so a removal takes effect on the first request whose token no longer has the group. Because tokens that carry groups live 60 seconds or less ([token contract](tokens.md) section 4), a removal takes effect within 60 seconds of the change at the issuer.
  - **Absent is not empty.** Only a token that has the `groups` claim is reconciled; an empty array removes every external assignment. A token without the claim leaves the assignments as they are, and the implementation SHOULD log and count such tokens.
  - **Scope.** A mapping to a host role applies only to the tokens of host principals, and a mapping to a tenant role only to the tokens of tenant principals; any other combination is ignored, so a tenant principal's token never gives a host role. An agent is never given roles from groups.
  - **A system change.** Reconciling is not a grant by a caller and is exempt from the rule that a grantor gives only what they hold, like a development seed. Each change is audited with a `system` actor (see the [audit log contract](audit.md)). A deployment that maps a group to the tenant or host administrator role therefore makes everyone the company puts in that group an administrator, without any caller who holds the administrator's permissions granting it; the group's membership becomes the deployment's administrator list, and its documentation SHOULD say so where the mapping is configured.
  - **Removal wins.** A removal from a group is applied even when it takes the last administrator role of a tenant: a person removed from the group MUST NOT keep an administrator role *from that group*. Only the external assignment is removed; an administrator assignment the same person was given by hand stays, because someone in the application decided it, and that person remains an administrator through it. A tenant left without an administrator MUST be reported to host operators (for example in the tenant list and in the health details), and is repaired by the host operation that invites a tenant administrator, which makes an assignment by hand. The same holds for the host administrator role, if the implementation has one. Reconciling happens when the person presents a token, so the stored assignments, and the report, change only at the person's next request after the change at the issuer; a person who does not come back keeps an external assignment in the data, but cannot use it, because every new token they get no longer has the group.
- **Grants from an external source ([ADR 0016](../docs/adr/0016-company-sign-in-and-permission-services.md)).** A deployment MAY take what principals hold from an external source instead of the grants that the identity module stores. Then:
  - The source supplies ordinary grants only. Who is a tenant or host administrator stays an assignment of the identity module, made from groups, by the host operation that invites a tenant administrator, or, for the first host principal, from the deployment's bootstrap setting. These are the only paths: the operations that assign roles answer `409` (last bullet), so a tenant administrator is added by hand only through the host invitation. The administrators' permissions are computed from the installed modules as above.
  - Every other rule of this section holds unchanged: exact permission names (a name from the source that no installed module declares grants nothing), host permissions only for host principals, the agent intersection, and the 60-second bound, which applies to the source and to any cache of it.
  - When the source cannot be asked and nothing fresh is cached, a request whose operation needs a permission fails with `503 Eolent.Unavailable`. It never passes.
  - The identity module's operations that change roles, the permissions of roles or role assignments answer `409 Eolent.ExternallyManaged`, except the host operation that invites a tenant administrator. Reading roles and the access endpoint keep working.
- **Agents.** An agent acting for a user MUST NOT hold more permissions than that user. Its effective permissions are the intersection of the user's effective permissions and the permissions explicitly granted to the agent. The user's effective permissions include those of the tenant administrator role, so an agent acting for an administrator can hold at most what the agent itself was granted: an agent is never an administrator and never gains permissions that no one granted to it. The administrator's permission set is the one computed at check time from the installed modules, and it is that computed set, not stored grants, that the agent intersection and the access endpoint use for an administrator. How agents are identified and audited is defined by the [audit log contract](audit.md).
- **Tenant administrator.** Every tenant has a built-in system role, the tenant administrator. It holds every permission with scope `tenant` that the installed modules declare. This is evaluated when a check is made and is not stored as grants, so a permission added by an installed or upgraded module reaches administrators without a grant. Its permissions cannot be edited, and it cannot be deleted. It never holds a host permission. It is assigned to users only, never to agents, by a caller who may manage role assignments (in a deployment that takes grants from an external source, only from groups or by the host invitation, see section 2) (and who holds every tenant permission of the installed modules, in practice a tenant administrator, by the rule above, [ADR 0011](../docs/adr/0011-grants-within-the-callers-permissions.md)); the first administrator is assigned when the tenant is created, and the last administrator of a tenant cannot be removed, except by the removal of an assignment from groups (above). It is the only exception to "nothing changes until it is granted": every other role gains a permission only by a grant.
- **Host administrator ([ADR 0011](../docs/adr/0011-grants-within-the-callers-permissions.md), point (b)).** An implementation MAY provide a built-in host-level role, the host administrator, which holds every permission with scope `host` that the installed modules declare, evaluated when a check is made like the tenant administrator. Its permissions cannot be edited and it cannot be deleted, and the deployment cannot be left without an active holder of it. It is given to and taken from host principals by a caller who holds every host permission of the installed modules, by the rule above. The first host principal of a deployment, from its bootstrap setting, holds it without a grant by a caller.
- **Other system roles.** An implementation MAY provide other built-in roles. They are ordinary roles with documented grants, and they obey the same rules.

## 3. Features

A feature is a named capability or limit that can be switched or valued per tenant, for example by edition. Features are declared in the manifest `features` array, with a `valueType` of `boolean`, `integer` or `string` and an optional `default`.

- **Names** follow the same grammar as permissions, starting with the module's PascalCase name.
- **Value.** The value of a feature for a tenant is the tenant's override if one is set, otherwise the manifest `default`, otherwise `false` for `boolean`, `0` for `integer` and the empty string for `string`. Overrides are set by a host principal or by the commercial layer an implementation uses; how is out of scope here.
- **Gating operations.** An operation can declare the extension `x-eolent-feature`, whose value is the name of a `boolean` feature declared in the manifest of the module named by the operation's tag. When the feature is `false` for the tenant, the operation returns `403 Eolent.FeatureDisabled`. Gating by an `integer` or `string` feature is done in the module's own code and is reported with a module code.
- **Tenant context.** Features are evaluated for the resolved tenant. `x-eolent-feature` MUST only be used on `tenantScoped` operations.

## 4. The access endpoint

Clients, including the frontend `usePermission()` hook, learn what the caller may do from one endpoint, owned by the identity module:

`GET /api/v1/me/access`, `operationId` `identityMeAccessGet`, tag `identity`, `x-eolent-tenancy: tenantScoped`, `security: [{ "bearerAuth": [] }]`. It requires no permission: every authenticated caller who has a tenant context may read their own access. A caller with no resolvable tenant, such as a host principal that sends no tenant, gets `400 Eolent.TenantRequired` like any `tenantScoped` operation. `me` is the one singleton resource the API conventions allow, for the current caller.

The response is `200` with:

```json
{
  "tenantId": "0198c4a2-6f1e-7b3a-9c52-3d5e8f1a2b4c",
  "tenantName": "Acme",
  "permissions": ["Identity.Users", "Identity.Users.Create"],
  "features": { "Identity.TwoFactor": true }
}
```

| Property | Description |
|---|---|
| `tenantId` | The resolved tenant |
| `tenantName` | Optional. The tenant's display name, so that an interface can say which tenant the person is working in. Omitted when the implementation does not know a name (a host whose tenant directory has none); a client MUST NOT require it, and an implementation MUST NOT put anything but the tenant's own name there |
| `permissions` | Every permission the caller holds in that tenant, including the permissions of the tenant administrator role, so a client tests membership and needs no hierarchy logic. Sorted, without duplicates |
| `features` | The effective value of every feature declared by the installed modules, by feature name |

The response carries `Cache-Control: private, no-store`. The endpoint is a convenience for the interface and not a security boundary: the server checks permissions again on every operation, and clients MUST NOT treat a permission in this response as authorisation.

A host principal calls the endpoint with a tenant context like any `tenantScoped` operation, and `permissions` then includes the host permissions the principal holds.

## 5. Platform permissions and codes

The tenants module declares the host permission `Tenants.Tenants.Switch`. A host principal needs it to act within a tenant, by header or by host name or through a fixed tenant, as defined by the [tenancy contract](tenancy.md). It is held only by host principals.

The platform codes `Eolent.Forbidden` (`403`, a missing permission) and `Eolent.FeatureDisabled` (`403`, a gated feature that is off) are defined by the [error format profile](error-format.md).

## 6. Conformance

The conformance suite checks, against a running backend, that:

- a caller without the permission declared by an operation's `x-eolent-permission` receives `403 Eolent.Forbidden`, and with it succeeds
- a caller holding a parent permission does not pass the check for a child, and a caller holding only the child does not pass the check for the parent
- the tenant administrator passes the check for every tenant permission that an installed module declares, including one that an upgrade adds afterwards, and a role created by an administrator does not pass the check for a permission added by an upgrade until it is granted
- a group grant in the interface creates one grant per permission below the group, at any depth, that exists at that time, and none for a permission whose scope does not suit the role (a host permission in a group is skipped for a tenant role)
- the tenant administrator role cannot be assigned to an agent, and the last administrator of a tenant cannot be removed
- where the implementation claims assignments from groups: a token with a mapped group gives the role, a later token whose `groups` claim no longer has it removes the role, also from the last administrator, a token without the `groups` claim removes nothing, a tenant principal's token never gives a host role, and an assignment made by hand is not changed
- where the implementation claims grants from an external source: the operations that change roles, grants or role assignments answer `409 Eolent.ExternallyManaged`, and a permission taken away in the source stops passing checks within 60 seconds
- an agent acting for a tenant administrator passes only the checks for permissions that were explicitly granted to the agent
- a permission added to a group after a group grant is not held by the role that received the group grant, until it is granted; grants made earlier are unchanged
- permissions granted in tenant A do not apply in tenant B for the same user
- removing a permission from a role stops the user passing checks within 60 seconds, without a new token
- a request that fails authentication returns `401` before any permission or feature check, and a caller without the permission gets `403 Eolent.Forbidden` rather than `Eolent.FeatureDisabled` when both would fail
- an operation with `x-eolent-feature` returns `403 Eolent.FeatureDisabled` when the tenant's feature is `false`, and succeeds when it is `true`
- every `x-eolent-feature` value names a `boolean` feature declared by the module named by the operation's tag, and appears only on `tenantScoped` operations
- `GET /api/v1/me/access` returns the caller's own tenant (and its name, when the implementation knows one), an expanded and sorted `permissions` list, and `features` for every installed module, with `Cache-Control: private, no-store`
- every permission in `permissions` is declared in some installed module's manifest, and the `parent` chains in the manifests have no cycles
- an agent acting for a user cannot pass a check the user could not pass
- a host principal without `Tenants.Tenants.Switch` cannot act within a tenant
- a caller who may grant but does not hold a permission cannot grant it: the grant returns `403 Eolent.PermissionNotHeld` with an item for that permission, and no permission of the same request is granted, while the same caller can grant a permission that they hold
- a caller who may assign roles but does not hold every permission of a role cannot assign it, to another user or to themselves, and cannot create or invite a user with that role; the response is `403 Eolent.PermissionNotHeld`, and the same caller can assign a role whose permissions they all hold
- assigning the tenant administrator role needs a caller who holds every tenant permission of the installed modules (in practice a tenant administrator), and taking it from a user needs the same; a caller who holds the three permissions `Identity.Roles.Create`, `Identity.Roles.Grant` and `Identity.Users.AssignRoles` but no business permission cannot reach any business permission by creating a role, granting and assigning
- an agent cannot grant or assign what the user it acts for does not hold, nor what it was not granted itself
- the first administrator of a new tenant holds the administrator role without a grant by any tenant caller
- a host principal that may manage host-level roles but does not hold a host permission cannot grant it to a host-level role, and cannot give a host-level role that has more permissions than it holds to itself or to another host principal: the response is `403 Eolent.PermissionNotHeld` and nothing changes; an implementation with a built-in host administrator role refuses to give or take it for a caller who does not hold every host permission
- adding a host permission such as `Tenants.Tenants.Switch` to a tenant role is refused with `400 Eolent.Validation`, and no tenant principal, including a tenant administrator, passes a check for it
