# Import contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how many records of one entity are created from rows that a person or a program sends in one request: the operation, the check that writes nothing, what a row may carry, how linked records are named and what is recorded. It builds on the [tenancy contract](tenancy.md), the [permission contract](permissions.md), the [API conventions](api-conventions.md), the [error format profile](error-format.md), the [audit contract](audit.md), the [soft delete contract](soft-delete.md) and the [record access contract](record-access.md). The decision is [ADR 0041](../docs/adr/0041-import-rows-into-an-entity.md). How a client reads a spreadsheet into rows is its own matter.

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Declaring it

An entity declares `import: true` in its manifest ([module schema](module.schema.json)). The entity MUST have a create operation. The manifest MUST declare the permission `Module.Plural.Import`, scope `tenant`, and an implementation MUST refuse to load a manifest that sets `import` without it.

An entity MUST NOT declare `import` when creating one of its records has an effect that the unit of work cannot undo, such as a call to an outside service made by the module's own code. A check (section 3) would cause that effect.

**Not to be confused with an imported entity.** An *imported entity* ([ADR 0018](../docs/adr/0018-imported-entities.md)) is one mapped onto a table of an existing database. This contract is about creating records from rows, for any entity. An imported entity MAY declare `import` when it has a create operation, and everything here applies to it: its records belong to the bound tenant ([tenancy contract](tenancy.md) section 4), and what the database's own triggers do in the unit of work is undone with it. A trigger with an effect beyond the database falls under the rule above.

