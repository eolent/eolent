# Module catalog

[`catalog.json`](catalog.json) lists the **add-on modules** an Eolent application can install, such as Parties and Invoicing. Its format is [`catalog.schema.json`](catalog.schema.json). The decision behind it is [ADR 0013](../docs/adr/0013-add-on-modules.md), and the plan is [docs/plans/add-on-modules.md](../docs/plans/add-on-modules.md).

It lists Parties, Invoicing, Approvals and Payments, each with a .NET and a React implementation in its own repositories (`eolent-parties-dotnet`, `eolent-parties-react`, `eolent-invoicing-dotnet`, `eolent-invoicing-react`, and so on); Payments has a .NET implementation only until its screens are built (`eolent-payments-dotnet`). Once released, it also lists Rates and Party checks, each with .NET, React and Kotlin implementations, and a Kotlin implementation of Parties (`eolent-parties-kotlin`). Fiscal CZ (EET 2.0: a sidecar with .NET and React implementations and no dependency on another add-on, [ADR 0030](../docs/adr/0030-fiscal-cz-contact-payments-own-outbox-sidecar-only.md)) is added in the pull request that follows its first release; that pull request stays a draft until then, and its kernel ranges are confirmed against the released packages before it is merged. The Kotlin entries name Maven coordinates (group `com.eolentislabs.eolent`) and the module's Spring Boot auto-configuration class. Like the kernel, they share one version for all of Eolent ([ADR 0024](../docs/adr/0024-one-version-for-all-of-eolent.md)). The entries of Parties and Invoicing name the kernel range of `0.2.0-alpha.6`, the first release under that rule (their earlier releases from their own repositories, `0.2.0-alpha.1` and `0.2.0-alpha.2`, were on their own version line); Approvals, Payments, Rates, Party checks and the Kotlin implementations name `0.2.0-alpha.9`, their first release.

## Who reads it

- **Planned (phase 9 of the plan, not built yet):** the `eolent` command line and its MCP server. `eolent module search` / `search_modules` will match a request against `summary` and `keywords`, and `eolent module install` / `install_module` will use the rest of an entry. The tool will ship a snapshot of this file, and `--catalog` will name another one, for example a private catalog of commercial modules.
- Coding agents and people looking for a module.

## An entry

| Field | Meaning |
|---|---|
| `name` | The module name, as in its manifest |
| `displayName`, `summary`, `keywords` | What the module lets an application do, in the words a person would use to ask for it |
| `contract` | The PRD and ERD: a path in this hub, or an https URL for a module whose contract lives elsewhere |
| `dependencies` | Other add-ons it needs, each with a version range checked against that module's manifest `version`. It must agree with the module's manifest. The add-on's CI will check that agreement from phase 4; the hub cannot, since the manifests live in the add-on repositories |
| `licence` | SPDX expression of its packages |
| `settings` | Settings the application fills in after installing |
| `agentGuide` | The module's guide for coding agents, inside its packages |
| `implementations.<stack>` | For `dotnet`, `react`, `kotlin` or `java`: the repository, the package, the supported `kernel` range, the `module` the installer registers and, for a backend, the `endpoints` method. Optional `settingNames` maps a module setting from `settings` to this stack's own key when the stack spells it differently |

## Rules

- An entry is added in a hub pull request right after the first release of the add-on, and only for a module whose CI passes on a released kernel.
- The repository of an Eolent add-on is named `eolent-<module>-<stack>`.
- `npm run validate` checks the file against the schema. It also checks that names are unique, that every dependency is in the catalog and has no cycle, that contract paths exist in this hub, and that every version range is well formed, that a repository URL has no trailing `.git` or `/`, and that Eolent repository names follow the rule above (`scripts/catalog-checks.mjs`).

## The API path registry

[`operations.json`](operations.json) (and its table, [docs/api-paths.md](../docs/api-paths.md)) lists every API operation of the kernel modules and the catalogued add-ons, generated from the versions pinned in [`registry-inputs.json`](registry-inputs.json). A release enters it through a pull request that moves its pin and runs `node scripts/registry/generate.mjs`. `node scripts/registry/check.mjs` fails on a duplicate or shadowed route, a duplicate `operationId`, permission, event or error code, a .NET/Kotlin difference, or an add-on path under a name in [`reserved-names.json`](reserved-names.json). An add-on's CI runs it with its own manifest swapped in (`--manifest module.json --stack dotnet`). See [the plan](../docs/plans/api-path-registry.md). A repository runs it with one line: `node hub/scripts/registry/check-repo.mjs --stack dotnet` (or `kotlin`), from a checkout of the hub at its pinned commit, which finds the repository's manifests and swaps them in.
