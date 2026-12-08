# ADR 0013: Add-on modules in their own repositories

- **Status:** Accepted
- **Date:** 2026-12-01
- **Amended:** 2026-12-08 by [ADR 0024](0024-one-version-for-all-of-eolent.md): the add-ons no longer have their own version line and no longer release on their own; every kernel release releases them with its version, and a fix in between takes one more prerelease number (`0.2.0-alpha.6.1`), or from 1.0.0 on the next patch number
- **Amends:** [ADR 0001](0001-repository-structure.md) (repository list), [ADR 0004](0004-naming-and-versioning-conventions.md) (repository names, lockstep, manifest versions), [ADR 0005](0005-technology-choices-and-dependency-policy.md) (`Eolent.Kernel.Testing` becomes a published test-only package)

## Context

`eolent-dotnet` and `eolent-react` hold the kernel, the platform modules (Identity, Tenants, Audit, Localization), and also two business modules, Parties and Invoicing, with a sample ERP application built on them. An application that does not invoice still finds their code in the repositories it learns from. A change to Invoicing also releases the kernel, because ADR 0004 versions all packages of a repository together. A Spring Boot implementation is planned, so a module will have one contract and several implementations.

People and coding agents should be able to add a business capability to an application in one step: "I need to issue invoices, add that module". That needs modules that can be found, that declare what they depend on, and that install the same way every time.

The full reasoning, the phases and the risks are in [the plan](../plans/add-on-modules.md). This record keeps the decisions.

## Decision

1. **Three kinds of module.**
   - The **kernel** is `Eolent.Kernel*`, `Eolent.Architecture`, the command line, the templates, and `@eolent/core`, `shell`, `ui` and `api-client`.
   - **Platform modules** (Identity, Tenants, Audit, Localization) are in every application and stay in the kernel repositories.
   - **Add-on modules** (Parties, Invoicing and later ones) are optional business modules and live in their own repositories.
2. **One repository per add-on per technology stack**, named `eolent-<module>-<stack>`: `eolent-parties-dotnet`, `eolent-parties-react`, `eolent-invoicing-dotnet`, `eolent-invoicing-react`, and later `eolent-<module>-kotlin` ([ADR 0014](0014-kotlin-spring-implementation.md) changed the suffix from `-java`).
3. **The module contract stays in this hub.** The PRD (`docs/prd`), the ERD (`docs/erd`) and the language-neutral parts of the manifest are shared by every implementation of a module, so they are not kept in any one of them.
4. **An add-on depends on the kernel only through released packages**, with a version range, as an application does. There is no pre-release feed. A kernel change that an add-on needs is released first. While the major version is `0`, that release is one more alpha.
5. **Anything built on top of add-ons is an application** and has its own repositories, for example `eolent-erp-sample-dotnet` and `eolent-erp-sample-react`.
6. **The module catalog** ([`modules/catalog.json`](../../modules/catalog.json), schema [`modules/catalog.schema.json`](../../modules/catalog.schema.json)) lists the add-ons. Each entry gives:
   - the summary and keywords an agent matches a request against;
   - the contract;
   - the dependencies on other add-ons, with version ranges;
   - for each stack, the repository, the package, the kernel range and the names the installer wires.

   The `eolent` command line and its MCP server will read the catalog to search for modules and install them (phase 9 of the plan). An entry is added in a hub pull request right after the first release of the add-on.
7. **The Claude Code plugin marketplace has its own repository**, `eolent-claude-plugin`. The per-module skills live in the add-on repositories next to their code.
8. **A nightly job in each add-on repository** builds and tests the add-on against the kernel's `main`. A break opens an issue in the add-on repository and never fails a kernel pull request.

### Amendments

**ADR 0001.** The repository table gains the add-on repositories (`eolent-<module>-<stack>`), the application repositories built on them, and `eolent-claude-plugin`. `eolent-dotnet` no longer holds business modules or the ERP sample.

**ADR 0004, repository names.** Implementations are named `eolent-<language or kit>`, and add-on modules `eolent-<module>-<stack>`.

