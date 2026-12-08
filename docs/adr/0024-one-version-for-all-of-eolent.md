# ADR 0024: One version for all of Eolent

- **Status:** Accepted
- **Date:** 2026-12-08
- **Amends:** [ADR 0004](0004-naming-and-versioning-conventions.md) (versioning), [ADR 0013](0013-add-on-modules.md) (the version line of each add-on repository)

## Context

[ADR 0013](0013-add-on-modules.md) gave each add-on repository its own version line. The kernel repositories (`eolent-dotnet`, `eolent-react`, `eolent-kotlin`) already release together with one version, and the .NET and the React repository of one add-on release together too. But an add-on and the kernel moved on separate numbers.

By `0.2.0-alpha.6` of the kernel, Parties and Invoicing were at `0.2.0-alpha.2`. Their next release would have been `0.2.0-alpha.3`, built on the kit `0.2.0-alpha.6`. Each such pair needs a row in a version table to be understood. With two add-ons, each one or two alphas behind, the separate lines bought little and cost readers a lookup every time.

## Decision

1. **One version for everything Eolent publishes.** The kernel packages of every stack and the packages of every add-on of the Eolent organisation share one version number per release. The Claude Code plugin pins that version too.
2. **Every kernel release releases the add-ons**, with the kernel's version, even when nothing in an add-on changed. The add-on is built and tested against that kernel release: `EolentKernelVersion` and the kit devDependencies name it, so they equal the add-on's version, except in a fix release (decision 3), where they stay at the kernel release the fix builds on. The kernel repositories release first; the add-ons follow once the kernel's packages are on nuget.org and npm. Within an add-on, the .NET repository releases before the React one, as before.
3. **A fix between two kernel releases** takes the version of the last kernel release with one more prerelease number: `0.2.0-alpha.6.1` after `0.2.0-alpha.6`, then `0.2.0-alpha.6.2` for a second fix, and so on. NuGet and npm sort them after `0.2.0-alpha.6` and before `0.2.0-alpha.7`. From `1.0.0` on, a fix takes the next patch number (`1.0.1` after `1.0.0`), and the next release of all of Eolent takes a number above every number any Eolent repository has used, so the kernel skips `1.0.1` rather than give it a second meaning (decision 4). Every version number means one release of Eolent or one fix of one add-on, never both.
4. **Numbers are skipped, not filled in.** An add-on whose last release is older jumps to the kernel's version (Parties and Invoicing go from `0.2.0-alpha.2` to `0.2.0-alpha.6`); the skipped versions never exist for it, and its changelog says so.
5. **Unchanged:** lockstep within a repository, the manifest `version` equal to the packages' version, and the version ranges in manifests and in the module catalog ([ADR 0004](0004-naming-and-versioning-conventions.md)). Third-party modules version themselves independently.

## Consequences

- **The version says what goes together.** An application uses one number for the kernel and the add-ons, and the add-ons' version tables only repeat it.
- **More releases.** Every kernel release adds two release approvals per add-on (its .NET and its React repository), also when the add-on did not change.
- **A kernel change that breaks an add-on blocks the release of all of Eolent** until the add-on is fixed. The nightly job of each add-on against the kernel's `main` ([ADR 0013](0013-add-on-modules.md)) shows such a break before the release.
- **The compatibility matrix of [ADR 0013](0013-add-on-modules.md) stays**, for applications that mix versions and for third-party add-ons, but the Eolent add-ons fill it with one row per release.
