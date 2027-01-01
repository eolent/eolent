# Soft delete contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how an entity keeps a deleted record so that it can be brought back: what a delete does, what is hidden, the operations that restore and purge, the retention period and the rule for a unique value. It builds on the [tenancy contract](tenancy.md), the [permission contract](permissions.md), the [API conventions](api-conventions.md), the [audit contract](audit.md), the [files contract](files.md) and the [record access contract](record-access.md). The decision is [ADR 0039](../docs/adr/0039-soft-delete-and-restore.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Declaring it

An entity declares `softDelete: true` in its manifest ([module schema](module.schema.json)). An entity without it deletes for good and nothing in this contract applies to it.

The manifest SHOULD declare two permissions for the entity, both with scope `tenant` and the module's PascalCase prefix; the generator names them `Module.Plural.Restore` and `Module.Plural.Purge`. The schema cannot enforce this, so an implementation MAY refuse to load a manifest that sets `softDelete` and lacks them, and an entity that the conformance fixtures name for this contract MUST have them. The `User` of [the identity example](examples/identity.module.json) is illustrative and declares neither; it is not a fixture.

## 2. What is stored

A soft-deletable record has three more values, kept by the implementation and never written by a client: `isDeleted` (false by default), `deletedAt` (a UTC timestamp, absent while not deleted) and `deletedBy` (the id of the principal whose token made the request that deleted it, absent while not deleted; the system for a deletion with no request principal, such as a job). The principal is the caller itself: for a user it is the user, for an agent it is the agent and not the user it acts for, and for a host principal it is that principal. The user an agent acts for is in the audit entry of the delete (`onBehalfOf`, [audit](audit.md) section 4), so the record never shows a delete as a person's own that an agent made. A representation of a deleted record, where this contract allows one (section 4), carries `deletedAt` and `deletedBy`.

## 3. What a delete does, and what is hidden

- **Delete.** `DELETE /api/v1/<things>/{id}` sets the three values and answers `204`. No row, file, secret or reference is removed. A delete of a record that is already deleted is `404 Eolent.NotFound`, the same as for a record that does not exist.
- **Hidden everywhere.** A deleted record **does not exist** for every other operation, as a record that fails the tenant condition does: get, change, delete, a nested operation such as the [files](files.md) of the record, list, count, `totalCount`, search, lookups and pickers, the export of a list, and the "Go to" search all leave it out or answer `404`. The condition is applied **in the data layer**, next to the tenant condition and the [record-access](record-access.md) condition, so that no operation of the module has to remember it. The three conditions compose: a record is visible only if it passes all of them.
- **No silent include.** Code that must see deleted rows (the operations of sections 4 and 5 and the purge job) asks for them explicitly. A query that does not ask never sees them.
- **Lines.** The [lines](lines.md) of a record are part of it: they are hidden while it is deleted and are back when it is restored, without being marked themselves. A purge removes them with it.
- **The version.** Where the entity declares [bulk](many-rows.md), a delete and a restore move the record's `version`.
- **The history too.** The [history](history.md) of a deleted record is `404`, and is whole again after a restore.
- **A reference to it.** Soft delete does not cascade. A record that points to a deleted one keeps its reference. A client SHOULD show the reference as "deleted record" (with the name only to a caller who may restore), a picker MUST NOT offer a deleted record, and a create or change that names a deleted record as a reference is `422 Eolent.Validation`. Whether a parent with live children may be deleted is not restricted by this contract; a module that wants a refusal writes it as its own rule.
- **Maintenance sees deleted rows.** Work that must reach every row of an entity, such as re-encrypting secret values with a new key before an old key is retired ([settings contract](settings.md)), MUST include deleted rows; a key must not be retired while a deleted row still holds a value under it.
- **Secrets and files stay.** A secret of the row and the rows of its files stay while the record is deleted, are unreachable, and are back when it is restored ([files contract](files.md), [settings contract](settings.md)).

## 4. Restore and the list of deleted records

