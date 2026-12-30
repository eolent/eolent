# History contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how a person who may read a record sees **the history of that one record**: who changed what and when, without access to the audit log of the whole tenant. It builds on the [audit contract](audit.md), the [permission contract](permissions.md), the [tenancy contract](tenancy.md), the [API conventions](api-conventions.md), the [soft delete contract](soft-delete.md), the [record access contract](record-access.md) and the [lines contract](lines.md). The decision is [ADR 0047](../docs/adr/0047-history-of-one-record.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Declaring it

An entity declares `history: true` in its manifest ([module schema](module.schema.json)). The entity MUST have a read by id, MUST be audited (`auditing`) and MUST be tenant data (`tenantScoped` or `boundTenant`). A [lines](lines.md) entity MUST NOT declare it: its history is part of its record's. The manifest MUST declare the permission `Module.Plural.ReadHistory`, scope `tenant`, and an implementation MUST refuse to load a manifest that sets `history` without it. An implementation that does not support this contract MUST refuse to load a manifest that sets `history`.

The history is read from the audit log, so it exists only in a deployment that has the audit module. A module MUST NOT read the audit module's tables; the audit module offers the reading to the modules through the kernel.

## 2. The operation

`GET /api/v1/<things>/{id}/history`, with the `operationId` `<module><Plural>History` and `x-eolent-permission` `Module.Plural.ReadHistory`. It is an operation of the record, not of the log.

The caller needs `Module.Plural.ReadHistory` **and** the permission of the record's read. A caller without either gets `403 Eolent.Forbidden`. No permission of the [audit log](audit.md) is needed.

The record is then found **by the rules of its own read**: a record of another tenant, one that [record access](record-access.md) hides from the caller, one that was never there and one that is purged or deleted for good are `404 Eolent.NotFound`, one answer for all. So the owner of an own record who holds `ReadHistory` sees its history without the entity's `readAll`, entries made by others included.

**A soft-deleted record** ([soft delete](soft-delete.md)) is `404` for its read, and its history is `404` too, **except for a caller who holds the entity's `Restore` permission**: that caller reads the history, so as to see what was deleted and by whom before restoring it. Record access applies as before. After a restore the history is whole for everyone who may read it.

## 3. The answer

`200` with a page of entries, **newest first** by `occurredAt`, entries of one time in a stable order:

```json
{
  "items": [
    {
      "id": "…", "occurredAt": "2026-12-30T14:05:00Z",
      "actor": { "type": "user", "id": "…", "name": "Jana Novakova" },
      "kind": "update",
      "resource": { "type": "Orders.Order", "id": "…" },
      "changes": [
        { "path": "/state", "old": "open", "new": "closed" },
        { "path": "/customerId", "old": "…", "new": "…", "oldName": "Acme", "newName": "Globex" },
        { "path": "/accountNumber", "redacted": true }
      ]
    }
  ],
  "nextCursor": null
}
```

The query takes `limit` (1 to 200, **default 20**) and `cursor` only. It is not a list operation of [API conventions](api-conventions.md) section 5: it has one order and no `sort`, `filter` or `q`, each of which is `400 Eolent.Validation`, and no `totalCount`. A `limit` outside the range is `400 Eolent.Validation`. `nextCursor` is always written and is `null` on the last page.

### 3.1 Which entries

The entries of the tenant with `outcome` `succeeded` and `kind` `create`, `update`, `delete`, `restore` or `action` whose `resource` is the record, or whose `parent` is the record (the entries of its [lines](lines.md), removed lines included). **Not** shown: reads, refused attempts, tenant switches, and the entries of other resources, such as those of the files of the record.

### 3.2 What an entry has

An item has these properties of the [audit entry](audit.md) and **no other**: `id`, `occurredAt`, `actor`, `onBehalfOf`, `kind`, `action`, `resource`, `parent` (an entry of a line, and only that), `changes`, `changesTruncated` and `count`. The trace id, the client, the operation and the tenant are not shown. `actor` and `onBehalfOf` have `type`, `id`, `level` and `name`.

Properties with no value are left out.

### 3.3 Values that are not shown

A value the audit log recorded as `redacted` stays so: `path` and `redacted`, no `old`, no `new` and no name. So does the value of a property that is sensitive ([audit](audit.md) section 5) **under the manifest loaded now**, whatever the log holds from before. The history is made from the log each time and MUST NOT keep a copy of its own, so what was [redacted of an erased record](audit.md) is redacted here too.

### 3.4 Names

Names are **looked up when the history is read** and are not written into the log, which cannot be erased. A name is given only when the caller may see it; without it the entry has the id alone, and an interface says "a user" or "a record" with the id.

- **People** (`actor.name`, `onBehalfOf.name`, and the names of an owner in `changes`): a caller who holds `Identity.People.Read` or `Identity.Users.Read` gets the display name the person has now, also of a person who is disabled. A display name that contains `@` is an address and is not given. A person who is gone has no name. A `name` that an entry of the log carries MUST NOT be used.
- **Linked records** (`oldName`, `newName` of a change of a reference property): the name the linked record has now, only when the caller could read that record: its permission, the tenant and record access. The name of a soft-deleted record is given only to a caller who may restore it.

## 4. What it does not promise

- **Delay.** The log is written after the change ([audit](audit.md) section 1.1), so the newest change can be some seconds late. An interface offers to reload.
- **Retention.** The history goes back as far as the deployment keeps the log. Its documentation and the interface MUST say so.
- A reading of the history of an entity with `auditReads` is a read of the record and is recorded as one.

## 5. Conformance

The category "History" of the [conformance suite](conformance/README.md) runs when the fixtures say `history` in `deployment.capabilities`.
