# Tenancy contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines what a tenant is, how a request is bound to one, how tenant data is kept apart, and what happens when a tenant cannot be determined. It is independent of how an implementation stores the data; storage choices are in [ADR 0006](../docs/adr/0006-tenant-isolation-modes.md). It builds on the [API conventions](api-conventions.md) (`x-eolent-tenancy`) and the [error format profile](error-format.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Tenants

A tenant is an isolated customer space inside one deployment. A tenant has:

| Property | Description |
|---|---|
| `id` | Immutable UUID, never reused. This is the identifier used in tokens, headers, events and audit entries |
| `slug` | Unique DNS label (lowercase letters, digits and hyphens, 3 to 63 characters, not starting or ending with a hyphen). Used to select a tenant by host name. It can be changed by a host administrator |
| `name` | Display name |
| `status` | `active` or `suspended`. Host principals with the switching permission can still act within a suspended tenant, so it can be reactivated. A suspended tenant keeps its data but its users cannot use tenant-scoped operations |

The tenants module owns tenant management. There is also a **host** level above all tenants, for operators of the deployment. A caller is either a tenant principal (bound to one tenant) or a host principal (bound to none). A `single` deployment (section 2a) has one tenant and no host principals.

## 2. Tenant resolution

The host permission that allows switching tenants is `Tenants.Tenants.Switch`, defined by the [permission contract](permissions.md). It is referred to below as the tenant-switching permission.

The tenant of a request is resolved in this order. Each step that applies yields a tenant; a host name label is first looked up by `slug` to find the tenant `id`. The first step that yields a tenant decides, and later steps are only used to detect conflicts by comparing tenant ids.

