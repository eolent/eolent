# ADR 0023: Optional module dependencies

- **Status:** Accepted
- **Date:** 2026-12-08
- **Amends:** [ADR 0009](0009-cross-module-references.md) (cross-module references)

## Context

A module's manifest lists the modules it depends on (`dependencies`), and [ADR 0009](0009-cross-module-references.md) makes that list the set of modules whose Contracts it may use. An implementation refuses to start an application in which a listed module is missing.

The identity module depends on the tenants module. In a multi-tenant deployment it takes over each new tenant (its administrator role and its first administrator), and it lets host operators invite a tenant's administrators. A single-tenant deployment ([ADR 0017](0017-single-and-multi-tenant-deployments.md)) has no tenants module, but it still needs the identity module for its users, roles and grants. With only required dependencies, the identity module cannot be installed there.

The same shape will come back. A module can work alone, and do more when another module is installed: audit entries shown next to a record, or parties offered as a picker when the parties module is there.

## Decision

1. **The `optional` property.** A dependency in a manifest MAY say `"optional": true`. The default is `false`, a required dependency, as today.
2. **A missing optional dependency is not an error.** An application starts when an optional dependency is not installed. When it is installed, everything holds as for a required dependency: its version must satisfy `versionRange`, and it is ordered before the module that depends on it.
3. **The dependency graph includes optional dependencies.** The graph of dependencies has no cycles ([ADR 0009](0009-cross-module-references.md), decision 2), counting optional dependencies too. The order of modules is the same whether or not an optional dependency is installed.
4. **What the code may do.** A module may use the Contracts of an optional dependency, as for a required one: it is named in `dependencies`. Its code MUST work when that module is absent:
   - it resolves the dependency's services only when the module is installed;
   - it subscribes to the dependency's events as usual, and they simply never come;
   - it offers no operation whose only purpose needs the absent module. An implementation may still map such an operation, but it must never succeed when the module is missing.
5. **Migrations from a legacy system** ([ADR 0009](0009-cross-module-references.md), decision 5) treat an absent optional dependency as a module that is not loaded:
   - every reference to one of its entities is reported as unresolved, exactly as a reference whose target is not loaded, and never guessed;
   - the migration of the module's own data goes on;
   - the reference fields stay empty, so a module whose reference to the absent module is required refuses those rows with the same report.
6. **Identity's dependency on tenants is optional.** The example manifest of the identity module marks its dependency on `tenants` as optional.

## Consequences

- **Specification.** The manifest schema gains `optional` on a dependency. It is an added property of the draft manifest `0.2`, which stays at `0.2`; an existing manifest is valid unchanged. Each implementation's start-up check skips a missing optional dependency, and still checks the version range and the order of an installed one.
- **ADR 0009.** The architecture rule (ADR-0009-R1) is unchanged: an optional dependency is still named in the manifest, so its Contracts may be referenced.
- **Implementations** must test that each module with an optional dependency starts and serves its own operations without that module.

## Alternatives considered

- **Special-case the tenants module in single mode.** Rejected: it would be a rule that no manifest shows, and every implementation would have to copy it.
- **Split the identity module**, so that the parts that need tenants form a separate module. Rejected for now: a larger change for one dependency, and the optional dependency covers the other cases above as well.
