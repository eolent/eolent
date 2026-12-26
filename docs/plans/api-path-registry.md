# One list of every API path of the kernel and the add-ons

Status: Proposed (2026-12-26; decision 4 answered by David the same day). Asked by David on 2026-12-26 after the first 0.2.0-alpha.16 add-on release PRs showed that the kernel's new people lookup, `GET /api/v1/people`, and the Parties module's `GET /api/v1/people` could not be in one host (renamed to `/api/v1/user-lookup`). Decisions in section 3 are proposed with a recommendation each and wait for David.

## 1. Why

A host refuses to start when two of its modules declare the same method and path ("declared by both identity and parties"). That check is right, and it is the only one: it runs when a host loads its modules together, and nothing in the release path ever loads the kernel together with every add-on.

- The kernel's own sample host has no Parties, and Parties' tests have no Identity, so both were green.
- The first place the two met was a CRM host, after both had been tagged. A published version cannot be changed, so the fix is a new version of the kernel, of the kit and of every add-on.
- The same can happen to an `operationId`, a permission name, an error code or an event name, which are also global.

Each module already writes down what it declares in its manifest (`module.json`: `operations` with method, path, `operationId`, permission and tenancy, plus `permissions`, `events`, `errors`, `entities`). What is missing is one place that holds all of them at once, and a check on that place.

## 2. What the plan builds

**One generated list, owned by the hub.** `modules/operations.json` (the machine-readable list) and `docs/api-paths.md` (the same as a table, for people and for `search_docs`): one row per operation of the kernel modules and of every catalogued add-on, with the module, the method, the path, the `operationId`, the permission, the tenancy and the versions of the implementations it was read from.

- It is **generated, never edited by hand**. The manifests stay the source of truth, because a hand-kept list drifts from the code on the first forgotten edit. The generator reads each manifest at the version the catalog names (`modules/catalog.json` already has the repository, package and kernel range of every module) and at the kernel's latest release or release candidate.
- The kernel's modules (identity, tenants, audit, jobs, settings, webhooks, files, mail, localization) are part of the list, from eolent-dotnet; the Kotlin implementation's manifests are read as well and must declare the same operations (the same row, two sources).

**One check on the list** (`pnpm check:registry` in the hub, run by CI on every pull request that touches the catalog, the spec or the list, and nightly). It fails on:

1. the same method and path in two modules, **after normalising path parameters** (`/people/{personId}` and `/people/{id}` are the same route);
2. a static segment that shadows a parameter of another module (`/users/lookup` next to `/users/{userId}`), which routers resolve in a way no module author expects;
3. the same `operationId`, permission name, event name or error code in two modules;
4. an operation that one implementation declares and another does not (.NET against Kotlin);
5. a module that declares a path in a prefix the spec reserves for the kernel (section 3, decision 3).

**The check runs where the damage would be done**, not only in the hub:

- **Every add-on repository's CI** runs the same check with its own manifest swapped into the list, against the hub commit it pins (`hub-ref.txt`), so a new path that another module owns fails on the pull request that adds it.
- **The kernel's release pull request** runs it with the candidate kernel's manifests and the newest catalogued add-ons. This is the case that would have caught alpha.16.
- **The release checklist** gets one line: the registry check is green for the versions being released.

## 3. Decisions to take

| #   | Question                                                                      | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Where does the list live?                                                     | **The hub** (the contract already lives there: spec, conformance, catalog, ADRs; every repository already pins a hub commit). Not a repository of its own: a third place to keep in step, and nobody would be made to update it.                                                                                                                                                                                                                                                                                                                                                                          |
| 2   | Generated or hand-written?                                                    | **Generated** from the manifests, committed, with a CI check that the committed file equals what the generator makes (as the OpenAPI golden files are checked).                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 3   | A rule about prefixes?                                                        | **Yes, for new paths only.** A module's resources live under `/api/v1/<its resource names>`; the kernel reserves the names of its own resources and helper endpoints (`users`, `roles`, `departments`, `user-lookup`, `me`, `audit-logs`, `jobs`, `settings`, `webhook-subscriptions`, `files`, ...) in the spec. Existing paths stay as they are; the check only refuses a new path that another catalogued module already owns, or that sits in a name the kernel reserves. A stricter rule (every module under its own prefix, `/api/v1/parties/people`) would break shipped APIs and is not proposed. |
| 4   | Blocking or advisory?                                                         | **Blocking everywhere from the first day** (decided by David, 2026-12-26): in the hub, in the release pull requests and in every add-on's ordinary pull requests; no advisory period.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 5   | Modules that are not catalogued (a company's own, a draft such as Fiscal CZ)? | The check can take extra manifests: the hub reads catalogued modules, an application's CI passes its own (`eolent check registry --manifest ...`), so a company's module is checked against the kernel and the catalog the same way. Drafts are in the list from the day they are in the catalog as drafts.                                                                                                                                                                                                                                                                                               |

## 4. Steps

| Step | Where                                    | Content                                                                                                                                                                                                                                             |
| ---- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R0   | hub                                      | This plan merged.                                                                                                                                                                                                                                   |
| R1   | hub                                      | The generator (`scripts/registry/`, Node, no new dependency) and the check; the first `modules/operations.json` and `docs/api-paths.md`; the check in CI and nightly. The first run lists today's clashes, if any, as known exceptions with a date. |
| R2   | hub                                      | The spec section on reserved names and on uniqueness of paths, `operationId`s, permissions, events and error codes across modules; the release checklist line.                                                                                      |
| R3   | eolent-dotnet, eolent-kotlin             | The kernel's release pull request runs the check with the candidate manifests; a test per implementation that the manifests are what the sample serves is already there.                                                                            |
| R4   | every add-on repository (dotnet, kotlin) | CI step: fetch the list at the pinned hub commit, swap in this repository's manifest, run the check (blocking from the first day, decision 4). One shared script in the hub, called by one line per repository.                                     |
| R5   | eolent-dotnet CLI                        | `eolent check registry` for an application's own modules (decision 5), later; the MCP server's `list_operations` already reads the manifests of the host and could name the owner of a clashing path.                                               |

R1 and R2 are one pull request each and need no release. R3 and R4 are CI changes only; they do not change any package, so they do not wait for a version.

## 5. Not in this plan

- Renaming any path that already shipped (only the `/api/v1/people` lookup, which this plan's trigger renames to `/api/v1/user-lookup` before any other module depends on it).
- A runtime registry or a service; the list is a build-time file.
- Checking request and response schemas across modules (the OpenAPI golden files of each module do that for the module itself).
