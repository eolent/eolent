# ADR 0001: Repository structure

- **Status:** Accepted
- **Date:** 2026-11-18
- **Amended:** 2026-12-01 by [ADR 0013](0013-add-on-modules.md): add-on modules, the applications built on them and the Claude Code plugin marketplace have their own repositories; `eolent-dotnet` no longer holds business modules or the ERP sample

## Context

Eolent combines a language-neutral specification, a C# reference implementation, a React frontend kit and, later, implementations in other languages. These use different toolchains (.NET, pnpm, Maven or Gradle), different package registries (NuGet, npm, Maven) and different release cadences. A single monorepo for everything would mean slow CI, noisy dependency tooling and a high barrier for contributors who only touch one part. It would also make each repository a less focused context for AI coding agents.

## Decision

Use a small number of repositories, split by toolchain and release cadence, with the specification at the centre:

| Repository | Contents |
|---|---|
| `eolent/eolent` | Language-neutral hub: specification, conformance suite, documentation, roadmap, architecture decisions |
| `eolent/eolent-dotnet` | C# reference implementation: the kernel and the platform modules (one .NET solution, versioned in lockstep), CLI, templates, a minimal sample |
| `eolent/eolent-react` | pnpm monorepo of npm packages for the frontend kit: the kernel packages and the platform modules |
| `eolent/eolent-<module>-<stack>` | One add-on module for one stack, for example `eolent-invoicing-dotnet` and `eolent-invoicing-react` ([ADR 0013](0013-add-on-modules.md)) |
| `eolent/eolent-erp-sample-<stack>` | Applications built on add-on modules |
| `eolent/eolent-claude-plugin` | The Claude Code plugin marketplace and the `eolent` plugin |
| `eolent/.github` | Organisation profile and shared community files |
| `eolent/eolent-kotlin` | Kotlin and Spring Boot implementation ([ADR 0014](0014-kotlin-spring-implementation.md)) |
| `eolent/eolent-node` | Added only after the specification is stable |

The flagship repository is language-neutral because the contract is the product. Implementations are named by language, so adding another does not force a rename.

## Consequences

- Cross-repository changes are not atomic. The specification, a generated API client and a sample application that runs the frontend against the backend in CI mitigate this.
- Each repository has its own `AGENTS.md`, CI and release process.
- Package names use the `Eolent.*` and `@eolent/*` namespaces from the first commit.
