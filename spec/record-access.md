# Record access contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how an entity can show each person only the records that are theirs: records owned by a person, or by a department, with a permission that lifts the rule for people who may see all of them. It builds on the [tenancy contract](tenancy.md), the [permission contract](permissions.md), the [API conventions](api-conventions.md) and the [audit contract](audit.md). The decision is [ADR 0034](../docs/adr/0034-own-records.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. The rule of an entity

An entity declares one rule in its manifest (`recordAccess`, section 2):

| Rule | A record belongs to | Who sees it without the lifting permission |
|---|---|---|
| `none` (the default, no `recordAccess`) | nobody: every record of the tenant is visible to whoever holds the read permission | everyone with the permission, as before |
| `person` | the person who created it (or a person it was given to, section 4) | that person |
| `department` | one department of the tenant | every member of that department |

An implementation that claims this contract MUST apply the rule below to every entity that declares it, and MAY refuse to load a manifest that declares a rule it does not support.

## 2. Declaring it

`recordAccess` is an optional object on an entity of the manifest ([module schema](module.schema.json)):

| Property | Required | Meaning |
|---|---|---|
| `rule` | yes | `person` or `department` |
| `readAll` | yes | The name of the permission that lifts the rule for reading: whoever holds it sees every record of the tenant |
| `writeAll` | yes | The name of the permission that lifts the rule for writing (section 4): whoever holds it may also change, delete and give away every record of the tenant |

Both permissions MUST be declared in the manifest, start with the module's PascalCase name, and have scope `tenant`. The generator names them `Module.Plural.ReadAll` and `Module.Plural.WriteAll`. `readAll` is a prerequisite of `writeAll`: a record that the caller may not see is `404` (R1) before any permission of writing is asked, so `writeAll` without `readAll` lifts nothing, and a role that gives `writeAll` MUST give `readAll` too. `readAll` alone is useful: a person who may read everything may not change everything. The tenant administrator holds both, as it holds every tenant permission the installed modules declare.

The entity MUST be `tenantScoped`: the rule narrows what the tenant filter lets through and does not replace it.

## 3. What a caller sees

The rule is a second condition next to the tenant condition, applied **in the data layer** to every read of the entity, so that no operation, report or lookup of the module has to remember it. For a caller who does not hold `readAll`, a record is visible when:

- rule `person`: the record's owner is the caller;
- rule `department`: the record's department is one the caller belongs to (section 5).

The [lines](lines.md) of a record are visible when the record is: they declare no rule of their own, and their list is filtered by the visibility of their records.

A record that is not visible **does not exist for the caller**:

