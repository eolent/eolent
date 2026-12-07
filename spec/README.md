# Eolent specification

> **Status:** draft `0.1`. Everything here can change until the first release.

The specification is the language-neutral contract that every Eolent implementation follows and that the frontend kit consumes. It is checked by the conformance suite in [conformance/](conformance/README.md).

## Contents

| Path | Description |
|---|---|
| [module.schema.json](module.schema.json) | JSON Schema (2020-12) for the module manifest |
| [api-conventions.md](api-conventions.md) | OpenAPI profile: paths, naming, pagination, filtering, concurrency, permission annotations |
| [error-format.md](error-format.md) | Error responses: RFC 9457 problem details, status codes, error code registry, validation errors |
| [tenancy.md](tenancy.md) | Tenants, tenant resolution, data isolation rules, tenancy errors |
| [permissions.md](permissions.md) | Permissions (exact match), grants (also from groups or an external source), the tenant administrator role, features, the access endpoint for the frontend |
| [tokens.md](tokens.md) | Access tokens: bearer only, the claims and their default names, the `groups` claim and its lifetime |
| [audit.md](audit.md) | Audit entries: actor, tenant, change set, agent-for-user fields, reading the log |
| [localization.md](localization.md) | Localization files (ICU MessageFormat in JSON), culture fallback, frontend resources, `llms.txt` |
| [settings.md](settings.md) | Settings: declaration and resolution, and secret settings (encrypted, write-only through the API, never recorded) |
| [events.md](events.md) | Event envelope: a CloudEvents 1.0 profile with tenant, trace and actor context and delivery rules |
| [tooling/tools.v1.json](tooling/tools.v1.json) | The 12 tools of the development-time MCP server `eolent mcp`: names, input schemas and annotations that every stack's server must match (descriptions are per stack) ([tooling/README.md](tooling/README.md)) |
| [examples/](examples/) | Example manifests; each must validate against the schema |
| [conformance/](conformance/README.md) | Layout and categories of the black-box conformance tests |

## The module manifest

Every module ships a manifest that declares what it provides, so tools and agents can introspect a system without reading code:

- identity (`name`, `version`, `displayName`, `description`) and `dependencies`
- `permissions`, `features` and `settings`
- `entities`, with tenancy, soft-delete, auditing behaviour (`auditing`, `auditReads`) and `sensitiveProperties`
- `operations`: each API operation with the permission, feature and entity it uses. It is to be generated from the code by the build, not written by hand, and checked against the OpenAPI description once the consistency check lands (D11); until then it is not verified ([ADR 0007](../docs/adr/0007-manifest-0-2.md))
- `agentTools`: the operations the module opts in to expose to AI agents, each with a risk class and an approval flag
- `errors`: the error codes the module defines
- `permissions` can be marked `scope: host`
- `events` the module publishes or subscribes to
- `ui`: routes and menu items, each tied to a permission
- `localization` resources

## Versioning and changes

The manifest carries a `manifestVersion`. While the specification is a draft (`0.x`), breaking changes are allowed but must be recorded in the changelog below and, for significant ones, in an ADR in [`docs/adr/`](../docs/adr/).

### Changelog

