# ADR 0014: A Kotlin and Spring Boot implementation

- **Status:** Accepted
- **Date:** 2026-12-01
- **Amends:** [ADR 0001](0001-repository-structure.md) (repository list), [ADR 0004](0004-naming-and-versioning-conventions.md) (Maven and Kotlin names), [ADR 0005](0005-technology-choices-and-dependency-policy.md) (rule 1: a second kind of named exception, for the Jakarta EE API jars; the JVM licence table lives here), [ADR 0006](0006-tenant-isolation-modes.md) (tier wording), [ADR 0013](0013-add-on-modules.md) (stack suffix), [architecture](../architecture.md) (database tiers per implementation)

## Context

The specification is the product; an implementation is one way to meet it. A second implementation tests that claim: anything in the specification that silently assumes .NET shows up when someone builds it again on another platform. A JVM backend also opens Eolent to teams who run Spring Boot.

ADR 0001 and `docs/multi-language.md` deferred further implementations until the specification is stable, and put Java after Node.js. The maintainer decided on 2026-12-01 to build a Kotlin and Spring Boot implementation now, with PostgreSQL and MySQL. A spike proved the approach on both databases before this record was written.

## Decision

1. **Repository** `eolent/eolent-kotlin`: public, Apache-2.0, pre-alpha until its first published release.
2. **Platform:** Kotlin on the JDK's current LTS release, Spring Boot (Spring MVC on virtual threads), Spring Data JPA on Hibernate with Hibernate's tenant column (`@TenantId`), Flyway migrations in plain SQL per database, Spring Modulith and ArchUnit for module and layer rules, Gradle. The exact versions are recorded in that repository (`gradle/libs.versions.toml` and the Spring Boot BOM), not here.
3. **Same contract, same checks.** The implementation passes the conformance suite of this hub, and its platform operations match the OpenAPI document of the platform operations that the React kit ships, `packages/api-client/openapi/platform.v1.json` in [`eolent-react`](https://github.com/eolent/eolent-react) (the same operations a deployment describes at `/openapi/v1.json`, [API conventions](../../spec/api-conventions.md)), so the kit works against it unchanged.
4. **Databases: tiers are per implementation.** Where an earlier record (for example ADR 0005 or ADR 0006) calls PostgreSQL and SQL Server "the tier 1 databases", it speaks of `eolent-dotnet`. In `eolent-kotlin`, PostgreSQL and MySQL are both tier 1: every change runs the shared data contracts and the conformance suite on both. SQL Server is not supported there for now. In `eolent-dotnet` the tiers stay as they are.
5. **No MySQL driver in an Eolent artifact.** Both MySQL JDBC drivers are copyleft: MySQL Connector/J is GPL-2.0 with the Universal FOSS Exception, and MariaDB Connector/J is LGPL-2.1. An Eolent artifact declares the driver only for compiling and testing, never as a runtime dependency. The application adds the driver itself. The licence check judges the runtime classpath of the published artifacts, so it never sees the driver.
6. **Names.** Maven group `com.eolentislabs.eolent`, artifacts `eolent-<name>` (for example `eolent-kernel`, `eolent-identity`), Kotlin packages `com.eolentislabs.eolent.<name>`. A module's layers are separate projects named `eolent-<module>-domain`, `-application`, `-contracts`, `-infrastructure` and `-api`, as in ADR 0004, plus the aggregate artifact `eolent-<module>`. The group uses `eolentislabs.com`, the domain the project owns, which Maven Central needs for verification.
7. **Add-on modules** for this stack are named `eolent-<module>-kotlin` (ADR 0013 said `-java`).

### Licence check for the JVM (ADR 0005 rule 4)

The licence check in `eolent-kotlin`'s CI (in place since its bootstrap, `./gradlew checkLicense`) judges the runtime classpath of every published artifact, transitive dependencies included, on every pull request. That is what enforces the rows below that say "not a dependency of an Eolent artifact": a published artifact that pulled Logback or AspectJ in would fail it.

Checked on 2026-12-01 against the licences in the published POMs of the versions resolved by the spike; rows added or corrected later give their own date. ADR 0005's rules apply unchanged; this table is its JVM counterpart.

| Library | Version checked | Licence found | Status |
|---|---|---|---|
| Spring Framework, Spring Boot | 7.1.0, 4.2.0 | Apache-2.0 | Adopted |
| Hibernate ORM | 7.4.15.Final | Apache-2.0 | Adopted |
| Flyway (core, PostgreSQL and MySQL support) | 12.11.0 | Apache-2.0 | Adopted |
| Jackson | 3.1.8 | Apache-2.0 | Adopted |
| Kotlin standard library and reflection | 2.4.20 | Apache-2.0 | Adopted |
| HikariCP | 7.1.0 | Apache-2.0 | Adopted (through Spring Boot) |
| SLF4J API | 2.0.20 | MIT | Adopted; Eolent artifacts log through SLF4J only |
| PostgreSQL JDBC | 42.7.14 | BSD-2-Clause | Adopted |
| Spring Modulith | 2.2.0 | Apache-2.0 | Adopted |
| springdoc-openapi | 3.2.1 | Apache-2.0 | Adopted |
| CloudEvents Java SDK | 5.1.0 | Apache-2.0 | Planned (events) |
| Spring Security (`spring-security-oauth2-jose` with `-core`, `-crypto` and `-oauth2-core`) | 7.2.0 (from the Spring Boot BOM) | Apache-2.0 (checked 2026-12-02 in the Maven Central POMs) | Adopted (bearer token verification in eolent-kernel-web, eolent-kotlin K3b: only the JWT decoder, not Spring Security's filter chain, so the order of the checks of `spec/permissions.md` section 1 stays in Eolent's request filter). Exit option: verify the JWT with Nimbus alone behind the kernel-web's `BearerAuthenticator` |
| Nimbus JOSE+JWT | 10.9.1 | Apache-2.0 (checked 2026-12-02 in the Maven Central POM, which declares no runtime dependencies; its optional BouncyCastle dependency is not used) | Adopted; dependency of `spring-security-oauth2-jose` |
| ICU4J | 79.1 | Unicode-3.0 (checked 2026-12-02: the licence in the Maven Central POM of 79.1, which declares no dependencies) | Adopted (ICU MessageFormat with CLDR plural rules for the kernel's localization, eolent-kotlin K2f-2). Unicode-3.0 is named as permissive in ADR 0005 rule 1 (amended 2026-12-02); `allowed-licenses.json` of eolent-kotlin gains it in eolent/eolent-kotlin#21, the pull request that adds ICU4J, which merges after this amendment. The jar is about 15 MB, because it carries the CLDR data. Exit option: the JDK's `java.text` formats with hand-written plural rules, behind the kernel's own message localizer, which exposes no ICU type |
| networknt json-schema-validator | 3.0.9 | Apache-2.0 | Adopted (manifest validation, eolent-kotlin#16) |
| `com.ethlo.time:itu`, `org.snakeyaml:snakeyaml-engine` | 1.17.0, 3.0.1 | Apache-2.0 | Adopted; transitive dependencies of json-schema-validator (snakeyaml-engine through Jackson's YAML module) |
| Jakarta Persistence API | 3.2.0 | EPL-2.0 or EDL-1.0 (BSD-3-Clause) | Adopted under EDL-1.0 |
| `jakarta.annotation:jakarta.annotation-api` | 3.0.0 | EPL-2.0 or GPL-2.0 with the Classpath Exception (re-checked 2026-12-02 with the parent POM, `org.eclipse.ee4j:project` 1.0.9: the same two) | **Named exception** (below) |
| `jakarta.transaction:jakarta.transaction-api` | 2.0.1 | EPL-2.0 or GPL-2.0 with the Classpath Exception (re-checked 2026-12-02 with the parent POM, `org.eclipse.ee4j:project` 1.0.6: the same two) | **Named exception** (below) |
| `jakarta.activation:jakarta.activation-api` | 2.1.4 | EDL-1.0 (BSD-3-Clause) (re-checked 2026-12-02: the package's own POM declares EDL 1.0, which replaces the EPL-2.0 and GPL-2.0 of its parent `org.eclipse.ee4j:project`; the 2026-12-01 check read the parent) | Adopted under EDL-1.0 (corrected 2026-12-02); not a named exception |
| `jakarta.xml.bind:jakarta.xml.bind-api` | 4.0.5 | EDL-1.0 (BSD-3-Clause) (re-checked 2026-12-02: the nearest parent that declares licences, `jakarta.xml.bind-api-parent` 4.0.5, declares EDL 1.0; the 2026-12-01 check read `org.eclipse.ee4j:project`) | Adopted under EDL-1.0 (corrected 2026-12-02); not a named exception, and it leaves eolent-kotlin's `license-ignored-packages.json` |
| `com.sun.istack:istack-commons-runtime` | 4.1.2 | EDL-1.0 (BSD-3-Clause) or EPL-2.0 or GPL-2.0 with the Classpath Exception (checked 2026-12-02: EDL-1.0 is in the parent POM, `istack-commons` 4.1.2, which the 2026-12-01 check missed) | Adopted under EDL-1.0; it never needed the named exception and is not in `license-ignored-packages.json` (corrected 2026-12-02, eolent-kotlin K4a) |
| Hibernate ORM's runtime dependencies: `org.hibernate.models:hibernate-models`, `org.jboss.logging:jboss-logging`, `net.bytebuddy:byte-buddy`, `jakarta.inject:jakarta.inject-api` | 1.1.2, 3.6.3.Final, 1.18.17, 2.0.1 | Apache-2.0 (checked 2026-12-02 in the Maven Central POMs or their parents; `jakarta.inject-api` also offers EPL-2.0 and GPL-2.0 with the Classpath Exception) | Adopted; transitive dependencies of Hibernate ORM (eolent-kotlin K4a, `eolent-kernel-data`) |
| `org.antlr:antlr4-runtime` | 4.13.2 | BSD-3-Clause (checked 2026-12-02 in the parent POM, `antlr4-master` 4.13.2) | Adopted; Hibernate ORM parses HQL with it |
| `org.glassfish.jaxb:jaxb-runtime`, `jaxb-core`, `txw2`; `org.eclipse.angus:angus-activation` | 4.0.9; 2.0.3 | EDL-1.0 (BSD-3-Clause), each also offered under EPL-2.0 and GPL-2.0 with the Classpath Exception (checked 2026-12-02 in the parent POMs `jaxb-parent` 4.0.9 and `angus-activation-project` 2.0.3) | Adopted under EDL-1.0; Hibernate ORM reads XML mappings with them. The licence check of eolent-kotlin allows EDL-1.0 by name, as the BSD licence it is |
| MySQL Connector/J | 9.x | GPL-2.0 with the Universal FOSS Exception | Test and compile scope only (decision 5) |
| MariaDB Connector/J | — | LGPL-2.1 | Not used |
| Logback | 1.6.6 | EPL-1.0 or LGPL-2.1 | Not a dependency of an Eolent artifact; Spring Boot's default logging in an application, the application's choice |
| AspectJ weaver | 1.9.27 | EPL-2.0 | Not a dependency of an Eolent artifact; arrives in an application through a Spring Boot starter |
| Liquibase | 5.x | FSL-1.1-ALv2 (not open source) | Rejected |
| Testcontainers, JUnit, Kotest, MockK, ArchUnit | from the Spring Boot BOM or the version catalog | Apache-2.0, EPL-2.0 (JUnit) | Test only; development tools under ADR 0005's exception for tools that are never shipped |

**The named exception.** The Jakarta EE API jars in the two rows marked "Named exception" are required at run time by Spring and Hibernate, and their only licences are EPL-2.0 and GPL-2.0 with the Classpath Exception (Jakarta Persistence is different: it also offers EDL-1.0, a BSD licence, and is adopted under that). EPL-2.0 is a weak copyleft that applies to changes of the API jars themselves, not to the code that uses them. ADR 0005's existing exceptions are for optional packages that users opt into; these jars are runtime dependencies of every JVM artifact, so they cannot meet that condition. This ADR therefore adds a second kind of exception to ADR 0005 rule 1, limited to these Jakarta EE API jars: accepted by the maintainer package by package: merging this record accepts exactly the two packages in its "Named exception" rows, each with the version checked, and any further package needs its own row and its own decision; each package listed in `eolent-kotlin`'s `license-ignored-packages.json` (the per-package mechanism `eolent-dotnet` uses for its two named exceptions) with its version and this record as evidence; never allowed by licence in `allowed-licenses.json`. A new package under these licences needs its own row here and its own decision. The exception ends for a package as soon as a release of it is offered under a permissive licence: that release is then adopted under that licence and the package leaves the ignore list. The maintainer makes the decision by merging this record; its date is the date of the merge. On 2026-12-02 a re-check that follows each package's own POM and then its parents found that three of the five packages first listed here are offered under EDL-1.0: `istack-commons-runtime` 4.1.2, `jakarta.activation-api` 2.1.4 and `jakarta.xml.bind-api` 4.0.5 (their rows above). They are adopted under that licence, and two packages remain under the exception: `jakarta.annotation-api` and `jakarta.transaction-api`.

## Consequences

- Specification text that assumes .NET will be found and fixed in this hub, one pull request per finding.
- Two implementations can drift. The conformance suite and the platform OpenAPI comparison are the gates; both code repositories pin a hub commit (`build/hub-ref.txt` in `eolent-dotnet`, `hub-ref.txt` in `eolent-kotlin`).
- MySQL is supported in one implementation and not in the other. The documentation of each implementation states its databases and its isolation modes (ADR 0006 requires the latter).
- More to maintain: a third code repository, its releases and, later, `-kotlin` add-on repositories.
