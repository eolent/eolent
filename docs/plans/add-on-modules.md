# Plan: add-on modules in their own repositories

- **Status:** Accepted (decisions recorded in [ADR 0013](../adr/0013-add-on-modules.md))
- **Date:** 2026-12-01
- **Amended:** 2026-12-08 by [ADR 0024](../adr/0024-one-version-for-all-of-eolent.md): the add-ons take the kernel's version instead of a version line of their own; what this plan says about separate version lines and the cost of a compatibility matrix is replaced by that record
- **Decides:** where business modules such as Parties and Invoicing live, how they depend on the kernel, and how a person or a coding agent adds one to an application ("I need to issue invoices, add that module").

## Summary

Parties and Invoicing leave the kernel repositories (`eolent-dotnet`, `eolent-react`). Each becomes an **add-on module** with one repository per technology stack (`eolent-parties-dotnet`, `eolent-parties-react`, `eolent-invoicing-dotnet`, `eolent-invoicing-react`, and later `-kotlin` for Spring Boot). An add-on depends on the kernel only through its **published packages**, the same way an application does. The language-neutral parts of a module (PRD, ERD, manifest contract) stay in this hub.

A **module catalog** in the hub lists the add-ons. The `eolent` command line and its MCP server read it, so a request like "I need to issue invoices" becomes `search_modules("invoice")` and then `install_module("invoicing")`. That call installs Parties first, adds the packages to the host and to the web project, wires the modules, adds the migration and links the module's agent guide. A **Claude Code plugin** adds one skill per module on top. The skill tells Claude when a module fits, runs the install and checks the result. Other agents get the same through `AGENTS.md`, `llms.txt` and the MCP server.

