# Lines contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines a record that has lines, such as an order with its order lines: how the manifest says it, how the record and its lines are saved in one request, how the server computes totals before the save, and what follows for permissions, deletion, ownership and the audit log. It builds on the [tenancy contract](tenancy.md), the [permission contract](permissions.md), the [API conventions](api-conventions.md), the [error format profile](error-format.md), the [audit contract](audit.md), the [soft delete contract](soft-delete.md) and the [record access contract](record-access.md). The decision is [ADR 0046](../docs/adr/0046-lines-of-a-record.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

In this contract the **record** is the one that has the lines, its **entity** is the parent entity, and a **line** is a record of the lines entity.

## 1. Declaring it

A **lines entity** is part of its parent. It says so in its manifest entry ([module schema](module.schema.json)) with `linesOf`, the parent entity written as the module's PascalCase name, a dot and the entity name:

```json
{ "name": "OrderLine", "linesOf": "Orders.Order" }
```

- The parent MUST be an entity of the same module. A lines entity is not the parent of other lines, and a parent has at most one lines entity.
- The lines entity has the `tenancy` of its parent.
- It MUST NOT declare `softDelete`, `recordAccess` or `import`: it takes these from its parent (sections 6 and 7).
- It has **one operation, its list** (section 5). It has no read by id and no create, update or delete of its own, so it has no files.
- It has **no permissions of its own**.
- It publishes no events: the parent's events tell about a change of its lines.

The parent entity MUST have a `version` ([API conventions](api-conventions.md) section 7). A manifest has no place that says so, so the manifest checks cannot refuse it; the conformance suite looks for it in the record (section 10). An implementation that does not support this contract MUST refuse to load a manifest that sets `linesOf`, and one that does MUST refuse a manifest that breaks the rules above.

The rule that lines are written only through their record is about the API. An operation of the module that has no API of its own, and a [load](load.md), are not changed by it.

## 2. The record with its lines

The read of one record returns its lines in the property `lines`, an array, empty when there are none. So do the answers of create, of update and of an action that answers the record. The items of a list of records do not have `lines`, and the item schema of the list in the description MUST NOT have the property.

```json
{
  "id": "…", "version": "7", "customer": "Acme", "total": 59.97,
  "lines": [
    { "id": "…", "description": "Chair", "quantity": 3, "unitPrice": 19.99, "amount": 59.97 }
  ]
}
```

A line has an `id` and its own properties. It has no `version`: the record's `version` covers its lines. **The order of the array is the order of the lines**, and an implementation keeps it.

## 3. Saving

There is no new operation: the record's create and update carry the lines.

- **Create.** `POST /api/v1/<things>` takes `lines`. Omitted, `null` and `[]` all create a record with no lines.
- **Update.** `PATCH /api/v1/<things>/{id}` takes `lines`. Absent, the lines are not touched. Present, it is **the whole set**, as JSON Merge Patch replaces an array: a line with `id` is that line, changed to what is sent; a line without `id` is new; a line of the record that is not in the array is removed. `[]` removes them all. `null` is refused (`Eolent.Validation.Invalid` at `/lines`), so that a client that writes `null` by mistake removes nothing.
- **Replace.** Where the record offers `PUT`, `lines` is required in it, with the same meaning as in `PATCH`.
- **A line is sent whole**, with the properties of a new line: an optional property that is left out has no value afterwards, also for a line that had one. A property that only the server writes is not set by a request, and the parent of a line is never taken from the line.
- **Version.** Every change of the lines, a change of their order included, is a change of the record and moves its `version`. `If-Match` is required as for any update; a stale value is `412` and nothing is changed.
- **One unit of work.** The record and all its lines are saved, or nothing is.
- **Rules between the lines** of one record, such as a value that is unique among them or a limit on their sum, are judged on the set **as it will be after the save**, never on a state in between. So two lines that swap a unique value are accepted, and so is a new line that takes the value of a line that the same request removes. Two lines that would end with the same value are refused with one item for each of them, at its pointer, such as `/lines/3/code`, with the code `Eolent.Validation.Duplicate` or the module's own. A constraint of the database must not refuse a set that the rule allows.

The description of the record's create and update declares `lines` with the schema of a line in a request.

### Errors

All violations of the record and of its lines are reported in **one** `400 Eolent.Validation` answer ([error format](error-format.md) section 4), each with a `pointer` that names the line by its place in the request, counted from 0, such as `/lines/3/quantity`.

