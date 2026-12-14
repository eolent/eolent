# ADR 0017: Single-tenant and multi-tenant deployments, and bound-tenant entities

- **Status:** Accepted
- **Date:** 2026-12-07
- **Amends:** [ADR 0006](0006-tenant-isolation-modes.md) (tenant isolation modes)

## Context

The [tenancy contract](../../spec/tenancy.md) assumes that every deployment can hold many tenants. Most installations that are not a SaaS product hold one company's data, and for them tenancy is a cost without a use:

- every person's access token must carry a `tenant_id` claim ([token contract](../../spec/tokens.md)), also in a deployment that holds one tenant, so the identity provider needs a claim mapping, and the tenant id in that mapping must equal the id the application created;
- the platform has two kinds of callers, host principals (operators of the deployment) and tenant principals (users of a tenant), with separate roles and permissions, and the tenants module with its own operations is installed even when there will never be a second tenant;
- the fixed tenant (a former step 4 of tenant resolution) only removed `Eolent.TenantRequired` for host principals and unauthenticated requests. It removed none of the above.

A second need comes from applications built over an **existing database** whose tables another application keeps writing to. Those tables have no tenant column, and adding one is not an option: the other application's inserts would never set it. Declaring such an entity with `tenancy` `none` does not work either. An operation must have the tenancy of the entity it names (the manifest checks), and a `none` operation that is not public is for host principals (contract section 3). The screens over such tables would then be host-operator screens, but they are for the company's ordinary users, and host operators and ordinary users must never be mixed.

## Decision

### 1. Two deployment modes: `single` and `multi`

A deployment declares its tenancy mode, `single` or `multi`. The mode is chosen per deployment, like the isolation mode of ADR 0006, and is not a request property.

- **`multi`** is today's contract, unchanged: tenants are resolved from the token, the `X-Eolent-Tenant` header and the host name; host principals and tenant principals are separate; the tenants module manages tenants.
- **`single`** has exactly one tenant, the **built-in tenant**, whose id is a UUID chosen when the application is created and stored in its configuration. It is never the nil UUID, so that the data keeps a real tenant id if the deployment later becomes multi-tenant.
  - Every request and every background job, event handler and migration runs in the built-in tenant. There is no tenant resolution: `X-Eolent-Tenant` and the host name are ignored, and `Eolent.TenantRequired`, `Eolent.TenantNotFound`, `Eolent.TenantMismatch` and `Eolent.TenantSuspended` do not occur.
  - A token MAY omit `tenant_id`. A token whose `tenant_id` names any other tenant is refused with `401 Eolent.Unauthenticated`.
  - There are **no host principals**. Every authenticated caller is a principal of the built-in tenant; the people who run the application are its tenant administrators. Operations that only a host principal may call are not offered (they are not mapped and are absent from the OpenAPI description), the tenants module is not installed, and host permissions are not used.
  - The first tenant administrator comes from the deployment's bootstrap setting and is exempt from the grantor rule, as the first administrator of a tenant created by a host operator is ([ADR 0011](0011-grants-within-the-callers-permissions.md)).
  - Data isolation (contract section 4) is unchanged: tenant-scoped entities keep their tenant column, filled with the built-in tenant. A local installation does not see it in the API, and the same module code and schema run in both modes.
- **Single replaces the fixed tenant.** Step 4 of tenant resolution (the fixed tenant) was deprecated by this decision and **has been removed** from the contract, the conformance suite and both implementations (plan [remove the fixed tenant](../plans/remove-fixed-tenant.md), 2026-12). A deployment that still sets the option stops at start-up with an error that names the single mode.
- **From single to multi.** A deployment can change from `single` to `multi`: the built-in tenant becomes an ordinary tenant with the same id and all its data, and the tenants module is installed. The change from `multi` to `single` is not supported. Each implementation documents the procedure and tests it.
- **Default.** A new application is created in `single` mode; `multi` is an option of the application template. The template is renamed accordingly by each implementation, since it is no longer a SaaS-only starting point.
- **Clients learn the mode** from the access endpoint ([permission contract](../../spec/permissions.md) section 4), which gains a `tenancy` property (`single` or `multi`), so that the same web build hides tenant pickers and host screens in a single-tenant deployment.

### 2. Bound-tenant entities

