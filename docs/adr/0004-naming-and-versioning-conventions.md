---
id: ADR-0004
rules:
  - id: ADR-0004-R1
    severity: warning
    appliesTo:
      - 'src/*/Eolent.*.{Domain,Application,Contracts,Infrastructure,Api}/**/*.cs'
      - 'packages/**/*.{ts,tsx}'
      - 'apps/**/*.{ts,tsx}'
    text: Permission, feature and setting names start with the module name converted to PascalCase and never contain hyphens.
  - id: ADR-0004-R2
    severity: warning
    appliesTo:
      - 'src/*/Eolent.*.{Domain,Application,Contracts,Infrastructure,Api}/**/*.cs'
      - 'packages/**/*.{ts,tsx}'
      - 'apps/**/*.{ts,tsx}'
    text: Event names are lowercase segments separated by dots, by convention module.entity.action, and the schema also permits hyphens inside a segment.
  - id: ADR-0004-R3
    severity: warning
    appliesTo: ['src/*/Eolent.*.{Domain,Application,Contracts,Infrastructure,Api}/**/*.cs']
    text: Entity type names are PascalCase and singular, for example User or Role.
  - id: ADR-0004-R4
    severity: warning
    appliesTo: ['packages/**/package.json', 'apps/**/package.json']
    text: npm packages are named @eolent/<name>, lowercase and hyphen-separated.
  - id: ADR-0004-R5
    severity: warning
    appliesTo: ['src/*/Eolent.*.{Domain,Application,Contracts,Infrastructure,Api}/*.csproj']
    text: The .NET projects of a module are named Eolent.<Module>.Domain, .Application, .Contracts, .Infrastructure and .Api.
---
# ADR 0004: Naming and versioning conventions

- **Status:** Accepted
- **Date:** 2026-11-18
- **Amended:** 2026-12-01 by [ADR 0013](0013-add-on-modules.md): repository names for add-on modules; lockstep is per repository and each add-on repository has its own version line
- **Amended:** 2026-12-08 by [ADR 0024](0024-one-version-for-all-of-eolent.md): one version for all of Eolent; every kernel release releases the add-ons with its version

## Context

Package names, namespaces, module names and version numbers are the first things users and tools depend on, and the hardest to change later. [ADR 0001](0001-repository-structure.md) fixed the repository split. This ADR fixes the names and the versioning rules used inside those repositories, so that humans and coding agents can predict them.

## Decision

### Names

| Thing | Convention | Example |
|---|---|---|
| NuGet packages and .NET root namespace | `Eolent.<Module>` is the package that references a module's layers and is what applications install; the layer packages `Eolent.<Module>.<Layer>` are published separately where other modules need only a contract (for example `.Contracts`) | `Eolent.Kernel`, `Eolent.Identity`, `Eolent.Identity.Contracts` |
| .NET projects of a module | `Eolent.<Module>.Domain`, `.Application`, `.Contracts`, `.Infrastructure`, `.Api` | `Eolent.Identity.Application` |
| npm packages | `@eolent/<name>`, lowercase, hyphen-separated | `@eolent/core`, `@eolent/api-client` |
| Maven artifacts and Kotlin packages ([ADR 0014](0014-kotlin-spring-implementation.md)) | group `com.eolentislabs.eolent`, artifacts `eolent-<name>`, packages `com.eolentislabs.eolent.<name>`; a module's layers are `eolent-<module>-domain`, `-application`, `-contracts`, `-infrastructure`, `-api` | `eolent-kernel`, `eolent-identity-application` |
| Module name in the manifest | lowercase segments separated by dots (as defined by the manifest schema) | `identity`, `tenants` |
| Entities | PascalCase, singular | `User`, `Role` |
| Permissions | PascalCase segments separated by dots, by convention `Module.Resource.Action` | `Identity.Users.Create` |
| Features and settings | PascalCase segments separated by dots, starting with the module | `Identity.Password.MinimumLength` |
| Events | lowercase segments separated by dots, by convention `module.entity.action` (the schema also permits hyphens inside a segment) | `identity.user.created` |
| Repositories | `eolent` (hub), `eolent-<language or kit>` for implementations, `eolent-<module>-<stack>` for add-on modules | `eolent-dotnet`, `eolent-react`, `eolent-invoicing-dotnet` |