1. **Token claim.** An authenticated tenant principal carries the claim `tenant_id` in its access token, whose value is the tenant `id`. This is authoritative.
2. **Header.** `X-Eolent-Tenant`, whose value is a tenant `id`. The format check runs first, before the permission check and the tenant lookup. A value that is not a UUID returns `400 Eolent.Validation` with an `Eolent.Validation.Invalid` item for the parameter `X-Eolent-Tenant`; a slug is not accepted here. A tenant principal MAY send it, but it MUST equal the token claim. A host principal MAY send it to act within that tenant, if it holds the host permission that allows switching tenants (defined by the permission contract); a host principal that sends it without that permission gets `403 Eolent.Forbidden`. The same permission gates host-name resolution for host principals: a host principal calling a tenant's host name without it gets `403 Eolent.Forbidden`, whether or not that tenant exists. The permission is checked before the tenant is looked up, so a host principal without it gets `403` whether or not the named tenant exists. An unauthenticated request MAY send it for any public operation, `tenantScoped` or `none`, and it is resolved and checked the same way for both.
3. **Host name.** The first label of the request host, when the deployment has a base domain configured and the host is `<label>.<base domain>`. Labels the deployment lists as reserved (for example `api` or `www`) are ignored and do not take part in resolution. Any other label is looked up as a tenant `slug`; one that matches no tenant is `Eolent.TenantNotFound`, except when the request carries a tenant principal's token: then a label that differs from the token's tenant, including one that matches no tenant, is `Eolent.TenantMismatch`. This is how unauthenticated tenant-scoped operations (for example a tenant's sign-in) find their tenant.
4. **Fixed tenant (deprecated).** Deprecated by [ADR 0017](../docs/adr/0017-single-and-multi-tenant-deployments.md): a deployment with one tenant uses the `single` mode (section 2a) instead. Implementations keep this step until they support `single`; it is then removed. A deployment that has exactly one tenant MAY configure it as the fixed tenant. It is used only when steps 1 to 3 yield no tenant, that is, for unauthenticated requests and host principals (a tenant principal always has a token claim), so in such a deployment `Eolent.TenantRequired` never occurs. A host principal is bound to the fixed tenant only if it holds the tenant-switching permission, the same gate as steps 2 and 3; without it the request gets `403 Eolent.Forbidden`. It is never compared with steps 1 to 3, so a token claim, header or host label for another tenant is handled by the rules above and not by this step. A deployment with more than one tenant MUST NOT configure a fixed tenant.

If more than one of these identifies a tenant and they identify different tenants, the request is rejected with `Eolent.TenantMismatch` (section 5). A request is never resolved by guessing or from request bodies or query parameters.

A deployment with a single tenant still has a tenant; without a fixed tenant it is resolved by steps 1 to 3 like any other.

## 2a. Deployment modes

A deployment declares its tenancy mode, `single` or `multi` ([ADR 0017](../docs/adr/0017-single-and-multi-tenant-deployments.md)). The mode is a property of the deployment, never of a request.

- **`multi`**: sections 1 to 6 apply as written.
- **`single`**: the deployment has exactly one tenant, the **built-in tenant**, whose `id` is a UUID chosen when the application is created and kept in its configuration; it MUST NOT be the nil UUID. Then:
  - every request, and all code that runs without a request, runs in the built-in tenant. Section 2 does not apply: `X-Eolent-Tenant` and the host name are ignored, and `Eolent.TenantRequired`, `Eolent.TenantNotFound`, `Eolent.TenantMismatch` and `Eolent.TenantSuspended` are never returned;
  - an access token MAY omit `tenant_id`; a token whose `tenant_id` names another tenant is refused with `401 Eolent.Unauthenticated` ([token contract](tokens.md));
  - the 401 applies to operations that need a caller. On an operation that needs no authentication, only the `tenant_id` check is skipped: a token whose `tenant_id` names another tenant is ignored and the request is served as an anonymous one. Signature, `exp`, `iss`, `aud` and malformed-claim checks ([token contract](tokens.md)) still refuse such a token with `401`;
  - there are no host principals: every authenticated caller is a tenant principal of the built-in tenant. Operations that only a host principal may call are not offered (not served and absent from the OpenAPI description), and the tenants module is not installed;
  - data isolation (section 4) is unchanged: tenant-scoped rows record the built-in tenant.
  - the built-in tenant is always `active` and cannot be suspended: there is no host principal and no tenants module that could reactivate it.
- **From `single` to `multi`.** A deployment MAY change from `single` to `multi`; the built-in tenant then becomes an ordinary tenant with the same `id` and all its data. The change from `multi` to `single` is not defined.

A client learns the mode from the access endpoint ([permission contract](permissions.md) section 4).

## 3. Operations and tenant context

Every operation declares `x-eolent-tenancy` ([API conventions](api-conventions.md)).

- `tenantScoped` operations require a resolved, active tenant. Without one the request fails (section 5).
- `none` operations do not use a tenant. Tenant resolution still runs and its errors (section 5) still apply: a header or host label that names a nonexistent tenant still returns `404 Eolent.TenantNotFound` for an unauthenticated request or a host principal that holds the tenant-switching permission (a host principal without it gets `403 Eolent.Forbidden` first, whether or not the tenant exists), and a mismatch still returns `403 Eolent.TenantMismatch`. Only the absence of any tenant signal is not an error, so `Eolent.TenantRequired` never applies to them. The operation MUST NOT read or write tenant-scoped data, and a resolved tenant does not change its behaviour. In particular a suspended tenant does not block a `none` operation: `Eolent.TenantSuspended` applies only to `tenantScoped` operations. Operations of this kind that are not public require a host principal or an explicitly stated permission.
- A host principal with no tenant context calling a `tenantScoped` operation gets `Eolent.TenantRequired`. There is no "all tenants" mode in the API.

## 4. Data isolation

For every entity whose manifest `tenancy` is `tenantScoped`:

- every row belongs to exactly one tenant, recorded at creation from the current tenant context and immutable afterwards
- every read, update and delete is confined to the current tenant, whichever isolation mode the implementation uses
- a request for an identifier that exists only in another tenant is indistinguishable from a request for an identifier that does not exist ([error format](error-format.md), section 6)
- a request that refers to another tenant's entity by identifier in a body (for example a foreign key) is treated as referring to an entity that does not exist, and returns `400 Eolent.Validation` with an `Eolent.Validation.UnknownValue` item
- uniqueness rules (for example unique email) apply within a tenant unless the entity declares otherwise
- tenant-scoped data MUST NOT appear in the host's own listings, caches or search indexes without the tenant being part of the key

**Fail closed.** Code that runs without a request (background jobs, event handlers, migrations) has no ambient tenant. It MUST set the tenant context explicitly before touching tenant-scoped data. Access to tenant-scoped data with no tenant context is an error, never a query across all tenants. In 0.1 there is no cross-tenant exception: operations that must work across tenants, such as host administration, use only data that is not tenant-scoped or loop over tenants, setting the context for each.

Events and audit entries carry the `tenantId` of the tenant they concern, as defined by the [audit log contract](audit.md) and the [event envelope](events.md).

**Bound-tenant entities.** An entity whose manifest `tenancy` is `boundTenant` has no tenant column: all its rows belong to one tenant, its **bound tenant**, which the deployment configures per module ([ADR 0017](../docs/adr/0017-single-and-multi-tenant-deployments.md)). Its operations are `tenantScoped`. Every rule of this section holds for it as if each row recorded the bound tenant:

- every read, update and delete is allowed only when the current tenant is the bound tenant; in any other tenant the entity has no rows, so lists are empty, an identifier is indistinguishable from one that does not exist, and a reference to it from a body is an `Eolent.Validation.UnknownValue`
- a create is allowed only when the current tenant is the bound tenant: in any other tenant the create operation's permission passes no check, also for a tenant administrator, so the create is refused with `403 Eolent.Forbidden` like any missing permission ([permission contract](permissions.md) section 2) and no row is ever written from another tenant
- uniqueness rules of the entity hold within the bound tenant, the only tenant that has rows
- access with no tenant context is an error, never a query
- a module with no configured bound tenant uses the built-in tenant in a `single` deployment; in a `multi` deployment the bound tenant MUST be configured. A deployment whose bound tenant cannot be determined MUST NOT start, and MUST NOT report itself ready while the bound tenant does not exist
- events and audit entries about it carry the bound tenant
- a host principal acts within the bound tenant only as within any tenant, through the tenant-switching permission (section 2, step 2); `none` operations never read or write bound-tenant data (section 3)

## 5. Errors

| Condition | Status | Code |
|---|---|---|
| A `tenantScoped` operation, and no tenant can be resolved | `400` | `Eolent.TenantRequired` |
| A tenant is identified by header or host name but does not exist, for an unauthenticated request or a host principal that holds the tenant-switching permission | `404` | `Eolent.TenantNotFound` |
| The token claim, header and host name identify different tenants, or a tenant principal's header or host label names any tenant other than their own, existing or not | `403` | `Eolent.TenantMismatch` |
| The resolved tenant is suspended, for a `tenantScoped` operation and a tenant principal or an unauthenticated request | `403` | `Eolent.TenantSuspended` |
| A host principal sends `X-Eolent-Tenant` without the permission to switch tenants | `403` | `Eolent.Forbidden` |
| The token claim names a tenant that does not exist | `401` | `Eolent.Unauthenticated` |

A tenant principal who sends an `X-Eolent-Tenant` value that differs from their own tenant receives `Eolent.TenantMismatch`, whether or not the other tenant exists. This keeps one tenant's users from probing which other tenants exist through their authenticated session. `Eolent.TenantNotFound` applies to unauthenticated requests and to host principals. For unauthenticated requests this does let anyone test whether a slug exists, which is accepted: slugs are public because they appear in host names. Tenant ids are unguessable UUIDs. This contract therefore gives no guarantee that tenant existence is secret from anonymous callers.

## 6. Conformance

The conformance suite creates at least two tenants with users and data, then checks that:

- tenant A's token cannot read, list, update or delete tenant B's entities, and each attempt returns the same response as a nonexistent identifier
- list responses for tenant A never contain tenant B's items, including under `q`, `filter` and `sort`
- creating an entity binds it to the caller's tenant, and a body that names another tenant's entity as a reference is rejected as above
- a token with `tenant_id` A and `X-Eolent-Tenant` B returns `403 Eolent.TenantMismatch`, whether or not tenant B exists
- an unauthenticated request to a public `tenantScoped` operation resolves the tenant from the header or host name, and an unknown tenant returns `404 Eolent.TenantNotFound`
- a `tenantScoped` operation with no resolvable tenant returns `400 Eolent.TenantRequired`
- a host principal without a tenant context calling a `tenantScoped` operation returns `400 Eolent.TenantRequired`
- a host principal sending `X-Eolent-Tenant`, or calling a tenant's host name, without the tenant-switching permission receives `403 Eolent.Forbidden` even when the named tenant does not exist, and with it acts within that tenant
- a deployment with a fixed tenant resolves requests with no tenant signal to it for unauthenticated requests and for host principals that hold the tenant-switching permission (a host principal without it receives `403 Eolent.Forbidden`), and still rejects a header naming another tenant with the errors above
- a suspended tenant does not change the result of a `none` operation, its users, and unauthenticated requests naming it, receive `403 Eolent.TenantSuspended` on `tenantScoped` operations, and a host principal with the switching permission can still act within it, for example to reactivate it
- an `X-Eolent-Tenant` value that is not a UUID returns `400 Eolent.Validation`
- a `none` operation succeeds with no tenant, returns the same result whichever valid tenant is resolved, returns no tenant-scoped data, and still returns `403 Eolent.TenantMismatch` for a tenant principal whose header names another tenant
- the same checks pass in every isolation mode the implementation claims to support
- in a `single` deployment: a token without `tenant_id` acts in the built-in tenant, a token with another `tenant_id` is refused with `401` on an operation that needs a caller (and served as anonymous on one that needs no authentication), an `X-Eolent-Tenant` header naming another tenant changes nothing, and no host-only operation is served
- for a bound-tenant entity in a deployment with two tenants: the other tenant's list is empty, its get, update and delete by identifier answer as for an identifier that does not exist, its create is refused with `403 Eolent.Forbidden` and writes no row, and a reference from its data is refused with `Eolent.Validation.UnknownValue`
