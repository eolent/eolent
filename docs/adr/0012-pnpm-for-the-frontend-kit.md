# ADR 0012: pnpm for the frontend kit

- **Status:** Proposed
- **Date:** 2026-12-01

## Context

[ADR 0001](0001-repository-structure.md) lists `eolent-react` as a "pnpm monorepo of npm packages", and the repository has used pnpm since its first commit (R1, 2026-11-20). No decision record says why. This ADR writes the reasons down after the fact, so that the choice can be judged, and changed on purpose rather than by drift.

`eolent-react` publishes several `@eolent/*` packages, versioned in lockstep ([ADR 0004](0004-naming-and-versioning-conventions.md)), and holds a sample application and end-to-end tests next to them. Its checks lean on the package manager in three places:

- **The licence scan** ([ADR 0005](0005-technology-choices-and-dependency-policy.md), rule 4) lists the production dependencies of each published package with `pnpm licenses list --prod`, transitive ones included, and fails on a licence outside `allowed-licenses.json`.
- **The release gate** packs every package, checks the tarballs and installs them into an empty project (`pnpm check:packages`, `pnpm check:consumer`).
- **The scripts** run per package (`pnpm -r`, `pnpm --filter @eolent/api-client run generate`) and the SBOM step uses `pnpm dlx`.

## Decision

`eolent-react` uses **pnpm** as its package manager and workspace tool.

- The version is pinned in `packageManager` of the root `package.json`, and CI installs it with `pnpm/action-setup`, so a developer and CI run the same version.
- `pnpm-lock.yaml` is committed and CI installs with `--frozen-lockfile`, so a dependency cannot change without a reviewed lockfile change.
- `.npmrc` sets `save-exact=true` and `engine-strict=true`: versions are exact and an unsupported Node version fails the install.
- Workspace packages are listed in `pnpm-workspace.yaml` (`packages/*`, `apps/*`).

The reasons, in the order they weigh:

1. **Undeclared dependencies fail.** pnpm's `node_modules` exposes only what a package declares. A published package that imports something it did not list fails in the repository, not in a consumer's project. The consumer smoke test checks the same from the outside; pnpm catches it earlier.
2. **Per-package dependency trees.** `pnpm licenses list --prod` and `--filter` give the runtime tree of one package, which is what the licence policy needs. ADR 0005 (rule 4) has the pull request scan check the production dependencies of each workspace package, and its licence paragraph records one whole-tree confirmation made this way (`pnpm --filter @eolent/shell licenses list --prod`, for the four intl-messageformat packages). Where a dependency is not seen by that scan, its row says how its tree was checked by hand (oidc-client-ts).
3. **One tool for the workspace.** Running a script in every package, in one package, or in the packages that depend on one, needs no extra tool. Changesets works with it.
4. **A single, strict lockfile and an exact toolchain.** See the bullets above.

## Alternatives considered

- **npm workspaces.** Works with Changesets and needs no installation step beyond Node. It was not chosen mainly because its flat `node_modules` lets a package import an undeclared dependency; a per-package production listing is possible with `npm ls --omit=dev --workspace`, but the scan is written against pnpm's output. Switching is possible: the cost is a new lockfile, a rewrite of the scan helper (`scripts/licences.ts`) and the CI and release workflows.
- **Yarn.** No advantage over pnpm for this repository, and a second set of conventions (Berry or Classic) to choose between.
- **Bun.** Not evaluated in depth; the kit's tests, build scripts and CI run on Node, and nothing asked for a second runtime.

## Consequences

- Contributors need pnpm. Corepack (`corepack enable`) reads `packageManager` and installs the pinned version; `CONTRIBUTING.md` and `AGENTS.md` use `pnpm` throughout.
- The licence scan depends on the output of `pnpm licenses list`. It must fail closed on output it does not understand (the scan helper already does, with tests).
- A switch to another package manager is a change to the release gate and the licence scan, so it needs an ADR of its own, not a quiet edit.
- The other Eolent repositories are not affected: `eolent-dotnet` uses NuGet ([ADR 0001](0001-repository-structure.md)).
- If the maintainer rejects this ADR, pnpm stays in use until a replacement ADR is accepted; rejecting the record does not change the repository. The maintainer owns the reconsideration. The natural time is when the licence scan or the release gate is next reworked, since a change of package manager touches both anyway; there is no fixed date.
- The facts about eolent-react above (`packageManager`, `.npmrc`, `--frozen-lockfile`, `scripts/licences.ts` and its tests, `pnpm check:packages` and `pnpm check:consumer`, the wording of `CONTRIBUTING.md` and `AGENTS.md`) were read from that repository on 2026-12-01 and live there, not here; they should be re-read before the ADR is accepted.
- Open: the decision has not been reviewed against the alternatives with measurements (install time, disk use). The reasons above are about correctness of the checks, not speed.
