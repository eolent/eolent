---
id: ADR-0006
rules:
  - id: ADR-0006-R1
    severity: error
    appliesTo: ['src/*/Eolent.*.{Domain,Application,Contracts,Infrastructure,Api}/**/*.cs']
    text: In shared mode, raw SQL in a module must include the tenant condition itself, because the framework cannot filter it for the module.
  - id: ADR-0006-R2
    severity: warning
    appliesTo: ['src/*/Eolent.*.{Domain,Application,Contracts,Infrastructure,Api}/**/*.cs']
    text: Tenant-aware caches, search indexes, file storage paths and job queues must key on the tenant id.
---
# ADR 0006: Tenant isolation modes

- **Status:** Accepted
- **Date:** 2026-11-19
- **Amended:** 2026-12-07 by [ADR 0017](0017-single-and-multi-tenant-deployments.md): deployments are `single` or `multi`, and bound-tenant entities are isolated by comparing the current tenant with the bound tenant, in every isolation mode
- **Amended:** 2026-12-01, context: the tier 1 databases named here are those of `eolent-dotnet`; tiers are per implementation ([ADR 0014](0014-kotlin-spring-implementation.md))

## Context

The [tenancy contract](../../spec/tenancy.md) defines what a tenant is and how requests are bound to one, independently of storage. Implementations still have to choose how tenant data is kept apart in the database. There are three common modes, and PostgreSQL and SQL Server (the tier 1 databases of `eolent-dotnet`; tiers are per implementation since [ADR 0014](0014-kotlin-spring-implementation.md), see [ADR 0005](0005-technology-choices-and-dependency-policy.md) and [architecture](../architecture.md)) support them differently.

## Decision

### The modes

| Mode | Isolation | Cost and limits |
|---|---|---|
| `shared` | One database and schema. Every tenant-scoped table has a tenant column. The implementation filters by it on every query | Cheapest, simplest migrations, scales to many small tenants. A filter bug leaks data, so defence in depth is advised |
| `schema` | One schema per tenant in one database | Stronger separation. Migrations run once per tenant. Practical on PostgreSQL; on SQL Server schemas are possible but not planned |
| `database` | One database per tenant | Strongest separation and per-tenant backup and restore. Highest operational cost; migrations run per tenant |

### Support by tier

| Mode | PostgreSQL | SQL Server | Release |
|---|---|---|---|
| `shared` | supported | supported | 0.1 |
| `schema` | planned | not planned | after 0.1 |
| `database` | planned | planned | after 0.1 |

Only the `shared` mode is part of 0.1. The other modes are designed for now but not built until the first release is out and there is demand. An implementation MUST state which modes it supports and MUST NOT claim a mode it has not run the conformance suite against.

### Rules that hold in every mode

- The tenancy contract and its conformance checks are the same in all modes. A mode is an implementation detail behind the contract.
- In `shared` mode the tenant filter is applied by the framework on the queries it builds, not by module code, so a module author cannot forget it there. Raw SQL is a known gap: the framework cannot filter it, so it must include the tenant condition itself, and only code review and the conformance suite catch a miss. Core modules avoid raw SQL ([architecture](../architecture.md)).
- Where the database offers it, row-level security SHOULD be enabled as a second barrier (PostgreSQL row-level security, SQL Server security policies). It is optional in 0.1 and does not replace the application filter.
- The mode is chosen per deployment, not per request. Switching a deployment between modes is a data migration, not a configuration change, and is out of scope for 0.1.
- Tenant-aware caches, search indexes, file storage paths and job queues key on the tenant id in every mode.

## Consequences

- 0.1 can be validated against two databases with one mode, which keeps the conformance matrix small.
- Customers who need hard isolation have a documented path, but not before the first release.
- The contract does not change when new modes are added, so existing modules and clients keep working.
- Defence in depth through row-level security is a recommendation, not a requirement, so the first release does not depend on dialect-specific features.

## Alternatives considered

- **Support all three modes in 0.1.** Rejected: three times the migration and test surface before the contract has been exercised once.
- **Database per tenant only.** Rejected: too costly for the small-tenant SaaS case that is the main target.
- **Make row-level security mandatory.** Rejected for 0.1: different on each database, and hard to test across the matrix before the base model works.
