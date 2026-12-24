---
id: ADR-0039
rules:
  - id: ADR-0039-R1
    severity: error
    appliesTo: ['src/*/*.Application/**/*.cs', 'src/*/*.Infrastructure/**/*.cs', 'src/*/*.Api/**/*.cs', 'modules/**/*.kt']
    text: This rule is only about code that reads or writes records of an entity whose manifest sets softDelete to true. It must read them through the data layer's own filter, next to the tenant filter, and never switch that filter off (IgnoreQueryFilters in EF Core, a disabled Hibernate filter, a hand-written query on the entity's table) unless the code is the restore operation, the operation that lists deleted records, the purge operation or the purge job, which ask for deleted rows explicitly. A silent "include deleted" default does not exist.
  - id: ADR-0039-R2
    severity: error
    appliesTo: ['src/*/*.Api/**/*.cs', 'modules/**/*.kt']
    text: This rule is only about the delete operation of an entity whose manifest sets softDelete to true. It must mark the record deleted (IsDeleted, DeletedAt, DeletedBy) and never remove the row; only the purge operation and the purge job remove a deleted row.
---

# ADR 0039: Soft delete and restore: a deleted record can be brought back

- **Status:** Accepted
- **Date:** 2026-12-24
- **Builds on:** [ADR 0006](0006-tenant-isolation-modes.md) (the tenant filter in the data layer), [ADR 0034](0034-own-records.md) (the owner filter next to it).
- **Plan:** `UNDO-DELETE-PLAN.md` in the strategy repository (merged 2026-12-24; decisions UD1 to UD9 accepted by David on 2026-12-23).

## Context

The API conventions already say that an entity with `softDelete: true` is "soft-deleted and hidden from all other operations", and the audit contract already has the kinds `delete` and `restore`. Nothing else is specified: no way to bring a record back, no list of deleted records, no retention, no rule for a unique value of a deleted record. The .NET kernel has a marker interface and no filter, Kotlin reads the flag and does nothing, and the generated delete removes the row. A person who deletes a contract by mistake loses it, and only a database backup brings it back.

## Decision

1. **The manifest flag `softDelete: true` is the switch**, per entity. The contract is [spec/soft-delete.md](../../spec/soft-delete.md).
2. **A delete keeps the row** and records who and when (`IsDeleted`, `DeletedAt`, `DeletedBy`). The data layer hides deleted rows from every query of the entity, next to the tenant filter and the owner filter, so list, count, detail, search, lookups, the export and the files of the record follow without a rule of their own.
3. **Restore and Purge are operations with their own permissions**, `Module.Plural.Restore` and `Module.Plural.Purge`, both tenant scope. A holder of either may list deleted records; Purge does not allow restoring. The tenant administrator holds both.
4. **A unique value is reserved while its record is deleted.** A duplicate is the ordinary `409`, restore never clashes, and the message does not name a record.
5. **Retention is one period for the deployment**, default 30 days, set by the operator. A job removes deleted rows for good after it, with their file rows and secrets; `0` means purge at once, which leaves nothing to restore.
6. **Purge removes the record, not the audit log.** The audit entries of a purged record stay; a purge is one more entry of kind `delete` with `operation` `purge`.
7. **Soft delete does not cascade.** A record that points to a deleted one keeps its reference and shows it as deleted; a new reference to a deleted record is refused.
8. **It is free.** Soft delete, restore, purge and one retention period are not on the [list of planned commercial add-ons](../free-and-commercial.md#planned-commercial-add-ons). The retention and legal hold of the Approvals add-on concern its evidence, not the records of an application; a legal hold, a retention period per entity or sealed evidence would be a new reserved item and needs its own decision (ADR 0028).

## Consequences

- Every query of a soft-deletable entity gets one more condition; the filter is below the services, so a new surface is covered, and rules ADR-0039-R1 and R2 and the conformance category keep the places that read the entity honest.
- Deleted rows stay in every table and index until the purge, and the purge job is the first job a large tenant notices; it deletes in batches.
- An existing entity changes behaviour only when its builder runs the command that makes it soft-deletable; it is never a silent upgrade.
- A deleted record still holds its unique values, so a person may see "the number is taken" for a record they deleted; the message may say so to a caller who holds Restore or Purge (the spec makes it optional, so the conformance suite does not test it), and a person with Purge can free it at once.
- Privacy: a purge removes personal data from the application's tables and files, **not** from the audit log's earlier change sets. The deployment documentation says so; a request to remove those values from the log is outside this version.

## Alternatives considered

- **Release a unique value on delete.** Rejected: it needs a partial unique index, which MySQL does not have, and a restore may then fail on a clash, which is the worst moment for the person who clicks Undo.
- **A trash table per entity.** Rejected: a second schema to keep in step with every entity, and restore would have to write back through the application's rules.
- **Hard delete plus database backups.** Rejected: it is what exists today.
- **A retention period per entity.** Deferred: one period is enough for version one.