- **Restore.** `POST /api/v1/<things>/{id}/actions/restore` (a custom action of the [API conventions](api-conventions.md)), permission `Module.Plural.Restore`, answers `200` with the record and writes an audit entry of kind `restore`. Restoring a record that is not deleted, or that the caller may not see (record access), is `404`. Restore never fails on a unique value, because a deleted record keeps its values (section 6).
- **The list.** `GET /api/v1/<things>?filter[deleted]=true` returns only deleted records, with their `deletedAt` and `deletedBy`, in the list's own paging, sorting and `q`. It needs `Restore` or `Purge`; a caller with neither gets `403 Eolent.Forbidden`. The [record-access](record-access.md) rule still applies to what the caller sees; `readAll` lifts it as for a live record. `filter[deleted]=false` is the same as no filter.
- **By id.** `GET /api/v1/<things>/{id}` of a deleted record is `404`, whoever asks. A client that opens a deleted record by link learns that it is deleted from the list, not from this answer.

## 5. Purge

- **By hand.** `POST /api/v1/<things>/{id}/actions/purge`, permission `Module.Plural.Purge`, removes one **deleted** record for good, with the rows of its files and its secrets, in one unit of work, through the implementation's ordinary delete path so that the deletion handlers of other modules (the rows of the record's files) run, and answers `204`. A record that is not deleted is `404`. Purge does not allow restoring.
- **By the period.** A job with scope `host` removes the deleted records whose `deletedAt` is older than the **retention period**, in batches, with the same effect as a purge by hand. The period is one value for the deployment, in days, set by the operator; the default is 30. `0` purges at once, which leaves nothing to restore: a client then offers no Undo and no list of deleted records. A very large value keeps them for the lifetime of the deployment.
- **Files.** The content of a purged record's files is removed by the existing cleanup of the files contract after its own delay.
- **Audit.** Both ways write one entry of kind `delete` with `action` `purge` (`operation` is the `operationId` of the purge operation when it came through the API, as for any entry, and absent for the job); the actor is the caller, or the system for the job. The entry keeps the fields every entry has (time, actor, tenant, trace id, resource type and id) and adds no values. **A purge does not remove earlier audit entries**, so the values that an earlier change set recorded (secrets are already `redacted`) stay in the log; the deployment's documentation MUST say so.

## 6. A unique value while the record is deleted

A deleted record **keeps** its unique values. A create or change that repeats one is the module's ordinary answer for a duplicate (`409`, or `422` where the module chose it, [error format](error-format.md)), with a message that names no record. For a caller who holds `Restore` or `Purge` the message MAY add that a deleted record holds the value; for any other caller it is the same plain message as for a live clash, so that it tells nothing beyond what [record access R4](record-access.md) allows. Restore therefore never clashes, and a person with `Purge` frees a value by purging the record that holds it. An implementation MUST NOT use a partial unique index that excludes deleted rows.

## 7. Audit

A delete is recorded as `delete`, a restore as `restore` ([audit contract](audit.md)), and a purge as in section 5. An entry about a deleted or purged record is shown by the rules of the audit log as for any record, including the owner rule of record access.

## 8. Conformance

The category "Soft delete" of the [conformance suite](conformance/README.md) runs when the fixtures say `softDelete` in `deployment.capabilities` (the fixtures section `softDelete` names the entity and its principals). On that entity it checks: a deleted record is gone from list, count, detail, change and search, and a second delete is `404`; its files are `404` and back after a restore; restore returns the same id and values and writes `delete` and `restore` entries; a caller without `Restore` or `Purge` gets `403` on restore, purge and `filter[deleted]`, and one with only `Purge` cannot restore; another tenant cannot list, restore or purge it; a duplicate of a deleted record's unique value is `409` or `422` and restore never clashes; a purge by hand and the retention job (through test-only operations the fixtures name) remove the record and write the entry of section 5; and an entity without `softDelete` still deletes for good. Not in the suite, because HTTP cannot show it or it needs another entity: that the purge removes the secrets and the rows of the files, the owner rule of [record access](record-access.md) in every state, and the export (made in the browser from the list); each backend tests those itself.