**Module prefix.** Permission, feature and setting names start with the module name converted to PascalCase: each dot-separated segment of the module name keeps its place as a segment, and within a segment hyphens are removed and the following letter is capitalised. So `identity` becomes `Identity`, `user-admin` becomes `UserAdmin` and `billing.invoices` becomes `Billing.Invoices`. Hyphens never appear in permission, feature or setting names. The same conversion applies to .NET namespaces, project names and NuGet package names (`user-admin` becomes `Eolent.UserAdmin`) and to the equivalent identifiers in other languages.

The manifest schema ([spec/module.schema.json](../../spec/module.schema.json)) is authoritative for what is syntactically valid, including the number of segments and the characters allowed in each name. The patterns above are conventions within what the schema allows.

Names in the specification are language-neutral. A language implementation maps them to its idioms (for example PascalCase types) without changing the names that appear on the wire or in manifests.

### Versioning

- Implementation packages (NuGet and npm) follow [Semantic Versioning 2.0.0](https://semver.org).
- **Implementation packages are versioned in lockstep within a repository.** All packages published from one repository share one version number per release. This avoids a compatibility matrix between the modules of one repository. Everything Eolent publishes, the kernel repositories and every add-on repository, shares one version number per release ([ADR 0024](0024-one-version-for-all-of-eolent.md)); a fix to an add-on between two kernel releases takes one more prerelease number (`0.2.0-alpha.6.1`), or from `1.0.0` on the next patch number, which the next kernel release then skips. The .NET and the React repository of one add-on release together.
- **Module manifest versions.** The `version` in a module's manifest is a SemVer value. For a module in an Eolent repository it equals the version of the packages that repository publishes, so a release bumps every module of that repository. Third-party modules version themselves independently with SemVer. A dependency `versionRange` in a manifest is evaluated against the dependency's manifest `version`.
- **The specification has its own version.** The manifest format carries `manifestVersion` (currently `0.1`), and the specification as a whole carries the same version, stated in the status line and changelog of `spec/README.md`. Both use `MAJOR.MINOR` and are not SemVer: a new minor version may add optional features, and a new major version may break compatibility. Each implementation release states which specification version it conforms to, in its release notes and in the package README.
- **Prerelease tags** apply to implementation packages and use `-alpha.N`, `-beta.N` and `-rc.N`, for example `0.1.0-alpha.3`. A fix of an add-on between two kernel releases adds one more number, `-alpha.N.M` (for example `0.2.0-alpha.6.1`, [ADR 0024](0024-one-version-for-all-of-eolent.md)).
- While the major version is `0`, breaking changes are allowed but must be recorded: in the changelog in `spec/README.md` for the specification (with an ADR when significant, as that file requires), and in the repository's own changelog for an implementation. From implementation version `1.0.0` (for implementation packages) and from specification version `1.0` (for the specification and manifest schema), a public extension point is removed only after it has been marked deprecated for at least one minor release, with a message that names the replacement.
- Public extension points (module contracts, manifest schema, permission and event names) are the stable surface. Anything outside them is internal and may change in any release.

## Consequences

- The schema enforces syntax only. Several conventions here (the module prefix, PascalCase for features and settings, singular entity names) are not checked by it, so a linter or the conformance suite is needed to enforce them. Both are planned, not yet built.
- Names can be derived without reading code, which helps generated code and agent tooling.
- Lockstep versions mean a small change to one module still bumps every package in that repository. This is accepted in exchange for a simple compatibility story within a repository. Between the kernel and the add-ons there is a compatibility matrix, kept small and checked as described in ADR 0013.
- The conformance suite and the specification version give other implementations a fixed target independent of the C# release cycle.