The package ids do not change (`Eolent.Parties*`, `Eolent.Invoicing*`, `@eolent/parties`, `@eolent/invoicing`). The next versions come from the new repositories, starting at `0.2.0-alpha.1` together with the kernel (see [Versioning](#versioning)). An application on `0.1.0-alpha.1` keeps building, because those versions stay on nuget.org and npm. Moving to the `0.2` add-ons also means moving to the `0.2` kernel, and the release notes say so.

## Why

- **The kernel is the platform, not the business.** `eolent-dotnet` today holds the kernel, the platform modules (Identity, Tenants, Audit, Localization), and also two sales modules, a sample ERP host and the CI jobs for both. An application that does not invoice still gets their code in the repository it learns from. It also gets them in the solution, in the CI time and in the release.
- **Different cadence.** Invoicing will change with tax rules, e-invoicing formats and country needs. The kernel should change when the platform changes. ADR 0004 currently versions all packages of a repository in lockstep, so an invoicing fix releases the kernel too.
- **A module is the unit people ask for.** "Add invoicing" should be one step. It should not mean copying code from a sample or knowing which five packages and two registrations belong together.
- **Several stacks.** A Spring Boot implementation is planned. A module therefore has one contract (PRD, ERD, manifest) and several implementations, and the repository layout should show that from the start.
- **Third-party and commercial modules.** ADR 0003 already puts commercial code in separate repositories. If Eolent's own add-ons use the same mechanism, it is proven before anyone else depends on it.
- **Smaller contexts for agents.** ADR 0001 split repositories partly to give agents a focused context. The same argument applies inside `eolent-dotnet`.

## Terms

| Term | Meaning | Where |
|---|---|---|
| **Kernel** | `Eolent.Kernel*`, `Eolent.Architecture`, the CLI and the templates, and the React `core`, `shell`, `ui`, `api-client` | `eolent-dotnet`, `eolent-react` (and `eolent-kotlin`) |
| **Platform module** | A module every application gets: Identity, Tenants, Audit, Localization | Stays in the kernel repositories |
| **Add-on module** | An optional business module: Parties, Invoicing, later others | One repository per stack: `eolent-<module>-<stack>` |
| **Module contract** | PRD, ERD and the language-neutral parts of the manifest | This hub: `docs/prd`, `docs/erd` |
| **Module catalog** | The list of add-ons with their packages, dependencies and kernel compatibility | This hub: `modules/catalog.json` |

## Target layout

```
eolent/eolent                    hub: spec, ADRs, PRDs/ERDs of every Eolent module, modules/catalog.json,
eolent/eolent-dotnet             kernel + platform modules + CLI + templates (no Parties, no Invoicing)
eolent/eolent-react              core, shell, ui, api-client, identity, tenants, audit (no parties, no invoicing)
eolent/eolent-parties-dotnet     Eolent.Parties.* packages, tests, data contract tests, AGENTS.md, llms.txt, skill
eolent/eolent-parties-react      @eolent/parties, tests
eolent/eolent-invoicing-dotnet   Eolent.Invoicing.* packages, tests, data contract tests, AGENTS.md, llms.txt, skill
eolent/eolent-invoicing-react    @eolent/invoicing, tests
eolent/eolent-erp-sample-dotnet  the ERP sample host (samples/erp): an application built on Parties and Invoicing
eolent/eolent-erp-sample-react   the ERP sample app (apps/erp-sample) and its end-to-end tests
eolent/eolent-<module>-kotlin    later, when the Kotlin kernel exists (ADR 0014)
eolent/eolent-claude-plugin      the Claude Code plugin marketplace and the `eolent` plugin (decision 5)
```

### Why one repository per stack, and the contract in the hub

- A .NET repository and a pnpm repository have different toolchains, registries and CI. This is the reason ADR 0001 gives for splitting the kernel, and it applies to a module too.
- A Spring Boot implementation has to meet the same PRD and ERD. If those lived in the .NET repository, the Kotlin one would depend on it. Keeping them in the hub keeps them in one place and leaves them language-neutral (hub rule 1).
- *Alternative considered:* a per-module language-neutral repository (`eolent-invoicing`) holding the PRD, ERD and conformance fixtures. It is not needed yet, because the hub already holds them and has the validation. A third-party module will host its own contract and point to it from its catalog entry. The question is revisited when the first third-party module appears.

### Where the samples go

Anything built on top of an add-on is an application, not part of the add-on, so it gets its own repositories. `samples/erp` (the host with Parties and Invoicing) goes to `eolent-erp-sample-dotnet`, and `apps/erp-sample` with its end-to-end tests goes to `eolent-erp-sample-react`. They use the add-ons from their published packages, exactly as a customer's application would. That makes them the first real user of the catalog and of `eolent module install`. `samples/minimal` stays in the kernel.

## How an add-on depends on the kernel

1. **Packages, not project references.** `eolent-invoicing-dotnet` references `Eolent.Kernel`, `Eolent.Kernel.AspNetCore`, `Eolent.Kernel.Data`, `Eolent.Parties.Contracts` from nuget.org with a version range. `Eolent.Architecture`, `Eolent.Kernel.Testing` and `Eolent.Kernel.Testing.Data.*` are referenced only by the test projects, so they never enter the runtime package graph of an add-on. `Eolent.Kernel.Testing` is not published today: ADR 0005 calls it a source project used by project reference. Phase 2 publishes it as a test-only package, and ADR 0013 amends that line of ADR 0005. `@eolent/invoicing` has `peerDependencies` on `@eolent/core`, `@eolent/shell`, `@eolent/ui`, `@eolent/api-client` and `@eolent/parties`. There is no separate pre-release feed. Every kernel version an add-on builds against is a normal release (an alpha while the major version is `0`). When an add-on needs a kernel change, the kernel releases first and the add-on then raises its range (decision 3).
2. **Module dependencies stay in the manifest.** `module.json` already declares `dependencies: [{ "name": "parties" }]` (ADR 0009). Each dependency gets a `versionRange`, and the schema already has that field. The package dependency on `Eolent.Parties.Contracts` must agree with it, and a check in the add-on's CI compares the two.
3. **Kernel compatibility is declared.** Each catalog entry says which kernel versions an implementation supports, for example `>=0.2.0-alpha.1 <0.3.0`. The CLI refuses an install outside that range and says which add-on version to pick.
4. **Everything an add-on needs is public.** Today a module in the same solution could reach kernel internals or shared test sources. A move exposes this. Phase 2 makes a scratch build of each module against the packed kernel packages, and anything missing becomes public API or a test package.
5. **Same checks as today.** The add-on's CI runs `Eolent.Architecture` (as a package), the banned-API analyzer, `--manifests=check`, and the requirements check (`scripts/requirements-check.mjs` from a pinned tag of this hub). It also runs the data contract tests on real PostgreSQL and SQL Server, using fixtures the kernel publishes (see phase 2).
6. **Same ReviewBot standards.** Each new repository pins a `standards-vN` tag of this hub in `.reviewbot.yaml`, gets registered in the ReviewBot repository gate, and gets the same branch protection, DCO check and auto-delete of head branches.

## Versioning

ADR 0004 is amended. **Lockstep is per repository, not per product**:

- The kernel repositories keep one version for all their packages.
- An add-on repository has its own version line. Package ids do not change, so nuget.org and npm show one history per package.
- **The split itself is one aligned version, `0.2.0-alpha.1`.** The last Parties and Invoicing version published from the kernel repositories is `0.1.0-alpha.1`. Phase 2 stops the kernel repositories from packing them: `IsPackable=false` in .NET, and `private: true` or removal from the changesets release in React. As a result, the phase 3 kernel release `0.2.0-alpha.1` does not publish them. The first releases from the new repositories are then `0.2.0-alpha.1` too. Every version is therefore published from exactly one repository, and the ranges in the catalog (`>=0.2.0-alpha.1 <0.3.0`) are satisfied by the versions that actually ship. After the split, each line moves on its own.
- **Upgrade path.** An application on `0.1.0-alpha.1` keeps building, since nothing is unpublished. Taking the `0.2` add-ons requires the `0.2` kernel, because the add-on packages depend on it. The first release notes of each add-on repository and the kernel `CHANGELOG.md` say this, and they list the package references to change. There is no compatibility release of the add-ons for the `0.1` kernel: these are alpha versions, and nobody outside the project depends on them yet.
- The `version` in `module.json` equals the add-on's package version (as today, but per add-on). A `dependencies[].versionRange` in a manifest, and the matching range in the catalog, are evaluated against that version.

**The cost.** ADR 0004 keeps one version per product partly to avoid a compatibility matrix. With add-ons on their own lines, that matrix comes back: any add-on version supports a range of kernel versions, and Invoicing supports a range of Parties versions. The plan accepts this and keeps it small and checkable. The ranges are written in two places, the catalog and the manifest, and CI checks that the two agree. The installer refuses a combination outside them. The nightly job tests each add-on against kernel `main`. While the major version is `0`, an add-on supports one kernel minor (`>=0.2.0-alpha.1 <0.3.0`), so the matrix has one row per add-on.

ADR 0013 rewrites the two bullets of ADR 0004 that this changes:

> - **Implementation packages are versioned in lockstep within a repository.** All packages published from one repository share one version number per release. The kernel repositories and each add-on repository have their own version line.
> - **Module manifest versions.** The `version` in a module's manifest is a SemVer value. For a module in an Eolent repository it equals the version of the packages that repository publishes, and a dependency's `versionRange` is evaluated against it.
- The .NET and React repositories of one module are released together with the same version, so the catalog can say "invoicing 0.2.0" and mean both. The Kotlin implementation can join that version line later.
- npm trusted publishing and the nuget.org trusted publisher are configured for the new repositories before the first release, and removed from the kernel repositories for these packages afterwards. npm provenance names the source repository, so this cannot be skipped.

## The module catalog

`modules/catalog.json` in this hub, with a JSON Schema (`modules/catalog.schema.json`) checked by `npm run validate`. One entry per add-on:

```json
{
  "name": "invoicing",
  "displayName": "Invoicing",
  "summary": "Issue sales invoices: sellers with number series and bank accounts, tax rates, products and price lists, draft and confirmed invoices with VAT per rate, printable invoices.",
  "keywords": ["invoice", "invoicing", "billing", "VAT", "tax", "sales", "price list", "number series"],
  "contract": { "prd": "docs/prd/invoicing.md", "erd": "docs/erd/invoicing.md" },
  "dependencies": [{ "name": "parties", "versionRange": ">=0.2.0-alpha.1 <0.3.0" }],
  "licence": "Apache-2.0",
  "implementations": {
    "dotnet": {
      "repository": "https://github.com/eolent/eolent-invoicing-dotnet",
      "package": "Eolent.Invoicing",
      "kernel": ">=0.2.0-alpha.1 <0.3.0",
      "module": "Eolent.Invoicing.Api.InvoicingModule",
      "endpoints": "MapEolentInvoicing"
    },
    "react": {
      "repository": "https://github.com/eolent/eolent-invoicing-react",
      "package": "@eolent/invoicing",
      "kernel": ">=0.2.0-alpha.1 <0.3.0",
      "module": "invoicingModule"
    }
  },
  "settings": ["Invoicing:PublicBaseUrl"],
  "agentGuide": "AGENTS.md"
}
```

- **Two kinds of range, kept apart.** `dependencies[].versionRange` is the module-to-module range, checked against the dependency's manifest `version`. Invoicing `0.2.0-alpha.1` is built and tested against Parties `0.2.0-alpha.1`, the first Parties release from its own repository (see [Versioning](#versioning)), hence `>=0.2.0-alpha.1 <0.3.0`. `implementations.<stack>.kernel` is the kernel range of that implementation. The two ranges happen to start at the same version only because the split is aligned, and after that they move on their own.
- The **keywords and summary** are what an agent matches a request against. They are written for that use, for example "issue invoices" or "bill customers".
- The **wiring** fields (`module`, `endpoints`, the frontend export) are the only facts the installer needs that it cannot read from the package. Everything else comes from the package itself: `module.json` travels in the nupkg, and the npm package exports its frontend module.
- The CLI ships a snapshot of the catalog, as it already ships the hub documents (`search_docs`). `--catalog <url or path>` names another catalog. The same flag is how a private or commercial catalog is added later, so the mechanism works for both licences.
- The catalog lists only modules that pass their CI on a released kernel. An entry is added in a hub PR opened right after the add-on's first release, because the hub and the add-on are different repositories (phase 8 does this for Parties and Invoicing).

## Adding a module: command line and MCP

New commands in `Eolent.Cli`. They are non-interactive, idempotent, and support `--dry-run` and `--json`, like the existing ones:

| Command | MCP tool | Does |
|---|---|---|
| `eolent module search <words>` | `search_modules` | Matches the catalog by keywords and summary. Returns names, summaries and dependencies. |
| `eolent module info <name>` | `get_module_info` | The catalog entry, the PRD summary, the settings, what install will change |
| `eolent module install <name> [--version <v>] [--no-web]` | `install_module` | See below |
| `eolent modules` (exists) | `list_modules` (exists) | Now also says, for each module, whether it is local, platform or add-on, and its version |

`install` in one application, in this order, with each step reported as `done` or `skipped`:

1. Resolve the module and its dependencies from the catalog (Invoicing → Parties), check the kernel range against the application's kernel version, and fail with a clear message before any change if it does not fit.
2. For each module, dependencies first:
   1. add the `PackageReference` to the host project (central package management: `Directory.Packages.props`);
   2. register it in the host: `modules.AddModule(new InvoicingModule())` and `app.MapEolentInvoicing()`. This uses the same wiring code as `module add` (`HostWiring`, `ModuleWiring`);
   3. add the module's model to the application's context. The module ships no migrations and the application owns them (`docs/data-layer.md`);
   4. if the application has a web project: add the npm package and register the frontend module in the shell (`web add` wiring), then `web sync`;
   5. add any required settings to `appsettings.Development.json` with a placeholder and a comment, and list the secrets that have no default, for example `Parties:TombstoneSecret`;
   6. add a line to the application's `AGENTS.md` and `llms.txt` that points to the module's agent guide inside the installed package.
3. `eolent migrations add Add<Module>` once for the whole install.
4. Build, and run `--manifests=check`.
5. Report what changed, the permissions the module adds (so roles can be granted), the settings to fill in, and the next steps from the module's guide.

`eolent module remove` is out of scope for the first version. An installed module has data, and removing it is a migration decision, not a command.

The `eolent-module` template (`eolent module add`) stays as it is. It makes a **local** module inside the application, and that is still the way to write something the catalog does not have.

## The Claude Code plugin

The command line and MCP server work with any agent. The plugin adds Claude-specific guidance on top. It does not replace them.

- **Marketplace:** one `.claude-plugin/marketplace.json` that lists the `eolent` plugin and the per-module skills, so a single `/plugin marketplace add` gives the whole list. It lives in its own repository, `eolent/eolent-claude-plugin` (decision 5), so the install is `/plugin marketplace add eolent/eolent-claude-plugin`. Its CI checks the plugin manifest and the skill frontmatter, and that the plugins install in a fresh `eolent new` application. It also reads the hub catalog at a pinned tag and fails when a catalog module has no entry in the marketplace.
- **Plugin `eolent`:** the MCP server registration (`eolent mcp`) and these skills:
  - `eolent-add-module`: when a request names a business capability ("issue invoices", "keep a customer list"), search the catalog, explain what the module covers and what it does not (from its PRD), then run `install_module` with `dryRun` and show the plan. After the person agrees, install, build, run the tests and summarise the settings to fill in;
  - `eolent-new-application`, `eolent-add-entity`: the existing commands, with the checks to run afterwards.
- **One skill per add-on**, kept in the add-on's repository next to its code (for example `eolent-invoicing-dotnet/skills/invoicing/SKILL.md`) and listed in the marketplace. It covers what the module does, the common configuration (seller, number series, tax rates, print link base URL), the usual extensions (an extra field on an invoice, a new report), and the rules that are easy to break. These are the rules in the module's `AGENTS.md`, condensed for an agent that uses the module rather than changes it.
- The skills call the MCP tools and the CLI. They never edit host wiring by hand, so the CLI stays the single place that knows how to wire a module.

For other agents, `docs/using-with-coding-agents.md` describes the same flow: the catalog in `llms.txt`, the MCP tools, the module's `AGENTS.md` inside the package.

## What changes in the kernel repositories

`eolent-dotnet`:

- remove `src/Eolent.Parties`, `src/Eolent.Invoicing`, their tests, `tests/Shared/PartiesContract`, `tests/Shared/InvoicingContract`, `samples/erp`, the `erp sample` CI job and the two requirements-check steps;
- **the data layer keeps its real-database coverage.** `Eolent.Kernel.Data.PostgreSql.Tests` and `.SqlServer.Tests` run `InvoicingDataContract` and the Parties contract today, because those were the modules with sequences, unique indexes, tenant keys and snapshots. They get a small test-only module in `tests/` that has the same database features. The module contracts move with their modules;
- publish `Eolent.Kernel.Testing` (the test host and test token issuer, today `IsPackable=false`) as a test-only package. Its dependencies are already licence-checked in ADR 0005. Its description and README say it is never for production;
- publish the real-database fixtures as two more test packages, `Eolent.Kernel.Testing.Data.PostgreSql` and `Eolent.Kernel.Testing.Data.SqlServer`, so that only data tests pull in the container dependencies. They are split because the SQL Server one brings the two Microsoft-licensed binaries through `Eolent.Kernel.Data.SqlServer` (ADR 0005 extends its exception to that package, decided 2026-12-01). With these packages, add-ons can run their data contract on both providers;
- `templates/README.md` and comments that use Parties as the example keep doing so, since it is still the reference module, but they link to its repository;
- `CHANGELOG.md` says where the packages went.

`eolent-react`:

- remove `packages/parties`, `packages/invoicing`, `apps/erp-sample` and its end-to-end job;
- the generated API types for Parties and Invoicing come from the OpenAPI golden file of `samples/erp`. Each add-on's .NET repository gets its own small test host that writes that module's OpenAPI golden file. The add-on's React repository generates its types from the golden file of the matching .NET release.

This hub:

- **ADR 0013** "Add-on modules in their own repositories", amending ADR 0001 (repository list), ADR 0004 (repository naming, lockstep per repository, the compatibility cost) and ADR 0005 (`Eolent.Kernel.Testing` becomes a published test-only package);
- `docs/architecture.md`, `docs/module-author-guide.md` (the reference module is Parties, in `eolent-parties-dotnet`), `docs/using-with-coding-agents.md`, `docs/roadmap.md`, `llms.txt`, `docs/free-and-commercial.md` (a commercial add-on uses the same catalog mechanism with its own catalog);
- `modules/catalog.json` and its schema.

## Phases

Each phase is one or a few small PRs. The order is chosen so that `main` of every repository builds at every step, and so that no package version is published from two repositories.

| # | Repository | What | Done when |
|---|---|---|---|
| 0 | hub | This plan | Merged |
| 1 | hub | ADR 0013, catalog schema, empty catalog, validation | `npm run validate` checks the catalog |
| 2 | eolent-dotnet, eolent-react | Prepare: Parties and Invoicing no longer packed or released from the kernel repositories, test-only data module for the kernel data tests, `Eolent.Kernel.Testing` and `Eolent.Kernel.Testing.Data.*` as test-only packages, a scratch build of Parties and Invoicing against the **packed** kernel packages and fixes for anything internal they used | Parties and Invoicing build in a folder with no project reference to the kernel |
| 3 | eolent-dotnet, eolent-react | Release kernel `0.2.0-alpha.1`, which includes phase 2 and neither Parties nor Invoicing | On nuget.org and npm |
| 4 | new: eolent-parties-dotnet | Create from `eolent-dotnet` with history (`git filter-repo` on the Parties paths), package references to the released kernel, CI, release workflow, trusted publisher, ReviewBot gate registration, repo settings | CI green, Parties released from the new repository |
| 5 | new: eolent-invoicing-dotnet | Same for Invoicing | CI green, Invoicing released |
| 6 | new: eolent-parties-react, eolent-invoicing-react | Same for the React packages | CI green, packages released from the new repositories |
| 6b | new: eolent-erp-sample-dotnet, eolent-erp-sample-react | `samples/erp` and `apps/erp-sample` with history, on the released add-on packages; the end-to-end tests run the app against the host | CI green including the end-to-end tests |
| 7 | eolent-dotnet, eolent-react | Remove the moved code, CI jobs and samples. Update CHANGELOG and READMEs | Kernel CI green without them |
| 8 | hub | Catalog entries for Parties and Invoicing; doc updates listed above | Merged |
| 9 | eolent-dotnet | `module search / info / install`, MCP tools, a catalog snapshot in the tool package, tests against a local feed with the two add-ons | `eolent new Acme && eolent module install invoicing` gives an application that builds, migrates and serves invoices |
| 10 | new: eolent-claude-plugin, add-on repos | The marketplace, the `eolent` plugin and its CI (including the catalog check), the per-module skills in the add-on repositories, the hub docs and `llms.txt` that point to it | `/plugin install eolent@eolent-claude-plugin` works in a fresh application |
| 11 | — | Proof: a fresh agent run, as in the RealWorld runs. The prompt is "I am building an app for a small agency, I need customers and I need to issue invoices", from an empty folder | The agent finds and installs the modules without being told their names. Cost and mistakes are recorded |

Phases 4 to 6 **copy** the history; nothing is deleted from the kernel repositories until phase 7, after the new repositories have released, so there is no moment when a module has no releasable home. Phases 4 to 6 must not run in parallel with feature work on Parties or Invoicing in `eolent-dotnet` / `eolent-react`. A change merged there after the history is cut is lost. The window is announced, and open PRs on those paths are merged or closed first.

## Risks

- **Cross-repository changes are no longer atomic.** A kernel change that breaks Invoicing is found only when Invoicing updates. Mitigation: each add-on repository has a nightly GitHub Actions job that checks out the kernel's `main`, builds it from source, and builds and tests the add-on against it instead of the released packages. A break opens or updates one issue in the add-on repository. It does not fail any kernel PR, and the kernel repositories stay unaware of add-ons (decision 4).
- **More repositories to maintain.** There are four now and six or more with Kotlin, each with CI, ReviewBot, releases and settings. Mitigation: one repository template (`eolent/eolent-addon-dotnet-template`) with the workflows, settings and `AGENTS.md` skeleton, so a new add-on repository is one command.
- **The catalog can drift from the packages.** Mitigation: the catalog check downloads the named package version and compares its `module.json` (name, dependencies, version) with the entry.
- **Agents may still copy code instead of installing.** Mitigation: the template's `AGENTS.md` says "a business capability is a module: search the catalog first", and phase 11 measures it.

## Decisions

Recorded 2026-12-01.

1. **Repository names: module first**, `eolent-<module>-<stack>` (for example `eolent-invoicing-dotnet`). A module's repositories sit together in a list.
2. **Anything built on top of an add-on gets its own repositories.** The ERP sample becomes `eolent-erp-sample-dotnet` and `eolent-erp-sample-react` (phase 6b), not part of Invoicing.
3. **No pre-release feed.** Add-ons build only against released kernel versions. A kernel change that an add-on needs is released first; while the major version is `0` that is one more alpha. The only build from unreleased source is the nightly job in decision 4, and it publishes nothing.
4. **The nightly "add-on against kernel `main`" job runs in GitHub Actions in each add-on repository**, not in the kernel repositories, and reports a break as an issue there.
5. **The Claude Code plugin marketplace has its own repository**, `eolent/eolent-claude-plugin`. The plugin is software people install, while the hub is the contract and holds no code. This keeps skill fixes out of the hub's `standards-vN` tags and lets the plugin release at its own pace. The per-module skills already live in the add-on repositories, so the marketplace is only a list. A CI check against the hub catalog keeps the two in step.