- **R1.** A request that names it by id (read, change, delete, a nested operation such as the [files](files.md) of a record) is `404 Eolent.NotFound`, the same answer as for an id that does not exist. The answer MUST NOT depend on whether the record exists.
- **R2.** A list leaves it out. So does a count, `totalCount`, a facet, an aggregate, an export and a search. A filter, a sort or a cursor MUST NOT make an invisible record or a value of it observable.
- **R3.** **One exception: a reference.** A record the caller can see may hold the id of an invisible record (an invoice that points to a contract of another department). The representation keeps the id, as it holds it anyway, and nothing more: no name and no other property. A client MAY tell the person that the record exists and they have no access; a request for it by id is still R1.
- **R4.** **One exception: a unique value.** A rule of uniqueness is not narrowed by the owner. A create or change that repeats the unique value of an invisible record is the same `409` (the module's own code for a duplicate, or [`Eolent.Duplicate`](error-format.md) where it has none) as for a visible one, with a message that names no record and does not depend on whether the clash is visible. The caller thereby learns that the value is taken, and nothing else.

A caller who holds `readAll` sees every record of the tenant, as for an entity without a rule.

## 4. Who writes, and who owns

- **Create.** The owner is set by the server: the caller for rule `person`; for rule `department`, the department named in the body (`departmentId`), which MUST be one the caller belongs to, or the only one the caller belongs to when the body names none. A caller who holds `writeAll` may name any active department of the tenant. A department the caller may not name is `400 Eolent.Validation` with the item code `Eolent.Validation.UnknownValue` at `/departmentId`, the same answer as for a department that does not exist. A caller who belongs to no department, or to two or more, and names none gets the same `400` with the item code `Eolent.Validation.Required` at `/departmentId`: nothing is chosen for the caller. The owner is never taken from any other property of the body.
- **Change and delete.** A record the caller cannot see is `404` (R1). A caller changes or deletes a record that is theirs by the rule (section 3) under the permissions of the entity's own operations, as before, except the owner field, which changes only as described under "Giving a record away". A record that the caller sees only because of `readAll` and that is not theirs by the rule may be changed or deleted only with `writeAll`: without it the answer is `403 Eolent.Forbidden`, after `401` and `404` as for any operation.
- **Giving a record away.** Changing the owner (`ownerUserId` for rule `person`, `departmentId` for rule `department`, by the entity's change operation) needs `writeAll`, is a change like another one (`version`, `If-Match`, audit entry) and MUST name an existing person of the tenant or an active department.
- **The representation.** A record of an entity with a rule has one more property: `ownerUserId` (rule `person`) or `departmentId` (rule `department`), a string (UUID), `null` for a record that has no owner (below). `ownerUserId` is set by the server and changed only as described under "Giving a record away"; `departmentId` is sent on create and on change as described above.
- **A record without an owner.** The owner column is nullable in storage. A record created while the rule is in force always has an owner, except one written by a [load](load.md) of old data that has none for it; a record that existed before the entity became owned has none. A record without an owner is visible only to callers who hold `readAll`, until one of them gives it an owner.

## 5. Departments

The platform module `identity` keeps the departments of a tenant and who belongs to them. A department has `id` (UUID), `name` (unique in the tenant, case-insensitively) and `isActive` (boolean, default `true`). A person may belong to any number of departments. A department is **not deleted**: it is deactivated, because records may belong to it. An inactive department keeps its records and its members; it cannot be named when a record is created or given away, and it is not offered by pickers.

| Operation | Method and path | Success | Permission |
|---|---|---|---|
| List departments | `GET /api/v1/departments` | `200`, an ordinary list | `Identity.Departments.Read` |
| Create | `POST /api/v1/departments` | `201` | `Identity.Departments.Create` |
| Read, change | `GET`, `PATCH /api/v1/departments/{departmentId}` | `200` | `Identity.Departments.Read`, `Identity.Departments.Update` (`If-Match`, [API conventions](api-conventions.md) section 7) |
| List members | `GET /api/v1/departments/{departmentId}/members` | `200`, a list of users | `Identity.Departments.Read` |
| Add a member | `PUT /api/v1/departments/{departmentId}/members/{userId}` | `204`, a repeat is `204` too | `Identity.Departments.Update` |
| Remove a member | `DELETE /api/v1/departments/{departmentId}/members/{userId}` | `204`, a repeat is `204` too | `Identity.Departments.Update` |
| My departments | `GET /api/v1/me/departments` | `200`, the active departments of the caller | none: every authenticated caller |

- A change of membership may take up to 60 seconds to be seen by the person it concerns: an implementation MAY cache the departments of a person for at most 60 seconds, the same bound as for effective permissions (spec/permissions.md). It takes effect on the next request only when nothing is cached. A person who is removed keeps reading the department's records during that bound.
- The user must be a user of the tenant: another tenant's user is `404`, as every other id.
- Adding and removing a member, creating and changing a department are audited (`Identity.Department`), like other changes of the identity module.
- A host principal in a tenant context may use these operations if it holds the permissions, as for the other operations of the module.
- A department is part of the data the application keeps. Nothing here reads a token: [section 7](#7-groups-of-the-token) says what a deployment may add.

## 6. Code that has no person

Code that runs without a caller (a job, an event handler, an incoming webhook, a delivery of an outgoing one, a migration, the cleanup of files) reaches records of an owned entity only through an **explicit system context**: a named, visible way to say "this code acts for the system", which skips the rule and not the tenant condition. An implementation MUST NOT skip the rule by default: code that runs without a caller and without naming the system context sees **no** record of an owned entity (it fails closed, not open), and that is a bug of that code and not a feature. Use of the system context is audited when it changes a record, with the actor `system`.

## 7. Groups of the token

The groups of the sign-in token are an input to role assignments ([tokens](tokens.md) section 4). An implementation MAY also use them to fill a person's departments, under the same rules as for roles: a token without the `groups` claim says nothing and removes no membership, and the lifetime rule of the token contract applies. This contract does not require it, and a deployment that does not map groups keeps membership with the operations of section 5. Whether an implementation offers the mapping is its own business ([ADR 0033](../docs/adr/0033-own-records-and-group-mapped-departments.md)).

## 8. What follows the rule

An implementation MUST apply the rule to these without a rule of their own, and the conformance suite checks each:

1. List, count, detail, change and delete of the entity's records.
2. The files of a record ([files contract](files.md), F1: the record is found by the rules of the record's own _Get_). A record the caller cannot see has no readable files.
3. The Excel export of a list, which runs the list's own operation.
4. Lookups and searches of other modules and the search of the "Go to" palette: they return only visible records, and a reference follows R3.
5. **The audit log.** An audit entry about a record of an owned entity is shown only to a reader who holds, besides `Audit.AuditLogs.Read`, that entity's `readAll`. An entry whose resource is a record of an owned entity is **omitted** from a list and `404` by id for a reader who lacks it; a count or total of the log does not include it. Entries about other resources are not affected. An entry of a [line](lines.md) follows the entity of its `parent`: it is shown only to a reader who holds that entity's `readAll`.
6. Events and outgoing webhooks carry the record as the system saw it and are not narrowed by the rule: whoever may subscribe to an event (the permission of the subscription, spec/events.md) is trusted with the data of every record of that entity, as a holder of `readAll` is. An operator therefore grants the subscription permission as it grants `readAll`. ADR 0034 decision 9 records this.
7. The [history](history.md) of one record. It follows the rules of the record's own read and not point 5: the owner of a record who holds `ReadHistory` sees its history without `readAll`, the entries of its lines included. The audit log's own list keeps point 5.

## 9. Conformance

The category "Own records" of the [conformance suite](conformance/README.md) runs when the fixtures say `recordAccess` in `deployment.capabilities`. It uses one entity of each rule that the fixtures name, principals in two departments and one who holds `readAll`, and checks R1 to R4, create and give away, the departments operations, the files of an invisible record and the audit rule of section 8. The system context of section 6 cannot be seen from outside: an implementation tests it with its own tests.
