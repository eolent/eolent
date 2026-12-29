# ADR 0045: Loading old data

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

A team that rebuilds an application has years of records in the old database. [ADR 0009](0009-cross-module-references.md) says that a migrated record keeps its old identifier and that a migration can be run again, but each application still writes its own loading program. The hard parts are the same everywhere and are where the mistakes are: running again, going on after a stop, old records that break a new rule, and proving that nothing was lost.

[Import](0041-import-rows-into-an-entity.md) is not this: it creates a few thousand records of one entity through the API, under every rule of create. A load fills a whole application from another database, keeps old identifiers, numbers and times, and must accept records that were valid when they were made.

## Decision

The contract is [spec/load.md](../../spec/load.md).

1. **A library in the kernel and a load program of the application.** The library does what is the same for every application. The application has one loading operation per entity, a mapping file and its special steps. The load program is not the web host, and no HTTP route reaches a load.
2. **The mapping is a JSON file** with a [schema](../../spec/load-mapping.schema.json). The old database is read directly and only read.
3. **Records are written through the module, never by SQL into Eolent's tables.** A row that cannot be stored truthfully or safely is rejected. A row that only breaks a business rule of today is loaded and marked. Both are listed.
4. **A load is silent.** It publishes no event of a module and queues no message, job, e-mail or webhook.
5. **The audit log gets one `load` entry per entity and run**, not one per record. Old change history MAY be carried into the log, without personal data.
6. **A load can be repeated.** A map of old to new identifiers, identifiers derived from a secret load key, and batches that commit with the map make a second run and a resumed run safe. A run never overwrites what a person changed in the new application unless the person running it asks for it.
7. **The result is checked against the old database** by counts and sums that are computed apart from the mapping, with no tolerance. A difference passes only when a person writes it down with its amount and reason.
8. **It is free.** A load is a foundation like import and export and is not on the [list of planned commercial add-ons](../free-and-commercial.md#planned-commercial-add-ons).

### Effect on other contracts

- [Audit](../../spec/audit.md): a load writes no entry per created or updated record, and carried history has old times.
- [Events](../../spec/events.md): a load publishes no event of a module, and its audit events are not delivered to webhooks.
- [Files](../../spec/files.md): a file added by a load has no entry and no event of its own.
- [Record access](../../spec/record-access.md): a loaded record of an owned entity MAY have no owner.
- [ADR 0009](0009-cross-module-references.md): a reference that a loaded record already had in the old system to a record that is now deactivated is an existing reference, not a new one. The loading operation may keep it, with a mark.

## Consequences

- Every module that is to be loaded well needs a loading operation that knows which of its rules may be marked. A module without one is loaded by its normal create, and rows that break a rule are rejected.
- A marked record refuses the next ordinary change until someone corrects it. The report says which records these are.
- A module with a read model built from events gives a step that rebuilds it.
- Code that calls an outside service inside a create is not stopped by the silence of a load. A person has to check such entities.
- The load key is one more secret that the owner keeps.
- An erasure made in a database that is then emptied and loaded again is lost, because the old database still has the data. The owner removes it from the old data or erases again.
- The speed of a load is not promised by this decision. An implementation measures it before it says a number.
- Each backend needs contract tests for what cannot be seen over HTTP ([spec/load.md](../../spec/load.md#15-tests-each-implementation-keeps)).

## Alternatives considered

- **SQL or bulk copy into Eolent's tables.** Rejected: it passes by the tenant filter, the rules in code, the module's own side tables and every later change of the model.
- **The ordinary create for every record.** Rejected as the only way: old records that break a new rule could not be loaded, and every record would send events and e-mail.
- **A command of the general tool only.** Rejected: the modules' code is compiled into the application.
- **A loading program written by hand for each application.** Rejected: repeating, resume and checks would be written again each time.
- **A new random identifier on each run.** Rejected: links made during a rehearsal would die.
- **An identifier derived without a key.** Rejected: anyone could work out a new identifier from an old number.
- **One audit entry per loaded record.** Rejected: a very large log that says the same thing millions of times.
- **A tolerance in the comparison.** Rejected: a small difference hides a wrong rule.
- **Moving password hashes.** Rejected: people set a new password at the identity provider.
- **The load as an HTTP operation.** Rejected: a request that can write any record under relaxed rules is a risk that no permission makes small.
