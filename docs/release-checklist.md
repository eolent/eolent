# Release checklist

> **Status:** first version. The release process, publishing workflows, SBOM and signing are built later, and this checklist is refined then. Until the first release, it is a list of gates that must be checked by hand.

A release is a version tag of a repository (`eolent`, `eolent-dotnet`, `eolent-react`, `eolent-kotlin`) and the packages published from it (NuGet, npm, Maven Central). The maintainer who prepares the release works through this list and records the result in the release notes. A step that does not apply is marked as such, not skipped silently.

## 1. Before a release is published

- [ ] **Trademark gate.**
  - **Alpha versions (`-alpha.N` only):** the package names and organisation names are reserved on NuGet, npm and GitHub, and for `eolent-kotlin` the Maven Central namespace `com.eolentislabs` is verified in the Central Portal. Trademark clearance is **not** required. The maintainer decided this on 2026-11-25 (decision Q2 in the maintainer's private go-live planning notes): the company name is considered strong enough, and the attorney track continues in parallel. The risk is accepted: a rename later costs more with each published alpha. Alpha packages are tagged as prereleases (NuGet prerelease version, npm tag `next`, never `latest`). The `latest` tag is first set by the first stable release.
  - **Every other version (`-beta.N`, `-rc.N`, and stable `0.1.0` and later):** the trademark clearance for the name is done. Nothing else is published to NuGet, npm or Maven Central under the name before then. Allowing beta or rc before clearance needs a new decision recorded here.
- [ ] **Scope.** The release matches the milestone it claims. Anything outside it is marked as not included in the release notes.
- [ ] **The default branch is green.** All required checks pass on the commit that is tagged (`validate`, `DCO sign-off`, `Runner self-test`, `ReviewBot` (a GitHub app check, not a workflow in this repository), and the code repositories' own checks).

## 2. Licence re-check

[ADR 0005](adr/0005-technology-choices-and-dependency-policy.md) requires dependency licences to be checked when a dependency is added and re-checked before each release. The maintainer who prepares the release runs the re-check.

- [ ] Run the licence scan of the repository in CI and read its result. A repository that has run a scan job since its bootstrap must have that job green. Before bootstrap, or where the repository has no runtime dependencies, record that in the release notes and check each dependency's licence by hand. Every runtime dependency is permissive (Apache-2.0, MIT, BSD or similar, including the PostgreSQL licence) and allows redistribution in a commercial product, except the named exceptions that ADR 0005 records: for optional, separate packages (today the two Microsoft-licensed binaries of the SQL Server package), and, as ADR 0014 adds, for the Jakarta EE API jars that every eolent-kotlin artifact needs at run time (`jakarta.annotation-api` and `jakarta.transaction-api`, each in the version accepted); say in the release notes which packages carry them.
- [ ] No dependency of a core package is copyleft, source-available or paid. Such a library is allowed only in an optional, separate package that users choose knowingly.
- [ ] Compare the dependency list with the table in ADR 0005. A new dependency is added to the table with its version, licence and exit option, in a pull request. A dependency whose licence changed since the last release is replaced or reviewed before the release.
- [ ] Record in the release notes: the date of the re-check, the repository commit, and the result (no change, or the changes made).
- [ ] The versions and licences in the ADR table are refreshed, since the table is a snapshot.

## 3. Specification and conformance

- [ ] The specification versions (manifest, API conventions, error format, tenancy, permissions, audit, events, localization) are the ones the release claims, and the changelog in `spec/README.md` has an entry for each change since the last release (for the first release, since the start of the changelog).
- [ ] The conformance suite passes against the release on every database the release claims to support. The result is attached to the release notes.
- [ ] The examples in `spec/examples/` validate, and `npm run validate` passes in `eolent`.
- [ ] No pull request that changes the specification is open and unmerged for this release.
- [ ] **The API path registry is green for the versions being released.** `modules/registry-inputs.json` pins the versions being released (the pull request that moved the pins is merged), and `npm run check:registry` passes in `eolent` ([plan](plans/api-path-registry.md)). The kernel's release pull request runs the same check with its candidate manifests.

## 4. Security and supply chain

- [ ] Known vulnerabilities of dependencies are checked, and none that affects the release is left open without a note.
- [ ] A software bill of materials is produced for each package. _(Built with the release process.)_
- [ ] Packages are signed. _(Built with the release process.)_ For Maven Central (`eolent-kotlin`): every published file carries a PGP signature, made in the release workflow with the key of its `release` environment, whose public key is on a key server Maven Central reads; the Central Portal refuses a bundle without them.
- [ ] Where the repository is public, the build origin of the packages is attested (GitHub artifact attestation) by the release workflow.

## 5. Packages and documentation

- [ ] The versions follow [ADR 0004](adr/0004-naming-and-versioning-conventions.md), and packages depend on each other with compatible version ranges.
- [ ] For `eolent-kotlin` (from `0.1.0-alpha.1`, the first release that has these checks): the version in `gradle.properties` equals the tag, every module manifest carries it (`checkManifestVersions`), and the staged publication passes `tools/release/check-publication.py` (every published artifact with its sources and javadoc jars, POM metadata, checksums, and no MySQL or MariaDB driver among the dependencies, [ADR 0014](adr/0014-kotlin-spring-implementation.md) decision 5).
- [ ] The release notes list what changed, what broke, and what must be done to upgrade.
- [ ] The documentation and `llms.txt` describe this release.

## 6. After the release

- [ ] The tag is pushed and the packages are published from the tagged commit.
- [ ] The release notes are published, and the roadmap is updated.
- [ ] The website [eolentislabs.com](https://eolentislabs.com/) names the release where it pins one, in a pull request of [Eolentis-Labs/web](https://github.com/Eolentis-Labs/web). Today that is `eolent-kotlin` only: the short path on Java on the front page (`site/src/pages/index.astro`) pins the version, the commit its tag points at and the command line's SHA-256; step 5 of *To release* in that repository's [releasing](https://github.com/eolent/eolent-kotlin/blob/main/docs/releasing.md#to-release) says how, and is done after its step 4, once the artifacts are on Maven Central. The .NET short path names no version. Pages that name the version they were recorded or dated with (the tutorial, the alpha page) are left as they are.
- [ ] **The sales site [eolent.com](https://eolent.com/) shows the right status.** It reads NuGet when it is built and takes this repository's `modules/catalog.json` and `docs/commercial-add-ons.json` from `main`. In this order, after the packages are published:
  1. The catalog entry of a new module, and any change to the planned add-ons, are merged to this repository's `main` first (the site never sees a pull request branch on the live site).
  2. In the eolent.com site repository, run the build workflow (a scheduled run does it daily too). The build fails until a module that joined the catalog has a group and a plain-language text there; that is intended. A module whose package is not published stays off the grid.
  3. Open `/apps/` and the page of each module in this release, and check, for each module in the catalog and each planned module, that the site's status agrees with the registry: published if and only if the site says Alpha.
  4. If the release changes what the site says (a status, a free or paid line), update the statements table of the eolent.com site repository (`COPY-SOURCES.md`) in a pull request of that repository.
  5. Record in the release notes who did this and when.
- [ ] **The installations we run are on the release.** The Console of Eolent hosting always runs the latest published Eolent version, in step with `eolent-react`, `eolent-dotnet`, `eolent-kotlin` and the Claude plugin: it accepts only applications of its own Eolent version, and `eolent new` makes the newest, so a Console that stays behind refuses what the newest command line creates. After the release is published, in this order: (1) the plugin's pin of the command line is moved to the release; (2) the Console's repository follows the upgrade notes of the release in one pull request (`EolentVersion`, `.mcp.json`, `eolent.json`, the manifest, the lock files, the web project through `eolent-web upgrade`), and is deployed; (3) the first deployment of a new application made with the released command line is tried against it. A release is not finished while the Console is behind it. This step may be done by a person other than the one who prepared the release, but it is recorded in the release notes who did it and when.
- [ ] Anything found during the release that could not be fixed is recorded as an issue.
