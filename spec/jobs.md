# Background jobs contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines background jobs: work that no request starts, run on a schedule or started by a person. It covers how a module declares a job, how a schedule is read, how each occurrence runs once across several instances of an application, what the jobs module exposes, and how jobs meet tenancy, audit and events. It builds on the [tenancy contract](tenancy.md), the [permission contract](permissions.md), the [audit log contract](audit.md), the [event envelope](events.md) and the [API conventions](api-conventions.md). The decision behind it is [ADR 0019](../docs/adr/0019-background-jobs-and-the-scheduler.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. What a job is

A job is a unit of code that a module declares in its manifest and the platform runs. A run has no request principal: it acts with the `system` actor ([audit log contract](audit.md), section 3) and, like all code without a request, has no ambient tenant ([tenancy contract](tenancy.md), section 4). The scheduler gives each run its tenant context according to the job's `tenancy` (section 2).

A job uses the module's application services, so validation, events and audit apply to what it changes as to any other change. A job MUST be safe to run again for the same occurrence, for example by upserting on a natural key or by passing an outside service's idempotency key, because an attempt that is interrupted is run again (section 4).

A job may have no schedule. It then runs only when a person starts it (section 5) or when the module's own code starts it, for example from an event handler.

## 2. The manifest entry

A module declares its jobs in the manifest's `jobs` array ([module.schema.json](module.schema.json), `$defs/job`):

```json
"jobs": [
  {
    "name": "Rates.Cnb.Load",
    "displayName": "Load ČNB exchange rates",
    "schedule": { "cron": "45 14 * * *", "timeZone": "Europe/Prague", "calendar": "workingDays:CZ" },
    "tenancy": "perTenant",
    "timeout": "PT5M",
    "retry": { "maxAttempts": 5, "backoff": "PT2M" },
    "missedRuns": "runOnce",
    "runPermission": "Rates.Jobs.Run"
  }
]
```

| Property | Required | Description |
|---|---|---|
| `name` | yes | PascalCase segments separated by dots, starting with the module prefix, like a setting ([ADR 0004](../docs/adr/0004-naming-and-versioning-conventions.md)). Unique within the module. It is the job's identifier in the API, in runs and in audit entries, and never changes |
| `displayName`, `description` | no | Text for people; absent when the job declares none |
| `schedule` | no | When the job runs (section 3). Without it the job runs only when started |
| `tenancy` | yes | `host`: one run for the deployment, with no tenant context; the job touches only data that is not tenant-scoped, or loops over tenants and sets each context itself as the tenancy contract requires. `perTenant`: one run per active tenant, each in that tenant's context. `boundTenant`: one run, in the bound tenant of the module ([tenancy contract](tenancy.md), section 4) |
| `timeout` | no | ISO 8601 duration for one attempt. Default `PT10M`. An attempt that exceeds it is stopped and counts as a failed attempt |
| `retry` | no | `maxAttempts` (1 to 20, default 3, the first attempt included) and `backoff` (ISO 8601 duration, default `PT1M`): the wait before attempt *n* is `backoff × 2^(n−2)`, at most one hour |
| `missedRuns` | no | `runOnce` (default) or `skip`: what happens to occurrences that fell while no instance of the application was running (section 3) |
| `runPermission` | no | A permission declared by the same module that lets a person start the job (section 5). Its `scope` MUST be `host` for a `host` job and `tenant` for a `perTenant` or `boundTenant` job. Without it, people cannot start the job |

The manifest checks (`scripts/manifest-checks.mjs`) enforce the name prefix, unique names within a module, that `runPermission` is declared in the module with the scope that matches `tenancy`, and that a calendar whose name starts with `workingDays` is one of the built-in calendars of section 6.

## 3. Schedules

- **`cron`**: five fields, minute, hour, day of month, month and day of week, with the usual `*`, lists, ranges and steps. Day of week `0` and `7` are Sunday. Seconds and the non-standard extensions (`L`, `W`, `#`, `?`) are not part of the contract.
- **`timeZone`**: an IANA time zone name, for example `Europe/Prague`. Default `UTC`. The cron fields are read in that zone's local time.
- **Daylight saving.** An occurrence at a local time that does not exist on that day (the clocks move forward) runs at the first instant after the gap. An occurrence at a local time that happens twice (the clocks move back) runs once, at its first instance. A job scheduled every few minutes or hours runs at each of its times that exists, counted in local time.
- **`calendar`**: optional. An occurrence on a day that is not a working day in the calendar is skipped, not moved to another day. The calendar names are in section 6.
- **Missed runs.** When an instance starts and finds that occurrences of a job fell while no instance ran, `runOnce` runs the latest missed occurrence once and `skip` runs none. Only occurrences after the job was first known to the deployment count, so installing a module does not start catch-up runs.

## 4. Runs

Every occurrence is a **run**: a row of the jobs module.