The value of a [JSON field](api-conventions.md#json-fields) is an object in the row, checked as on create. A screen that imports a file reads the cell as JSON text; a cell that is not a JSON object is an error of the row.

## 2. The operation

`POST /api/v1/<things>/actions/import` is a custom action on the collection ([API conventions](api-conventions.md) section 3), with the `operationId` `<module><Plural>Import` and `x-eolent-permission` `Module.Plural.Import`.

```json
{ "dryRun": true, "rows": [ { "number": "C-1", "title": "Lease", "partner": "Acme" } ] }
```

| Property | Required | Meaning |
|---|---|---|
| `dryRun` | yes | `true` checks and writes nothing; `false` creates |
| `rows` | yes | At least one and at most the limit (section 7). Each row is an object with the properties of the create request |

The caller needs `Module.Plural.Import` **and** the permission of the create operation. A caller without either gets `403 Eolent.Forbidden`, decided before the body is validated.

A request that is wrong as a whole is `400 Eolent.Validation`: `dryRun` or `rows` missing or of the wrong type, no rows, a row that is not an object, or more rows than the limit (`Eolent.Validation.OutOfRange` at `/rows`). A body that is too large is `413 Eolent.PayloadTooLarge`.

Anything wrong **inside** a row is not an error of the request. The answer is `200`, for a check and for a create alike, also when the errors mean that nothing was created: a client MUST read `errors`, and not take the status for success.

```json
{ "dryRun": true, "wouldCreate": 118, "skipped": 4,
  "errors": [ { "row": 7, "field": "amount", "code": "Eolent.Validation.Invalid", "detail": "Amount is not a number." } ] }
```

| Property | When | Meaning |
|---|---|---|
| `dryRun` | always | As sent |
| `wouldCreate` | `dryRun` `true` | Rows with no error that are not skipped |
| `created` | `dryRun` `false` | Records written by this request: every row that is not skipped, or `0` when `errors` is not empty |
| `skipped` | always | Rows left out because their record is already there; the business rules of the create did not run for them (section 5) |
| `errors` | always | Empty when every row is right |
| `errorsTruncated` | only when `true` | `errors` was capped. An implementation MUST NOT cap it below 1,000 items |

An item of `errors` has `row` (the position in `rows`, counted from 1), `code`, an optional `field` (the property of the row; absent when the error is of the row as a whole) and an optional localized `detail`. `code` is what a create of that row would report: an item code of the [error format](error-format.md) or a code of the module, a [warning](warnings.md) included, which cannot be confirmed here. Every wrong row is reported in one answer; checking does not stop at the first. An item of `errors` here is **not** the item of the [error format](error-format.md) section 4: it takes only the `code` from there, and has `row` and `field` in place of `pointer` and `parameter`, because the answer is not a problem and what a person needs is the row and the column.

## 3. All or nothing, and the check

- **All or nothing.** With `dryRun` `false`, either every row that is not skipped is created, in one unit of work, or none is. With any error nothing is created.
- **A check writes nothing.** After a request with `dryRun` `true`, or one whose answer has errors, no record, file, event, outgoing message, job or audit entry of a change exists because of it, and no number of a gap-free series or of a sequence the entity shows to people is used up: the next record gets the number it would have got before. A sequence or identity column that the database itself advances is the exception: databases do not take those back, so an imported entity ([ADR 0018](../docs/adr/0018-imported-entities.md)) whose table uses one MAY show a gap after a check. A number of a gap-free series never does. Denied entries of the [audit contract](audit.md) are written as for any request.
- **Same rules.** A check and the create that follows apply the same rules to every row, and leave the same ones out for a row that is skipped (section 5). A check is not a promise: data can change between the two, and the second request reports what it finds.
- **Order.** Rows are created in the order of `rows`.

## 4. What a row carries

A row carries the properties of the create request, and follows its validation, defaults and business rules; for a row that is skipped the business rules do not run (section 5). The same property in two spellings, such as `title` and `Title`, is `Eolent.Validation.Invalid`: neither value is chosen in silence. A property the create request does not declare (an id, a time stamp, a field only the module writes) is an error of the row, `Eolent.Validation.UnknownValue`; it is never ignored. A row does not carry the [lines](lines.md) of a record: `lines` is refused the same way, and the records are created without lines. The one exception is the text that names a linked record (below), such as `partner`. A secret value MUST NOT be imported: a property that holds a secret of the record ([settings contract](settings.md) section 2a), one that a request writes and no read returns, is refused the same way. A property that is only listed in `sensitiveProperties` is not a secret by that alone and is imported.

**Linked records.** For a reference property whose name ends in `Id`, such as `partnerId`, a row carries either the id in that property or a text in the property without `Id`, `partner`. Both together are `Eolent.Validation.Invalid`; a blank text counts as left out before this is checked, so an id next to a blank text is valid. The server turns the text into the id:

- it is matched with the linked entity's key if it has one, else with the property that names its records (for a lookup its code or name), trimmed and without regard to case;
- only records the caller can see are matched: the caller's tenant, what [record access](record-access.md) shows, not deleted ones;
- a blank text names nothing and is the same as leaving the property out, so a link that the create request requires is then `Eolent.Validation.Required`;
- no match is `Eolent.Validation.UnknownValue`, and nothing is ever created to make one match;
- more than one match is `Eolent.Validation.Ambiguous`;
- a link to the same entity may name a record of an earlier row of the same request. A check resolves it too: it behaves as the create does up to the point where nothing is kept, so a later row sees the earlier ones.

The `field` of such an error is the property the row used. A department of an owned record is named in the same way, among the departments the caller may name.

A reference into another module follows the [cross-module reference rules](../docs/adr/0009-cross-module-references.md); an implementation MAY accept only the id for it.

## 5. Keys

An entity with a unique key skips a row whose key belongs to a record the caller can see, and counts it in `skipped`. The record is not changed. A row is checked first: one with an error is reported and not skipped, also when its key exists. This check covers the properties, the validation of the create request and the linked names.

The **business rules** inside the create do not run for a row that is skipped, so a value that only such a rule would refuse is not reported there. This gap is accepted: nothing of a skipped row is written, so the wrong value reaches no record, and a person who wants to know whether an existing record is right reads the record. Sending the same rows of a keyed entity again therefore creates nothing.

- Two or more rows of one request with the same key are an error of **each** of them, `Eolent.Validation.Duplicate`. For a key that is unique within a parent, it is the same key in the same parent.
- A key that belongs to a record of the same tenant that [record access](record-access.md) hides from the caller, or to a deleted one, is not skipped: the row is an error whose `code` is the module's code that a create would answer with for that duplicate, or `Eolent.Validation.Duplicate` where the module has none, with a message that names no record ([soft delete](soft-delete.md) section 6). A key that only another tenant has is no clash: keys are unique within a tenant.
- Whether two keys are the same is decided as the entity's unique rule decides it: two keys are one exactly when a create would refuse the second as a duplicate. The trimming and the disregard of case that section 4 uses for linked names do not apply unless that rule has them.

**Other unique rules.** A row that breaks a unique rule other than the key, against a record that exists or an earlier row of the request, is an error of that row with the same choice of `code` as a hidden key above. This holds for every unique rule of the entity, one enforced only by the database included: it MUST NOT make the request fail with a `5xx`, and MUST NOT keep the other rows from being checked.

An entity without a key skips nothing: the same rows sent again are created again.

## 6. Audit and events

Each created record has its ordinary `create` entry and publishes its ordinary events. A request with `dryRun` `false` and no errors has one more entry: `kind` `action`, `action` `import`, `resource.type` the entity and no `resource.id`, with `count`, the number of records created ([audit contract](audit.md)). The entry never holds the rows.

## 7. Limits

One value for the deployment, set by the operator, limits the number of rows of a request; the default is 5,000. The size limit of the request MUST allow that many rows of ordinary size. A request MAY carry an `Idempotency-Key` as any operation with a side effect ([API conventions](api-conventions.md) section 7); a check ignores it.

## 8. Conformance

The category "Import" of the [conformance suite](conformance/README.md) runs when the fixtures say `import` in `deployment.capabilities`. It checks: a check with right and wrong rows reports every one and leaves no record and no audit entry; the same rows without the wrong ones are created, with one `import` entry; the same request again creates none; two rows with one key; a row that breaks another unique rule; a name that exists only in another tenant is no match; a caller without the permission is `403`; more rows than the limit is `400`.
