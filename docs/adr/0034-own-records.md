---
id: ADR-0034
rules:
  - id: ADR-0034-R1
    severity: error
    appliesTo: ['src/*/*.Application/**/*.cs', 'src/*/*.Infrastructure/**/*.cs', 'src/*/*.Api/**/*.cs', 'modules/**/*.kt']
    text: This rule is only about code that reads or writes records of an entity whose manifest declares recordAccess. It must read them through the data layer's own filter, next to the tenant filter, and never switch that filter off (IgnoreQueryFilters in EF Core, a disabled Hibernate filter, a hand-written query on the entity's table) unless the code runs under the explicit system context and says so; code that runs without a caller and without the system context must see no record of such an entity.
  - id: ADR-0034-R2
    severity: error
    appliesTo: ['src/*/*.Api/**/*.cs', 'modules/**/*.kt']
    text: This rule is only about HTTP operations on an entity whose manifest declares recordAccess. A record the caller may not see must be answered with 404 Eolent.NotFound, the same answer as for an id that does not exist, never with 403, and never with a message, a count or a total that tells whether it exists.
---

# ADR 0034: Own records: people see only the records that are theirs

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

An Eolent permission is all or nothing for a tenant: `Contracts.Contracts.Read` shows every contract of the tenant. A department register or a form of requests therefore shows everybody's records to everybody, or each builder writes the check by hand in every service, which is where leaks come from. The tenant filter ([ADR 0006](0006-tenant-isolation-modes.md)) already puts one condition next to every query of tenant data; a second condition can sit in the same place, so that a list, a detail, an export, a file and a lookup follow it without each of them remembering.

[ADR 0033](0033-own-records-and-group-mapped-departments.md) decided which parts are free and that mapping sign-in groups to departments is a planned commercial add-on. This ADR decides the rule itself.

## Decision

1. **An entity declares one rule**: `person` (a record belongs to a person) or `department` (it belongs to a department of the tenant), in its manifest (`recordAccess`, [record access contract](../../spec/record-access.md)). There is no record owned by a person and a department at once in this version.
2. **The rule is enforced in the data layer**, as a second condition next to the tenant condition. A record the caller may not see answers `404` like a record that does not exist.
3. **The rule is lifted by permissions, not by a new scope**: each owned entity has a `readAll` and a `writeAll` permission, declared in the manifest. The tenant administrator holds both because it holds every tenant permission.
4. **Departments are data the application keeps**, in the identity module: a department, its members, and the operations to manage them. A department is deactivated, never deleted, because records may belong to it. Nothing is read from a token in this version; the specification allows an implementation to fill departments from the token's groups.
5. **Code without a person uses an explicit system context.** Code that runs without a caller and without naming it sees no record of an owned entity: a missing context fails closed.
6. **Everything follows without a rule of its own**: the files of a record, the export of a list, searches and lookups, and the audit log (an entry about a record of an owned entity is shown only to a reader who also holds that entity's `readAll`).
7. **Two answers tell a little, and are decided.** A reference inside a record the caller sees keeps its id and nothing more (a screen may say the record exists and the caller has no access). A unique value that clashes with an invisible record is the ordinary `409` without a name, which tells the caller that the value is taken.
8. **A record without an owner is valid**: the owner column is nullable, records that existed before an entity became owned have none, and only callers who hold `readAll` see them until one of them gives them an owner.
9. **Events and webhooks are not narrowed.** An event carries the record as the system saw it. The permission to subscribe (or to create a webhook subscription) is the lifting permission for event data: it is granted with the care of `readAll`, and the contract says so. Narrowing an event to each subscriber is not possible for an outgoing webhook, which has no reader.

## Consequences

- A module author declares the rule once; no service of that module checks ownership by hand, and a new surface that reads the entity is covered because the filter is below it. The cost is that every such surface must not bypass the filter (rules ADR-0034-R1 and R2) and a test of the conformance suite covers the surfaces that exist.
- Every list of an owned entity gets one more condition. The owner is indexed together with the tenant; the department condition is a membership test over the caller's few departments.
- The audit module reads the permission set of the reader to decide which entries to show, which is more work than before for a log that was read by one permission.
- A host operator acting in a tenant sees what the permissions it holds say, like any other principal.
- This does not give teams of teams, regions, sharing one record with a named person, or field-level rules. They are not in this version.

## Alternatives considered

- **A third permission scope, `own`.** Rejected: it changes the permission contract of every module, and a second permission is already shown by the role screen.
- **Check in each service.** Rejected: it is what builders do today, and it leaks through every surface that is not the service (exports, files, lookups).
- **Row-level security of the database.** Rejected for now: it differs on each database and is a recommendation, not a requirement, for the tenant ([ADR 0006](0006-tenant-isolation-modes.md)); the data layer's filter works the same on all of them.
- **Answer `403` for a record the caller cannot see.** Rejected: it tells the caller that the id exists.