- **0.1** (manifest) Initial draft of the module manifest schema.
- **0.1** (API conventions) Added the API conventions profile (draft).
- **0.1** (error format) Added the error format profile (draft).
- **0.1** (tenancy) Added the tenancy contract (draft) and the platform codes `Eolent.TenantRequired`, `Eolent.TenantNotFound`, `Eolent.TenantMismatch` and `Eolent.TenantSuspended` to the error format profile.
- **0.1** (permissions) Added the permission and feature contract (draft), the extension `x-eolent-feature`, the platform code `Eolent.FeatureDisabled` and the host permission `Tenants.Tenants.Switch`.
- **0.1** (API conventions) Filter and sort property names may be dotted paths to nested properties.
- **0.1** (audit) Added the audit log contract (draft) and the permission `Audit.AuditLogs.Read`, which the audit module declares in its manifest.
- **0.1** (events) Added the event envelope profile (draft), a CloudEvents 1.0 profile.
- **0.1** (manifest) Added the `entity` property of manifest events, which names the entity an event is about; it is required for events with direction `publishes`. This is a breaking change to the draft manifest `0.1`, which allows breaking changes until the first release; no example outside this repository is affected.
- **0.2** (manifest) Manifest `0.2`, see [ADR 0007](../docs/adr/0007-manifest-0-2.md): added `operations`, `agentTools`, `errors`, `permissions[].scope` and `entities[].sensitiveProperties`; `manifestVersion` is now `0.2`. `0.1` manifests are not valid under `0.2`. Added the example `tenants.module.json`, and cross-reference checks to the validation of manifests.
- **0.1** (localization) Added the localization contract (draft): message files in ICU MessageFormat, keys, culture fallback, the frontend resources operation `localizationResourcesGet` and the `llms.txt` convention. Resource file names in the manifest must be `<culture>.json`, and `localization.defaultCulture` is required when `localization` is present. This is a breaking change to draft manifest `0.2`, which is not bumped because no release exists: a `0.2` manifest with `localization` must add `defaultCulture` and name its resource files `<culture>.json`. Added the example resource files and checks in the validation of manifests, and the root `llms.txt`.
- **0.1** (permissions contract, draft) Permission checks are exact match: a parent no longer implies its children, and the hierarchy only groups permissions. Added the built-in tenant administrator role, which holds every tenant permission of the installed modules. The rule that the ancestors of a host permission are host permissions is removed. This changes the draft permission contract of 0.1, which is not released, so no grant migration is needed; the reason is that a permission added in an upgrade must not widen anyone's access silently.
- **0.2** (manifest, operations) `operations` is to be generated by the build and checked against the OpenAPI description (D11), not hand-written; the examples here are illustrative. See [ADR 0007](../docs/adr/0007-manifest-0-2.md) for the rule and its rationale. Only the description text of `operations` in `module.schema.json` changed.
- **0.1** (audit) Denied attempts are now audited (MUST): permission and feature denials and refused tenant switches, with a per-actor rate limit and the `suppressed` property. Added entry kind `read` and the optional entity property `auditReads` (read auditing, optional to implement, off by default). This changes what implementers must write: denied attempts and refused switches become MUST (they were not recorded in the earlier text), so an implementation that wrote only successful changes no longer conforms.
- **0.1** (audit) Audit is asynchronous through events: the audit event of a change is recorded with the change through the outbox, and the audit module writes the entry later, idempotently by event id. Added the events `audit.entry.recorded` and `audit.host-entry.recorded` (published by the platform for the audit module), the schema `audit-entry.schema.json` and the example `audit.module.json`. A host tenant switch now fails with `503 Eolent.Unavailable` when its audit event cannot be durably recorded: a new coupling between host requests and the event store. A decision recorded in the strategy repository (issue 4, AU2).
- **0.2** (manifest, agent tools) `agentTools[].requiresApproval` must be `true` for `medium` and `high` risk (it was only required for `high`), after the agent posture of [ADR 0008](../docs/adr/0008-agent-posture.md). This is a breaking change to draft manifest `0.2`: a medium risk tool without `requiresApproval: true` no longer validates, and no release exists yet. The posture: agents act for a user, medium and high risk tools need approval, untrusted input is data only.
- **0.1** (localization) The setting `Localization.DefaultCulture` and the operation `localizationResourcesGet` belong to the platform module `localization`, with an example manifest, so the module-prefix rule of [ADR 0004](../docs/adr/0004-naming-and-versioning-conventions.md) holds without an exception.
- **0.1** (permissions contract, draft) A grantor gives only what they hold: an operation that grants permissions to a role or assigns a role to a user succeeds only if the caller holds every permission involved (assigning the tenant administrator role needs a caller who holds every tenant permission of the installed modules, in practice a tenant administrator), and refuses with the new platform code `Eolent.PermissionNotHeld` (`403`); the first administrator of a tenant and the host operation that invites one are exempt. See [ADR 0011](../docs/adr/0011-grants-within-the-callers-permissions.md), accepted 2026-12-01. This is a breaking change to the draft contract, which allows it until the first release.
- **0.1** (permissions contract, draft) Host-level roles are managed by the identity module (it was the tenants module) and the rule that a grantor gives only what they hold covers them; an implementation MAY provide a built-in host administrator role, and the first host principal of a deployment from its bootstrap setting is exempt; the "holds" definition and a conformance case have the host case. See [ADR 0011](../docs/adr/0011-grants-within-the-callers-permissions.md), accepted 2026-12-01, and [eolent/eolent#62](https://github.com/eolent/eolent/issues/62).
- **0.1** (token contract, permissions contract, draft) Added the token contract ([tokens.md](tokens.md)): bearer tokens are the only credential, the claims and their default names, the optional `groups` claim and its lifetime guidance. The permission contract gains two optional mechanisms: assignments from groups (reconciled whenever a token's groups differ, a system change exempt from the grantor rule, a removal applied even to the last administrator and reported to host operators) and grants from an external source (administrators still from the identity module, `503` when the source cannot be asked, role-changing operations answer the new platform code `Eolent.ExternallyManaged`, `409`). See [ADR 0016](../docs/adr/0016-company-sign-in-and-permission-services.md).
- **0.1** (tenancy, token, permission and event contracts, draft; the manifest stays at `0.2`, `boundTenant` is an added enum value) Deployments are `single` or `multi` ([ADR 0017](../docs/adr/0017-single-and-multi-tenant-deployments.md)): a `single` deployment has one built-in tenant, no tenant resolution, no host principals, and accepts tokens without `tenant_id`; the fixed tenant is deprecated; the access endpoint gains `tenancy`. The manifest's entity `tenancy` gains `boundTenant`: tenant data without a tenant column, all of it in the one tenant the deployment configures for the module, with `tenantScoped` operations, and a create only in the bound tenant; the manifest checks accept that pairing. Not a breaking change for existing manifests or multi-tenant deployments.
- **0.1** (API conventions, draft) Resources of imported entities, mapped onto tables of an existing database, MAY omit `createdAt` and `updatedAt` when no column of the table is mapped to them, and then do not declare them in the OpenAPI description ([ADR 0018](../docs/adr/0018-imported-entities.md)). Classification: an added option for servers, which changes no existing resource, with a breaking impact on clients that read resources of imported entities: clients MUST NOT assume `createdAt` and `updatedAt` on a resource whose OpenAPI description does not declare them (section 4 of the API conventions), and `x-eolent-sortable` and `x-eolent-filterable` name only properties the resource has. The conformance suite has no presence check for these properties, so no exception is needed there.
- **0.1** (tenancy, draft) Two clarifications of [ADR 0017](../docs/adr/0017-single-and-multi-tenant-deployments.md): the built-in tenant of a `single` deployment is always active and cannot be suspended, since no host principal or tenants module could reactivate it; and a host principal reaches a bound-tenant entity only through the tenant-switching permission, never through `none` operations. No behaviour changes.
- **tools.v1** (MCP tools contract) Added `tooling/tools.v1.json`, the tools contract of the development-time MCP server `eolent mcp`, moved unchanged from `eolent-dotnet` (`tests/Eolent.Cli.Tests/approved/tools.v1.json`) so that the .NET and Kotlin servers check against one file ([tooling/README.md](tooling/README.md)). Not a change of the contract itself.
- **tools.v1** (MCP tools contract) Descriptions only, not binding: the .NET server's web tools (`add_web_project`, `sync_web_client`, the `web` and `ui` inputs, a field's `reference`) now say that they run `@eolent/web` and need Node.js 22.18 or later, as eolent-dotnet delegates its web commands to it (its plan `docs/plans/web-delegation.md`). Names, input schemas and annotations are unchanged.
- **0.1** (settings, audit, draft; the manifest stays at `0.2`, `secret` is an added enum value) Added the settings contract ([settings.md](settings.md)) and the setting type `secret` ([ADR 0020](../docs/adr/0020-secret-settings.md)): encrypted by the application with a key ring, never returned by an API operation (a read gives `isSet` and `updatedAt`), never in logs, traces, events or errors. A secret setting has scope `global` or `tenant` and no `default`, which the schema enforces. The audit contract records every change of a secret setting with `redacted` `true`, whatever its name. Not a breaking change.