The manifest's entity `tenancy` gains a third value, **`boundTenant`**: every row of the entity belongs to one tenant, the entity's **bound tenant**, which the deployment names in its configuration. The table has no tenant column.

- **Operations** that name a `boundTenant` entity are `tenantScoped`: they are called by tenant principals with tenant permissions, the tenant administrator holds those permissions, and features may gate them. The manifest checks accept `tenantScoped` operations for a `boundTenant` entity, and no other value.
- **Isolation.** Every read, update and delete of a bound-tenant entity is allowed only when the current tenant is the bound tenant; in any other tenant the entity has no rows. So a request in another tenant gets an empty list and, for an identifier, the same answer as for one that does not exist, and a reference from another tenant's data is an unknown value, exactly as contract section 4 requires for tenant-scoped data. A create is allowed only in the bound tenant: in any other tenant its permission passes no check, the tenant administrator's included, so the create is refused with `403 Eolent.Forbidden` like any missing permission, so no other tenant can write rows that the bound tenant would see. Access with no tenant context is an error, as for tenant-scoped data. Inserts record no tenant.
- **Uniqueness** rules of the table hold within the bound tenant, which is the only tenant that has rows.
- **Host principals** act within the bound tenant only as within any tenant: with the tenant-switching permission, audited as a tenant switch. They never see bound-tenant data through `none` operations.
- **Events and audit entries** about a bound-tenant entity carry the bound tenant as their tenant id.
- **Which tenant.** The deployment configures the bound tenant per module. When a module has no setting, the built-in tenant of a `single` deployment is used. A `multi` deployment must configure it. An application whose modules declare `boundTenant` entities and whose bound tenant cannot be determined does not start, and it is not ready while the bound tenant does not exist.
- **Limits.** A bound-tenant entity belongs to one tenant for good. Changing it to `tenantScoped` needs a tenant column filled with the bound tenant, and every other writer of the table must then set it; that is a data migration, not covered here.

### 3. Effect on ADR 0006

The isolation modes (`shared`, `schema`, `database`) describe how tenant-scoped data is kept apart and are unchanged; a `single` deployment uses `shared`. Bound-tenant entities are isolated by the comparison of the current tenant with the bound tenant, in every isolation mode.

## Consequences

- Specification: the tenancy contract gains the deployment modes (section 2a), the bound-tenant isolation rule (section 4) and the removal of the fixed tenant (first deprecated, then removed); the token contract allows a token without `tenant_id` in `single`; the permission contract states that `single` has no host principals and adds `tenancy` to the access endpoint; the event envelope and the audit log contract carry the bound tenant; the manifest schema adds `boundTenant`. These changes are part of the draft `0.1` contracts. The manifest stays at its current version, `0.2`: `boundTenant` is an added enum value. The drafts allow these changes before the first release.
- The conformance suite gains a `deployment.tenancy` fixture property, a single-mode category (which replaced the fixed-tenant category) and bound-tenant checks. The tests follow in a separate change; until then these rules are not measured.
- Implementations: a mode switch in tenant resolution, an identity module that works without the tenants module, sign-in for tokens without `tenant_id`, the bound-tenant filter and its start-up check, the template default, and a web kit that reads the mode. Modules whose entities are `tenantScoped` need no change.
- Existing multi-tenant deployments are not affected, except that the fixed tenant is gone.
- An application over an existing database can give its users screens over that database's tables without a tenant column and without host operators, in either mode.

## Alternatives considered

- **Document a one-tenant profile only** (a template with the fixed tenant set). Rejected: the `tenant_id` claim, host principals and the tenants module stay, and they are the actual cost.
- **Take tenancy out of the kernel completely**, with no tenant column in `single` mode. Rejected: every module would need two schemas, and turning a deployment multi-tenant would need a data migration of every table. A tenant column that nobody sees costs less.
- **`tenancy` `none` for tables of an existing database**, with a rule that lets `tenantScoped` operations use them in a one-tenant deployment. Rejected: it blurs what `none` means (host-level data) and does not work in a multi-tenant deployment.
- **A tenant column in the tables of an existing database**, with the tenant as its default. Rejected: the other application that writes to them would never set it correctly.
- **Keep the fixed tenant next to `single`.** Rejected: two ways to say "one tenant" would confuse users and agents.
