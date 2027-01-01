# ADR 0048: Queued jobs

- **Status:** Proposed
- **Date:** 2026-12-30

## Context

Applications need work that a change causes and that is done later, one piece for each record: send an invoice to an accounting system, fetch data about a new customer, recalculate many totals after a price change. Each piece has to be tried on its own, and someone has to see which pieces did not work and run them again.

Three mechanisms of the platform are close. None does this as it is.

| Mechanism | What it has | What it lacks |
|---|---|---|
| [Jobs](../../spec/jobs.md) | A run with status, attempts, backoff, giving up, a claim across instances, takeover of a stopped attempt, tenant context, permissions, a list, pause, a failure event, pruning | One run of a job per tenant at a time; a run is not added with a change and says nothing about what to work on; no way to run a failed one again |
| Outbox events | Written with the change, delivered at least once | One record for all subscribers, so one failure repeats all of them; no list or retry for a person |
| Webhook deliveries (and the queue of outgoing e-mail) | A list per delivery and a resend | Built for one purpose: a subscription and an HTTP receiver (or a message and a mail server) |

## Decision

1. **A queued job is a job.** The jobs module is opened for it; no fourth mechanism is built. An entry is a run with a key, so status, attempts, backoff, timeout, heartbeat and takeover, tenant context, the lists, pause, the failure event and pruning are the ones that exist.
2. **What is added** ([spec/jobs.md](../../spec/jobs.md), section 9): `queue` in the manifest; adding an entry in the unit of work of a change; no overlap rule for entries; running failed entries again, one or all, with the job's run permission.
3. **An entry carries a key, not a payload.** The job reads the record when it runs. The queue then holds no personal data, so erasure and redaction do not reach into it, and an entry cannot grow old.
4. **The first version is small.** No order, no merging of entries with one key, no delay chosen by the caller, no priority, no limit per job, tenant jobs only.
5. **It is free.** It is a foundation that other modules build on and is not on the [list of planned commercial add-ons](../free-and-commercial.md#planned-commercial-add-ons).

## Consequences

- The jobs module of each implementation changes its run table (a key, and a claim that does not treat two entries added at one instant as one occurrence) and its scheduler (entries do not use the overlap lock and do not take the capacity of scheduled runs). Applications add a migration.
- An application that uses a queued job needs the jobs module.
- Entries are rows in the application's database. The queue is meant for thousands of entries, not for a stream of millions; a message broker stays an optional module ([ADR 0005](0005-technology-choices-and-dependency-policy.md)).
- No new dependency.

## Alternatives considered

- **Extend the outbox** with a status and a retry per subscriber. Rejected: it changes the table and dispatcher that every event passes, for the sake of work that has no reason to be an event.
- **A queue module of its own.** Rejected: it would repeat the claim, the retries, the lists and the permissions of jobs, which webhooks and mail already repeat.
- **One run of a job that walks a table of the module.** This is what an application can do today. Rejected as the answer: every module writes the table, the attempts, the list of failures and the retry again.
- **A library (Hangfire, Quartz.NET, db-scheduler).** Rejected for the reasons of [ADR 0019](0019-background-jobs-and-the-scheduler.md).
