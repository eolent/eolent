# ADR 0051: Several records changed or deleted in one request

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

A person who ticks twenty rows of a list wants to delete them, or give them all the same state, in one step. Delete and update work on one record each. A client that loops over them leaves half of the work done when one is refused.

## Decision

The contract is [spec/many-rows.md](../../spec/many-rows.md).

1. **The manifest says `bulk: true`.** The entity gets the collection actions `delete-many`, `change-many` and, with soft delete, `restore-many`.
2. **A permission of its own**, `DeleteMany` and `ChangeMany`, needed together with the permission of the operation for one record.
3. **All or nothing**, in one unit of work, as [import](0041-import-rows-into-an-entity.md). Every wrong record is reported in one answer, with the row errors of import and the record's id.
4. **Each record carries the `version` the person saw.**
5. **Each record runs the ordinary use case**, so its rules apply.
6. **A record the caller cannot see or write answers as one that does not exist.**
7. **`set` carries only the listed properties**: those of the update without unique keys, secrets and lines.
8. **200 records** by default, set by the operator up to 1,000.
9. **The audit log has each record's ordinary entry and one `action` entry** with the count.
10. **It is free.** It is a foundation of the kernel and is not on the [list of planned commercial add-ons](../free-and-commercial.md#planned-commercial-add-ons).

## Consequences

- One record that cannot be deleted stops the whole step, and the person sees which and why.
- An undo of a delete works only while nobody has touched the records.
- A delete and a restore must move the `version` of a soft-deleted record.
- A large request writes as many audit entries and events as records.

## Alternatives considered

- **Do what can be done and report the rest.** Rejected: a person then has to find out what state the list is in.
- **The client calls the operation for one record in a loop.** Rejected: no all or nothing.
- **A new shape for errors.** Rejected: import already has row errors.
- **Change every record that matches a filter.** Rejected: a person changes what they did not see.