| Case | Item code | Pointer |
|---|---|---|
| `lines` is not an array, or is `null` in an update | `Eolent.Validation.Invalid` | `/lines` |
| A line is not an object | `Eolent.Validation.Invalid` | `/lines/3` |
| An `id` that is not a line of this record: unknown, a line of another record or another tenant, or any `id` in a create | `Eolent.Validation.UnknownValue` | `/lines/3/id` |
| The same `id` in two lines | `Eolent.Validation.Duplicate`, one item for each of them | `/lines/3/id` |
| More lines than the limit | `Eolent.Validation.OutOfRange` | `/lines` |

The answer for an `id` does not depend on where else that `id` exists.

## 4. Totals and the preview

Values that are computed from the lines, such as the amount of a line and the total of a record, are **computed by the server only**. So that a person sees them before saving, every entity with lines has a preview:

`POST /api/v1/<things>/actions/preview`, a custom action on the collection ([API conventions](api-conventions.md) section 3), with the `operationId` `<module><Plural>Preview`. Its `x-eolent-permission` is the permission to **read** the record.

The body is the body of a create, with `lines`; for a record that is saved it also carries the record's `id`. The answer is `200` with the computed values under the names that the read of the record uses, and in `lines` one object for each line sent, in the same order:

```json
{ "total": 59.97, "lines": [ { "amount": 59.97 }, { "amount": null } ] }
```

- **The same function.** The preview and the save compute with the same code, so a save of the previewed body stores the previewed values. The answer MAY carry other properties of the record and of its lines.
- **It writes nothing and records nothing.** After a preview no record, line, file, event, outgoing message, job or audit entry of a change exists because of it, no `version` has moved and no number of a gap-free series or of a sequence the entity shows to people is used up. It is not a mutating operation for the [audit contract](audit.md). Denied entries are written as for any request.
- **Unfinished input is not an error.** A value that is missing or empty, and a rule that the input does not yet meet, do not refuse a preview: a value that cannot be computed yet is `null` or absent. What the server cannot read at all is refused as for a create: a body that is not JSON, `lines` that is not an array of objects, a value of the wrong type, or more lines than the limit.
- An `id` of a record that does not exist for the caller is `404 Eolent.NotFound`.

## 5. The list of lines

`GET /api/v1/<lines>`, such as `/api/v1/order-lines`, is an ordinary list ([API conventions](api-conventions.md) section 5) for reports and exports. Its `x-eolent-permission` is the permission to read the record. Each item carries the id of its record in a property named after the parent entity, such as `orderId`, and the list is filterable by it. Its default order keeps the lines of one record in their order.

It shows **only lines of records that the caller may read**: of the caller's tenant, not deleted, and visible by [record access](record-access.md). This holds for `totalCount`, search and filters too.

## 6. Permissions, ownership and tenancy

- The record's permissions are the lines' permissions: whoever may create the record may create it with lines, whoever may update it may change them, whoever may read it reads them.
- [Record access](record-access.md): a line is visible when its record is, and is written by the rules that let the caller write the record. The audit entries of a line follow the parent entity (record access section 8).
- Tenancy: the lines belong to the record's tenant ([tenancy contract](tenancy.md)).

## 7. Deleting

- A delete of a record removes its lines with it, in the same unit of work.
- With [soft delete](soft-delete.md), the lines go and come back with their record and are not soft-deleted themselves. While the record is deleted no operation shows them. A purge removes them with the record.
- **A line that a save removes is deleted for good**, also when the record's entity has soft delete. The audit log keeps what it was.

## 8. Audit and events

Each record that is changed has its own entry, as for any entity: the record itself and each line. The [audit contract](audit.md) gives an entry of a line the property `parent`, with the `type` and `id` of the record.

| What happens | Entry of the record | Entries of lines |
|---|---|---|
| Create | `create` | `create` for each line |
| Update | `update`, also when only lines changed | `create` for a new line, `update` for a line whose properties changed, `delete` for a removed line. None for a line that did not change, also when its place did |
| Delete, no soft delete | `delete` | `delete` for each line |
| Soft delete, restore, purge | `delete`, `restore`, `delete` with `action` `purge` | none |
| Preview | none | none |

The `changes` of the record's entry do not repeat the lines. An entry of a line has the `operation` and `traceId` of the request. An entity with `auditing` `false` has no entries, lines or not.

Events are the parent's only.

## 9. Limits

A record has at most **500 lines**. An operator MAY set another limit for the deployment, **2,000** at most. The size limit of the request, including that of the machinery for `Idempotency-Key`, MUST allow that many lines of ordinary size.

## 10. Conformance

The category "Lines" of the [conformance suite](conformance/README.md) runs when the fixtures say `lines` in `deployment.capabilities`.
