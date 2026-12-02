# ADR 0015: The compiled-type architecture check is our own, on System.Reflection.Metadata

- **Status:** Proposed
- **Date:** 2026-12-02

## Context

`Eolent.Architecture` (eolent-dotnet) is the architecture rules library that applications reference for their own architecture tests ([ADR 0004](0004-naming-and-versioning-conventions.md), [ADR 0009](0009-cross-module-references.md)). Besides the project-graph rules and the compile-time banned-namespace analyzer, it has one check of compiled code: `TypeRules.Violations(assembly, bannedNamespaces, inNamespace?)` returns the types of a layer assembly that depend on a namespace the layer bans. It is the second line behind the analyzer, which reports a banned namespace where code names it in an expression but not, for example, one that came in through a project reference.

That one method is built on **NetArchTest.Rules 1.3.2** (MIT, [ADR 0005](0005-technology-choices-and-dependency-policy.md) licence table, adopted 2026-11-20). The library is effectively abandoned:

- the last release is from May 2021, the last commit from July 2023, and 25 issues are open;
- it is not only a test concern of this repository: `Eolent.Architecture` references it without `PrivateAssets`, so it is a NuGet dependency of the published package and reaches every application that takes it. The "not shipped" in the ADR 0005 licence-table row ("architecture tests only") was inaccurate: the package is test tooling, but it is shipped in the sense that matters here, as a dependency of what users install. This ADR corrects that row (see Consequences);
- the maintainer reports it as the one package whose NuGet signature-check problem a central pin cannot repair: the other transitive packages were moved to current versions by pinning (eolent-dotnet#189), but a pin needs a newer release to point to, and NetArchTest has none. The exact failure (which package, which NU error) is not recorded here and is written into the implementation pull request; the decision does not rest on this reason, the first two are enough.

NetArchTest brings **Mono.Cecil** (0.11.3 or later), a transitive dependency of ours today. Cecil's last release is 0.11.6 of October 2024, so it is slow-moving too.

The use is small: one predicate (a type has a dependency on a namespace), used from three places (the repository's own tests, a proof test on fixture types, and the `eolent-saas` template's architecture test). The package's public surface of ours, `TypeRules.Violations`, does not expose any NetArchTest type (rule 3 of ADR 0005 is met), so the library can be replaced without changing a caller.

## Decision

`TypeRules.Violations` is **implemented in `Eolent.Architecture` itself, on `System.Reflection.Metadata`**, and the dependency on NetArchTest.Rules is removed. No package is added: `System.Reflection.Metadata` is part of the .NET runtime. Mono.Cecil leaves the dependency tree with NetArchTest.

The check reads the assembly's file and collects, for each type, the namespace of every type it names:

- base type, interfaces, generic parameter constraints and attributes;
- field, property and event types, and the signatures of methods and their parameters, including attributes on them;
- local variables, catch types, and every type, method or field that a method body refers to (the IL is scanned for its metadata tokens), including generic arguments;
- types the compiler generates inside another type (closures, state machines: names starting with `<`) count for the type that contains them.

A type violates the rule when one of these namespaces equals a banned namespace or lies below it (`System.Net.Http` bans `System.Net.Http.Headers` but not `System.Net.HttpClientFake`). NetArchTest, as far as we know, matches on a name prefix (to be confirmed against its source in the implementation pull request), so ours may accept a few names that it rejected. The signature of `TypeRules.Violations` does not change. **Behaviour change:** the assembly must have a file on disk (`Assembly.Location`); a dynamic or in-memory assembly makes the method throw `ArgumentException`, where NetArchTest accepted it. Every caller we know loads layer assemblies from files (the repository tests, the `eolent-saas` template), so none is affected, and the upgrade note names it.

Not covered, as before: dependencies that exist only as attribute argument values (`typeof(X)` in an attribute) and dependencies through reflection or strings. The analyzer and the project-graph rules are the other lines.

### Proof

The behaviour is pinned by tests in `tests/Eolent.Architecture.Tests`, one fixture type per way of depending on a namespace (base type, interface, field, generic argument, parameter, local variable and call, static call, lambda, async method, catch clause, event, nested type, generic constraint) and a clean one; the test asserts the exact list of flagged types. The existing test that scans every real layer assembly of the repository keeps running. A prototype of this change passes all 60 tests of that project (eolent-dotnet, branch `proto/own-type-rules`, not yet a pull request).

## Alternatives considered

- **Keep NetArchTest.** Works today, but is the unmaintained package this ADR is about, and it is the one our users receive. Rejected.
- **ArchUnitNET** (`TngTech.ArchUnitNET`, 0.13.x, Apache-2.0). Maintained (releases in December 2025) and the strongest candidate among libraries. Not chosen because we use one predicate of a full rule DSL and architecture model; it is still 0.x, so its API may move; and it depends on `CycleDetection`, `Equ`, `JetBrains.Annotations` **and Mono.Cecil**, so it adds three packages for every user and does not remove Cecil. Exit option if our own check ever becomes a burden: use ArchUnitNET behind the same `TypeRules.Violations`.
- **Our own check on Mono.Cecil.** Cecil is easier to write against than raw metadata. Not chosen because it would become a direct, shipped dependency of slow-moving upkeep, where `System.Reflection.Metadata` is maintained with the runtime and adds nothing to install. If the metadata approach proves too costly to extend, moving to Cecil behind the same method is a contained change.

## Consequences

- **Our code to maintain:** about 250 lines (the metadata walk, an IL opcode table built from `System.Reflection.Emit.OpCodes`, a signature type provider). Its tests are the fixtures above; a new kind of dependency found later gets a fixture first.
- **Fewer packages for every user:** NetArchTest.Rules and Mono.Cecil no longer come with `Eolent.Architecture`. The check in `build/check-architecture-package.sh` that those DLLs are not copied into a layer's output stays, now guarding against a regression.
- **ADR 0005 changes, carried by one pull request:** the one that accepts this ADR (this pull request, once the maintainer accepts it) amends ADR 0005 in the same change, so the table is never left saying "not shipped" about a removed package. The NetArchTest.Rules and Mono.Cecil rows become "Removed (ADR 0015)", and the rows' "tests only / not shipped" wording is corrected as stated above; the NetArchTest row's exit option ("hand-written tests over the project graph") is superseded by this ADR; `license-overrides.json` of eolent-dotnet loses its NetArchTest entry, and the central Mono.Cecil pin of eolent-dotnet#189 is removed with the package. The AGENTS.md, README and `build/layer-rules/README.md` mentions of NetArchTest in eolent-dotnet are reworded in the same pull request.
- **Release note:** an application that used `TypeRules` keeps the same signature and results for assemblies loaded from files; one that passes a dynamic or in-memory assembly to `TypeRules.Violations` now gets an `ArgumentException` (see Decision). An application that referenced `NetArchTest.Rules` only through `Eolent.Architecture` (without its own reference) and uses it directly stops compiling until it adds its own reference, a breaking change for those applications; the upgrade note and the changelog of the release say both.
- **Differences to check in review:** the namespace matching described above (our rule is exact at namespace boundaries; if NetArchTest does match on a prefix, as we believe but have not confirmed, ours is more lenient at the edges and flags fewer names, never more), and the treatment of compiler-generated types, which NetArchTest handled in its own way. No comparison run against NetArchTest on the same real assemblies has been done yet; it is a step of the implementation pull request.

## Review

Proposed for the maintainer's decision. Acceptance waits for the comparison run against NetArchTest on the repository's real assemblies and on the fixtures, listing every difference found (namespace prefix matching and compiler-generated types are the two cases expected to differ); the result is added here before the status changes. The ADR 0005 amendment (decision change) lands in the same pull request as the status change, as described in Consequences. The eolent-dotnet implementation pull request follows acceptance.
