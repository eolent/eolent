# Module catalog

[`catalog.json`](catalog.json) lists the **add-on modules** an Eolent application can install, such as Parties and Invoicing. Its format is [`catalog.schema.json`](catalog.schema.json). The decision behind it is [ADR 0013](../docs/adr/0013-add-on-modules.md), and the plan is [docs/plans/add-on-modules.md](../docs/plans/add-on-modules.md).

The catalog is empty until the first add-on repository releases (phases 4 to 6 of the plan). Until then, Parties and Invoicing are still inside `eolent-dotnet` and `eolent-react`.

## Who reads it

- The `eolent` command line and its MCP server. `eolent module search` / `search_modules` match a request against `summary` and `keywords`, and `eolent module install` / `install_module` use the rest of an entry. The tool ships a snapshot of this file, and `--catalog` names another one, for example a private catalog of commercial modules.
- Coding agents and people looking for a module.

## An entry

| Field | Meaning |
|---|---|
| `name` | The module name, as in its manifest |
| `displayName`, `summary`, `keywords` | What the module lets an application do, in the words a person would use to ask for it |
| `contract` | The PRD and ERD: a path in this hub, or an https URL for a module whose contract lives elsewhere |
| `dependencies` | Other add-ons it needs, each with a version range checked against that module's manifest `version`. It must agree with the module's manifest |
| `licence` | SPDX expression of its packages |
| `settings` | Settings the application fills in after installing |
| `agentGuide` | The module's guide for coding agents, inside its packages |
| `implementations.<stack>` | For `dotnet`, `react` or `java`: the repository, the package, the supported `kernel` range, the `module` the installer registers and, for a backend, the `endpoints` method |

## Rules

- An entry is added in a hub pull request right after the first release of the add-on, and only for a module whose CI passes on a released kernel.
- The repository of an Eolent add-on is named `eolent-<module>-<stack>`.
- `npm run validate` checks the file against the schema. It also checks that names are unique, that every dependency is in the catalog and has no cycle, that contract paths exist in this hub, and that Eolent repository names follow the rule above (`scripts/catalog-checks.mjs`).