| Property | Description |
|---|---|
| `id` | UUID |
| `job` | The job's `name` |
| `tenantId` | The tenant the run is for; absent for `host` jobs |
| `scheduledAt` | The occurrence; for a run started by a person, the time it was requested |
| `trigger` | `schedule`, `manual` or `code` |
| `startedBy` | Absent unless the run is `manual`: the actor who started it (`type`, `id`, as in the [audit log contract](audit.md), section 3) |
| `status` | `queued`, `running`, `retryWaiting`, `succeeded`, `failed` or `skipped` |
| `attempt` | The number of the current or last attempt, starting at 1 |
| `startedAt`, `finishedAt` | Times of the first attempt's start and the run's end; each absent until it happens |
| `nextAttemptAt` | When the status is `retryWaiting`; absent otherwise |
| `error` | Absent unless an attempt failed. A short summary of the last failure for people. It MUST NOT contain a stack trace, request or response bodies, or the value of a secret |
| `traceparent` | Absent when the run has no trace. The W3C trace context of the run, so its logs and traces can be found |

Rules:

- **One run per occurrence.** For a scheduled job the key of a run is (job, `tenantKey`, `scheduledAt`). `tenantKey` is the run's tenant id, or the nil UUID for a `host` job: it is never NULL, because unique constraints treat NULL differently on different databases (two NULLs are distinct on PostgreSQL and MySQL), so a NULL tenant would let two instances claim the same host occurrence. The nil UUID is never a tenant's id ([tenancy contract](tenancy.md), section 2a). However many instances the application has, each key has at most one run. An instance claims an occurrence by inserting its run under a unique constraint on that key; an instance whose insert fails does not run it. A run started by a person or by code has its own key.
- **Attempts stay on the run.** A retry, and the takeover of an attempt whose instance stopped (detected by a heartbeat older than the job's `timeout`), are changes of the same run that succeed only when its `status` and `attempt` still have the values the instance read, so two instances never run the same attempt. A history of attempts, where kept, is a child of the run, never a second run.
- **No overlap.** At most one run of a job per tenant (or one for a `host` job) is `running` or `retryWaiting` at a time. A scheduled occurrence that falls while one is is recorded as `skipped`. A person who starts a job in that state gets `409 Jobs.Runs.AlreadyRunning`.
- **Suspended tenants.** A `perTenant` or `boundTenant` job gets no scheduled run for a tenant whose status is `suspended`. Starting a run by hand is a `tenantScoped` operation, so in a suspended tenant it follows the [tenancy contract](tenancy.md): a tenant user gets `Eolent.TenantSuspended`, and only a host principal acting within the tenant through the switching permission (section 2 of that contract) can start one, for example to repair data before the tenant is reactivated. A tenant created after an occurrence gets runs from the next one.
- **Failure.** After the last failed attempt the run is `failed` and the event of section 7 is published.
- **Retention.** Runs are removed after a period the deployment configures, by the jobs module's own `host` job `Jobs.Runs.Prune`.
- **`single` deployments** ([tenancy contract](tenancy.md), section 2a). `perTenant` and `boundTenant` jobs run once, in the built-in tenant. `host` jobs run as in a `multi` deployment. Because there are no host principals, the host operations of section 5 are not offered, and the tenant operations do not list or reach `host` jobs or their runs either, as in a `multi` deployment. `host` jobs cannot be started or paused by a person; their failures are still published as `jobs.host-run.failed` and visible in the logs and traces.

## 5. The jobs module

The platform module `jobs` ([example manifest](examples/jobs.module.json)) owns the runs, the schedules' paused state and the holiday overrides.

| Operation | Method and path | Tenancy | Permission |
|---|---|---|---|
| List the jobs of the tenant, with their next occurrence and paused state | `GET /api/v1/jobs` | `tenantScoped` | `Jobs.Runs.Read` |
| List runs (filter by `job`, `status`, `scheduledAt`) | `GET /api/v1/job-runs` | `tenantScoped` | `Jobs.Runs.Read` |
| Get a run | `GET /api/v1/job-runs/{jobRunId}` | `tenantScoped` | `Jobs.Runs.Read` |
| Start a run now | `POST /api/v1/jobs/{jobName}/actions/run` | `tenantScoped` | `Jobs.Runs.Read` and the job's `runPermission` |
| Pause, resume the schedule in this tenant | `POST /api/v1/jobs/{jobName}/actions/pause`, `.../actions/resume` | `tenantScoped` | `Jobs.Schedules.Manage` |
| The same for `host` jobs | `GET /api/v1/host-jobs`, `GET /api/v1/host-job-runs`, `GET /api/v1/host-job-runs/{hostJobRunId}`, `POST /api/v1/host-jobs/{jobName}/actions/run`, `.../actions/pause`, `.../actions/resume` | `none` | `Jobs.HostRuns.Read`, the job's `runPermission`, `Jobs.HostSchedules.Manage` |
| Holiday overrides (section 6) | `GET`, `POST /api/v1/holidays`, `DELETE /api/v1/holidays/{holidayId}` | `tenantScoped` | `Jobs.Calendars.Manage` for changes, `Jobs.Runs.Read` to list |

- The tenant operations show only `perTenant` and `boundTenant` jobs and their runs in the current tenant (a `boundTenant` job only in its bound tenant). The host operations show only `host` jobs. A tenant principal never sees a `host` job or its runs, and the tenant permissions are `scope` `tenant`, the host ones `scope` `host`, so tenant roles never hold the host permissions ([permission contract](permissions.md), section 2).
- **Starting a run** requires an `Idempotency-Key` ([API conventions](api-conventions.md), section 7): a repeated request with the same key returns the first run. The response is `202` with the run. The check of the job's `runPermission` is made in addition to the operation's declared permission; a caller without it gets `403 Eolent.Forbidden`. A job without `runPermission` cannot be started: `403 Eolent.Forbidden`.
- **Pausing** stops new scheduled runs of the job in the current tenant (or of the `host` job) until it is resumed; a run in progress continues. Occurrences that fall while paused are not missed runs.
- An unknown `jobName`, or one that the caller's operations do not show, is `404 Eolent.NotFound`.

## 6. Calendars

| Name | Working days |
|---|---|
| `workingDays` | Monday to Friday |
| `workingDays:CZ` | Monday to Friday, without the public holidays of Czechia |
| `workingDays:US` | Monday to Friday, without the United States federal holidays on their observed days (a holiday on a Saturday is observed on the Friday before, on a Sunday on the Monday after). State holidays are not included |

- Country codes are ISO 3166-1 alpha-2. More countries are added to this table as implementations support them; an implementation MUST support every calendar in the table. Names that start with `workingDays` are reserved for this table: the manifest checks reject any other such name.
- The public holidays of each country in the table, for the current and the next year, are pinned in the conformance data, and every implementation MUST give exactly those days. The implementations take the data from a maintained library and check it against those lists in their tests. The lists are added with the conformance tests of section 8, before the first implementation of this contract, and are extended each year.
- **Application calendars.** An application MAY register further calendars in code, with names of the form `<name>` or `<name>:<qualifier>` (letters, digits, and hyphens in the qualifier) that do not start with `workingDays`. A manifest that names a calendar the application does not register fails at startup, not at the first occurrence.
- **Holiday overrides.** The entity `Holiday` of the jobs module (tenant-scoped) has `date`, `calendar` and `kind` (`add`: the day is not a working day; `remove`: the day is a working day although the calendar says otherwise). An override applies to the runs of `perTenant` and `boundTenant` jobs in its tenant. `host` jobs use the calendars without tenant overrides.

## 7. Audit and events

- **Audit.** Changes a job makes to the application's data (through the module's application services) are audited like any change, with `actor.type` `system`; `actor` carries `x-component` with the job's `name` and `x-jobRun` with the run's `id`. Runs themselves are not audited (`JobRun` and `HostJobRun` have `auditing: false`): a run is the record of what the scheduler did, and its rows change with every attempt. Starting a run by hand, pausing and resuming are audited with the caller as the actor, as `action` entries (`run`, `pause`, `resume`) on the resource `Jobs.JobSchedule` whose id is the job's name (`Jobs.HostJobSchedule`, a host entry, for a `host` job). Changes to holiday overrides are audited like any entity change.
- **Events.** The jobs module publishes `jobs.run.failed` (entity `JobRun`, tenant-scoped, so the event carries `tenantid`) when a run of a `perTenant` or `boundTenant` job ends `failed`, and `jobs.host-run.failed` (entity `HostJobRun`, not tenant-scoped) for a `host` job. The `data` of both has `jobRunId`, `job`, `scheduledAt`, `attempt` and `error`, with the same rule for `error` as in section 4.

