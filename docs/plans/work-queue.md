# Plan: queued jobs

The contract is [spec/jobs.md](../../spec/jobs.md) section 9, the decision [ADR 0048](../adr/0048-queued-jobs.md). Each step is one pull request and leaves its repository working. The hub comes first; then .NET, then Kotlin with the same behaviour, then React.

| Step | Repository | What | Done when |
|---|---|---|---|
| H1 | hub | This specification, the manifest property and checks, the conformance category *work queue*, the stub and the self-test | Merged |
| N1 | eolent-dotnet | Kernel: `queue` in the job definition and manifest check; adding an entry (job, key) in the current unit of work; the store interface takes entries without the overlap lock | Contract tests of the store on PostgreSQL and SQL Server: an entry commits or rolls back with its change; two added at one instant are two |
| N2 | eolent-dotnet | Jobs module: the column `key`, the unique index of occurrences no longer joins two entries, a migration step in the upgrade notes; the scheduler runs entries with their own share of its capacity, taking tenants in turn | Tests: two instances never run one entry at once; a stopped instance's entry is taken over; scheduled runs start while entries wait |
| N3 | eolent-dotnet | The two retry operations, `409` for starting a queued job, audit, `key` in the failure event; the conformance job and its fixture operation in the conformance build | The category *work queue* passes; the deployment claims `workQueue` |
| N4 | eolent-dotnet | `eolent job add --queue`, documentation, the `add_job` tool gains the optional argument | The generated job builds and runs |
| K1 to K4 | eolent-kotlin | The same four steps, on PostgreSQL and MySQL | The same checks |
| R1 | eolent-react | `@eolent/jobs`: a queued job's entries with a filter for failed ones, *run again* for one and for all, the permission hiding the buttons; texts in all languages | Component tests; the sample shows a queued job |

A release of each stack follows N3 and K3. Nothing here adds a dependency.