**ADR 0004, versioning.** The two bullets read:

- **Implementation packages are versioned in lockstep within a repository.** All packages published from one repository share one version number per release. The kernel repositories and each add-on repository have their own version line. The .NET and the React repository of one add-on release together with the same version.
- **Module manifest versions.** The `version` in a module's manifest is a SemVer value. For a module in an Eolent repository it equals the version of the packages that repository publishes. Third-party modules version themselves independently with SemVer. A dependency `versionRange` in a manifest is evaluated against the dependency's manifest `version`.

**ADR 0005.** `Eolent.Kernel.Testing` becomes a **published test-only package** so that add-on repositories can use it. Two more test packages carry the real-database fixtures: `Eolent.Kernel.Testing.Data.PostgreSql` and `Eolent.Kernel.Testing.Data.SqlServer`. They are separate because the SQL Server one depends on `Eolent.Kernel.Data.SqlServer` and so brings the two Microsoft-licensed binaries of ADR 0005, rule 2. ADR 0005 extends that named exception to this one test package, which brings the binaries only through the optional package. An add-on that tests only on PostgreSQL never gets them. Both say in their description and README that they are not for production.

Publishing them makes their dependencies package dependencies. For `Eolent.Kernel.Testing` these are `Microsoft.AspNetCore.Authentication.JwtBearer` and `Microsoft.IdentityModel.JsonWebTokens` (both MIT, rows in ADR 0005), and for the `.Data.*` packages they are Testcontainers and the database drivers (rows in ADR 0005). This record decides:

- **Shipping these dependencies through the two test packages is adopted.** Their licences already pass rule 1, and the licence scan of `eolent-dotnet` covers the packed packages as it covers every other package.
- **The packages are marked as development dependencies** (`DevelopmentDependency=true` in NuGet). A project that references one gets `PrivateAssets=all`, so neither the package nor JwtBearer flows to anything built on that project. A test project uses them; a published add-on package never carries them.
- **Bearer validation in a runtime package** of the kernel or of a module is still not decided by these rows and needs its own row or decision, as before.

### The split

Parties and Invoicing move at one aligned version. The last version of them published from the kernel repositories is `0.1.0-alpha.1`. The kernel repositories then stop packing them. The kernel release `0.2.0-alpha.1` does not include them, and the first releases from the add-on repositories are `0.2.0-alpha.1` too. Every version of a package is therefore published from exactly one repository. Package ids do not change. An application on `0.1.0-alpha.1` keeps building. Moving to the `0.2` add-ons also means moving to the `0.2` kernel, and the release notes say so.

## Consequences

- **A compatibility matrix comes back.** ADR 0004 avoided one by versioning everything together. Now an add-on version supports a range of kernel versions and a range of other add-on versions. The matrix is kept small and checked. Only the first check exists today:
  - **now:** `npm run validate` checks that every range in the catalog is a well-formed version range and that every dependency is in the catalog;
  - **phases 4 to 6:** the add-on's CI checks that the ranges in its manifest agree with its catalog entry, and the nightly job tests each add-on against kernel `main`;
  - **phase 9:** the installer refuses a combination outside the ranges;
  - **a policy:** while the major version is `0`, an add-on supports one kernel minor.
- **Changes across repositories are not atomic.** A kernel change that breaks an add-on is found by the nightly job, not by the kernel pull request.
- **More repositories to run.** Each needs CI, the DCO check, ReviewBot registration with a pinned `standards-vN` tag, branch protection, auto-delete of head branches and trusted publishing. A repository template for add-ons keeps this to one step.
- **The kernel repositories get smaller and focused.** That helps reviewers and coding agents.
- **Third-party and commercial add-ons use the same mechanism**, with a catalog of their own ([ADR 0003](0003-free-and-commercial-boundary.md) already keeps commercial code in separate repositories).
- Until the add-on repositories exist (phases 4 to 6 of the plan), Parties and Invoicing stay where they are, and the catalog is empty.