## 8. Conformance

The conformance suite checks, through the API, against the conformance stub and the generated applications:

- starting a job creates one run; a second request with the same `Idempotency-Key` returns the first run;
- starting a job that has a run in progress returns `409 Jobs.Runs.AlreadyRunning`; starting one without its `runPermission` returns `403`;
- a principal of tenant A sees no runs of tenant B, and gets `404` for a run of tenant B by its identifier;
- runs of `host` jobs are not listed and not reachable for tenant principals, also in a `single` deployment;
- a run of a `perTenant` job leaves an audit entry in its tenant with `actor.type` `system` and `x-component` naming the job;
- a job that fails every attempt ends `failed` after `maxAttempts` attempts and publishes `jobs.run.failed`;
- a holiday override of tenant A does not change the working days of tenant B;
- the working days of each calendar of section 6 match the conformance data for the current and the next year ([`conformance/data/holidays.json`](../conformance/data/holidays.json)); because an API does not show a calendar's days, each implementation runs this check in its own tests against that file.

The event `jobs.run.failed` is checked once the conformance event sink exists ([conformance suite](conformance/README.md), events). Time-dependent behaviour (cron, missed runs, daylight saving, takeover after a stopped instance, one run per occurrence with several instances) is tested in each implementation's own tests with a controlled clock and concurrent instances on every database it supports, not by the black-box suite.
