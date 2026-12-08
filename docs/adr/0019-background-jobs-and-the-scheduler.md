---
id: ADR-0019
rules:
  - id: ADR-0019-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A scheduled job must not depend on Quartz, Hangfire, ShedLock or another job engine; it runs through the kernel's scheduler.
  - id: ADR-0019-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A job with tenancy perTenant or boundTenant must use the tenant context the scheduler gives it and must not loop over tenants itself.
  - id: ADR-0019-R3
    severity: warning
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A job must be safe to run again for the same occurrence, for example by upserting on a natural key, because an interrupted attempt is retried.
---

# ADR 0019: Background jobs and the scheduler

- **Status:** Accepted
- **Date:** 2026-12-07
- **Amended:** 2026-12-08, decision 5 and the alternatives: a library's calendar may be supplemented with Eolent's own rule for a day the library misses, behind the same class and pinned by the same test (eolent-kotlin adds the federal Columbus Day, which Jollyday's national US calendar lacks; [ADR 0014](0014-kotlin-spring-implementation.md), row Jollyday)

## Context

Applications built on Eolent need work that no request starts: loading a central bank's exchange rates every working day, re-checking customers' VAT numbers, pruning old rows. [ADR 0005](0005-technology-choices-and-dependency-policy.md) put a job scheduler interface in the kernel and named Quartz.NET as the engine behind it, with "a database-polling worker written for Eolent" as the exit option. No engine is used in code yet, and no ADR names one for the Kotlin implementation ([ADR 0014](0014-kotlin-spring-implementation.md)).

The [tenancy contract](../../spec/tenancy.md) already says that code running without a request has no ambient tenant and must set one (section 4, "fail closed"), and the [audit log contract](../../spec/audit.md) gives such code the `system` actor. What a job is, how it is declared, how it runs once across several instances, what a tenant's administrator sees of it and how a person starts one is not specified.

Two implementations (.NET and Kotlin) and three databases (PostgreSQL, SQL Server, MySQL) must behave the same, and the conformance suite should be able to check it.

## Decision

1. **Jobs are declared in the manifest.** A module lists its jobs in a new `jobs` array ([spec/jobs.md](../../spec/jobs.md), section 2): name, schedule (a cron expression with a time zone and an optional calendar), `tenancy`, timeout, retry, what happens to missed runs, and the permission that lets a person start it. Job names follow the convention for settings of [ADR 0004](0004-naming-and-versioning-conventions.md): PascalCase segments that start with the module prefix, for example `Rates.Cnb.Load`.

2. **Tenancy of a job.** `host` runs once for the deployment with no tenant context. `perTenant` runs once per active tenant, each run in that tenant's context, so a failure in one tenant does not stop the others. `boundTenant` runs once, in the bound tenant of the module ([ADR 0017](0017-single-and-multi-tenant-deployments.md)). A job never loops over tenants itself when the scheduler can do it.

3. **Eolent's own scheduler on both stacks, not Quartz.NET.** Each instance computes the due occurrences and claims each one by inserting its run row under a unique key (job, tenant, scheduled time), where a `host` job's tenant is a fixed non-null value so that the key behaves the same on every database; the instance whose insert succeeds runs it, the others skip it. Retries and the takeover of a run whose instance stopped are conditional updates of the same row (status and attempt number must still match), so two instances never take the same attempt. This uses nothing specific to one database. It amends the row "Job engine behind the scheduler interface" of ADR 0005; Quartz.NET is no longer planned. Cron expressions are parsed by a small library with a permissive licence on each stack, checked under ADR 0005 when it is added. If a test with concurrent instances and a stopped instance shows that the claim does not give one run per occurrence on one of the three databases, this decision is revisited before release.

4. **Runs are visible and separated like the data.** Every run is a row with its status, attempts, times, a short error summary and its trace. A tenant's administrator sees the runs of that tenant's jobs only; runs of `host` jobs are seen only by host principals, and in a `single` deployment, which has none, by nobody through the API. The jobs module declares tenant permissions for tenant runs and separate host permissions for host runs, so tenant roles never hold host permissions ([permission contract](../../spec/permissions.md), section 2). A person starts a run ("run now") only with the job's own run permission, and with an `Idempotency-Key`.

5. **Working-day calendars come with the kernel.** A schedule may name a calendar. `workingDays` is Monday to Friday. `workingDays:<country>` (ISO 3166-1 alpha-2) is Monday to Friday without that country's public holidays; the first countries are Czechia (`CZ`) and the United States (`US`, federal holidays on their observed days). Holiday data comes from a maintained library with a permissive licence on each stack, checked under ADR 0005; a test pins the holidays of the current and the next year for each supported country, in the conformance data, so both stacks give the same days and a library update that changes a day is reviewed. An application can register its own calendars in code and can add or remove days per tenant through a holiday entity of the jobs module. Holidays are not a setting.

6. **Jobs act through the application.** A job uses the module's application services, so validation, events and audit apply as for any change. Its changes are audited with the `system` actor naming the job and the run. A job must be safe to repeat for the same occurrence, because an interrupted attempt is run again.

7. **Failure is an event.** When a run has failed its last attempt the jobs module publishes `jobs.run.failed` (tenant runs) or `jobs.host-run.failed` (host runs), so a notification module or a webhook can act on it.

## Consequences

- The manifest schema gains `jobs`, and the manifest checks gain the job rules ([spec/jobs.md](../../spec/jobs.md), section 2). The draft manifest stays at `0.2`; the change is additive.
- Both implementations build the scheduler, the run table, the jobs module and its operations, and the calendars. Neither carries a third-party job engine or its tables in the application's database.
- The conformance suite gains the job checks of [spec/jobs.md](../../spec/jobs.md), section 8, and the pinned holiday lists. Time-dependent behaviour (cron, missed runs, daylight saving) is tested in each implementation with a controlled clock, not by the black-box suite.
- The behaviour at daylight-saving changes (section 3 of the specification) is a requirement that each implementation tests against the cron library it chooses.
- Holiday libraries can be wrong or late. The pinned tests make a change visible, and the holiday entity lets an operator correct a day without a release.
- The MCP tool that adds a job (`eolent job add`) is added to the [tools contract](../../spec/tooling/README.md) with the first implementation of the command, as for the commands of [ADR 0018](0018-imported-entities.md).

## Alternatives considered

- **Quartz.NET in clustered mode, and Quartz or ShedLock in Kotlin.** Rejected: its own tables and migrations on every database, and two engines whose behaviour differs in the details (misfires, retries, takeover), which the conformance suite could not hold to one contract.
- **Claim runs with `SELECT ... FOR UPDATE SKIP LOCKED` or `READPAST`.** Rejected: the syntax and behaviour differ per database, while a unique insert behaves the same on all three.
- **Monday to Friday only, holidays supplied by each application.** Rejected: every application would have to keep the same public holiday lists, and most jobs that run "on working days" need them.
- **Holiday tables written and maintained by Eolent.** Kept only as the fallback when no library with a permissive licence covers a country on both stacks. A library that covers a country but misses a day is supplemented with Eolent's own rule for that day, behind the same class and pinned by the same test (amended 2026-12-08).
- **Holidays as a setting.** Rejected: settings hold one scalar value per name; a list of dates per calendar does not fit.
