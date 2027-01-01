# Many rows contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how a person deletes, changes or restores **several records of one entity in one request**. It builds on the [tenancy contract](tenancy.md), the [permission contract](permissions.md), the [API conventions](api-conventions.md), the [error format profile](error-format.md), the [audit contract](audit.md), the [import contract](import.md), whose unit of work and row errors it shares, the [soft delete contract](soft-delete.md), the [record access contract](record-access.md) and the [lines contract](lines.md). The decision is [ADR 0051](../docs/adr/0051-several-records-at-once.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Declaring it

An entity declares `bulk: true` in its manifest ([module schema](module.schema.json)). It MUST have a `version` ([API conventions](api-conventions.md) section 7) and a delete or an update operation. A [lines](lines.md) entity MUST NOT declare it. The entity gets:

| Operation, a custom action on the collection | When the entity has | Permissions, both needed |
|---|---|---|
| `POST /api/v1/<things>/actions/delete-many` | a delete | the delete's and `Module.Plural.DeleteMany` |
| `POST /api/v1/<things>/actions/change-many` | an update | the update's and `Module.Plural.ChangeMany` |
| `POST /api/v1/<things>/actions/restore-many` | a delete and [soft delete](soft-delete.md) | `Module.Plural.Restore` and `Module.Plural.DeleteMany` |

The `operationId` is `<module><Plural>DeleteMany`, `ChangeMany` or `RestoreMany`, and `x-eolent-permission` is `DeleteMany`, `ChangeMany` and `DeleteMany`: that is the permission of the operation for many, and the permission of the operation for one record (the delete's, the update's, `Restore`) is checked as well. The manifest MUST declare `Module.Plural.DeleteMany` when the entity has a delete and `Module.Plural.ChangeMany` when it has an update, scope `tenant`, and an implementation MUST refuse a manifest that lacks one. So nobody gets them by upgrading, except the roles that hold every permission. An implementation that does not support this contract MUST refuse to load a manifest that sets `bulk`.

## 2. The request

```json
{ "items": [ { "id": "…", "version": "3" }, { "id": "…", "version": "1" } ] }
```

`change-many` also carries `set`:

```json
{ "items": [ { "id": "…", "version": "3" } ], "set": { "state": "closed" } }
```

- `items` names each record with **the `version` that the person saw** (there is no `If-Match` header for many), so that nobody's change is lost.
- `set` is a [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396) applied to every record: one value for all, `null` clears. It may carry **only the properties that the description of the operation lists** for `set`. They are the properties of the update request without unique keys, secrets and [lines](lines.md). A property that is not listed is refused; a property that `set` does not carry stays as it is in each record.

The caller needs both permissions of section 1. A caller without either gets `403 Eolent.Forbidden`, decided before the body is validated.

A request that is wrong **as a whole** is `400 Eolent.Validation`, and nothing is done:

| Case | Item code | Pointer |
|---|---|---|
| `items` missing, empty or not an array of objects | `Eolent.Validation.Required` or `Invalid` | `/items` |
| An item without `id` or `version` | `Eolent.Validation.Required` | `/items/0/version` |
| The same `id` twice | `Eolent.Validation.Duplicate`, one item for each | `/items/0/id` |
| More records than the limit | `Eolent.Validation.OutOfRange` | `/items` |
| `set` missing or empty | `Eolent.Validation.Required` | `/set` |
| A property of `set` that is not listed | `Eolent.Validation.UnknownValue` | `/set/number` |
| A value of the wrong type | `Eolent.Validation.Invalid` | `/set/state` |

## 3. All or nothing

Each record is deleted, changed or restored by **the same use case as for one record**, in the order of `items`, all in one unit of work. Its validation, its rules, the handlers of its deletion and its [lines](lines.md) apply. **Either every record is done, or none is.** When any record has an error, no record, file, event, outgoing message, job or audit entry of a change exists because of the request, and no number of a gap-free series is used up, as for the check of an [import](import.md) section 3. There is no request that only checks: a refused request already reports everything and writes nothing.

The answer is `200` in both cases, so a client MUST read `errors` and not take the status for success:

```json
{ "changed": 2, "items": [ { "id": "…", "version": "4" }, { "id": "…", "version": "2" } ], "errors": [] }
```

```json
{ "changed": 0, "items": [], "errors": [ { "row": 2, "id": "…", "code": "Eolent.PreconditionFailed" } ] }
```

| Property | Meaning |
|---|---|
| `changed` | The number of records done: all of `items`, or `0` when `errors` is not empty. A record whose values already are those of `set` counts |
| `items` | Empty when `errors` is not. Otherwise each record in the order of the request, with its `id` and the `version` it has now. A record that a delete removed for good has no `version` |
| `errors` | **Every wrong record in one answer**; checking does not stop at the first |
| `errorsTruncated` | As for an [import](import.md), only when `true` |

An item of `errors` has the shape of a row error of an [import](import.md) section 2, and the record: `row` (the position in `items`, counted from 1), `id`, `code`, an optional `field` (the property of `set`) and an optional localized `detail`. A record with several wrong values has several items.

`code` is what the operation for one record would report, with one exception: a record that the caller sees but may not write is `Eolent.NotFound`, where the operation for one record answers `403`.

| The record | Code |
|---|---|
| Does not exist for the caller: never there, deleted (for `restore-many`: not deleted), of another tenant, hidden by [record access](record-access.md), or one that the caller sees but may not write | `Eolent.NotFound`, one answer for all, with no `detail` that tells them apart |
| Its `version` is not the one sent. Its rules are then not applied | `Eolent.PreconditionFailed` |
| A value of `set` that its update refuses | the item code, such as `Eolent.Validation.Required`, with `field` |
| A rule of the module refuses it, a [warning](warnings.md) included, which cannot be confirmed here | the module's code |
| A taken unique value or a refusal of an existing database | `Eolent.Duplicate`, `Eolent.RefusedByDatabase` ([error format](error-format.md) sections 4a, 4b) |

The exception is a holder of `readAll` without `writeAll` ([record access](record-access.md) section 4).

## 4. Undo of a delete

For an entity with soft delete, a delete and a restore **move the `version`** of the record. `restore-many` takes the `id` and `version` pairs that `delete-many` answered. A record that somebody has restored or purged since is `Eolent.NotFound`, one that was changed, or restored and deleted again, is `Eolent.PreconditionFailed`, and then **nothing** is restored.

## 5. Audit, events and agents

- Each record has its ordinary entry ([audit contract](audit.md)) and events, as when it is done alone, with the `operationId` of the collection action.
- A request with no error has **one more entry**: `kind` `action`, `action` `delete-many`, `change-many` or `restore-many`, `resource.type` the entity and no `resource.id`, with `count`, the number of records.
- A request with errors writes none of these. Denied entries are written as for any request.
- `delete-many` is destructive: an agent tool for it has risk `high` and requires approval.

## 6. Limits and repeating

A request names at most **200 records**. An operator MAY set another limit for the deployment, **1,000** at most. The three operations MUST accept `Idempotency-Key` ([API conventions](api-conventions.md) section 7): the same key and body answer the same and change nothing again. A new attempt, such as with newer versions, uses a new key.

## 7. Conformance

The category "Many rows" of the [conformance suite](conformance/README.md) runs when the fixtures say `bulk` in `deployment.capabilities`.
