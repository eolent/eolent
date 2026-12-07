# ADR 0018: Imported entities over an existing database

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

A company often has a database that another application writes to and keeps running, for example a public website or an online shop, and no administration screens over it. Eolent can generate those screens from an API, but today it only knows entities that it creates itself: it owns their tables and migrations, gives them UUID identifiers and `createdAt`/`updatedAt` timestamps, and keeps a version for optimistic concurrency.

The tables of an existing database usually have whole-number keys, often no timestamps, no version, and no tenant column, and another writer changes them at any time. The application that owns them must keep working, and its tables must not be locked or changed without a person's consent.

## Decision

1. **Commands.** `eolent db import` reads an existing schema without writing to it and generates a module whose entities are mapped onto the chosen tables (an *imported entity*), together with a report of what was mapped and skipped and an adoption script. `eolent db adopt` changes the database: with `--apply` it runs the adoption script after an interactive confirmation, and in a non-interactive session only with `--yes`. An agent never passes `--yes` without the user's explicit consent. A person may instead run the script with their own tools. The MCP tools for both commands are added to the tools contract ([tooling](../../spec/tooling/README.md)) when the first stack builds them.
2. **Identifiers.** The API identifier of an imported entity is a UUID column, `eolent_id`, added to the table with a database default, so that existing rows get one when it is added and rows inserted by the other application get one automatically. The table's own primary key stays the key inside the database and in its foreign keys, and never appears in the API, cursors included. A table whose primary key is already a UUID uses that key and gets no added column. The identifier rule of the [API conventions](../../spec/api-conventions.md) is unchanged.
3. **Version.** The concurrency token of an imported entity comes from a value the database maintains on every write, whoever writes, so that a change by the other application makes a stale edit fail with `412` instead of being overwritten. Each implementation names its source per database. An entity whose database offers no such source declares the concurrency capability absent and sends no `ETag`.
4. **Adoption without long locks.** The script adds columns in a form that does not block the other application on large tables: the column is added without a default, the default is set, existing rows are filled in batches, and only then is the column made required and indexed. Steps that cannot run without blocking are listed separately at the top of the script, with row counts, as steps for a maintenance window. The script runs outside any enclosing transaction, because the batches commit one by one and online index creation cannot run inside a transaction; its header says so, and `db adopt --apply` runs each statement on its own. Each script comes with a rollback script. Before adoption, the owner answers a fixed list of questions about how the other application uses the tables (inserts without a column list, reads by column position, ORMs that drop unknown columns, copies by column position, triggers); `db adopt --apply` refuses to run while an answer is missing or says the application would break.
5. **Timestamps.** A resource of an imported entity MAY omit `createdAt` and `updatedAt` when the table has no columns that hold them; its OpenAPI description then does not declare them. Columns that hold them are mapped when the user confirms them in the import report. Eolent does not add timestamp columns to someone else's tables.
6. **Tenancy.** Imported entities are bound-tenant entities ([ADR 0017](0017-single-and-multi-tenant-deployments.md)): no tenant column, all rows in the tenant the deployment configures for the module, `tenantScoped` operations for that tenant's users. Host principals do not get access to them through `none` operations.
7. **Name clashes.** When a chosen table already has a column named `eolent_id` or the name of a version column that Eolent would add, and that column is not one Eolent can reuse, the import stops and reports it. It never renames silently.
8. **Timestamps without a time zone.** A column that stores a time without a time zone is read in a zone the deployment configures, UTC by default, and the import report states the zone per column. The API still returns UTC, as the API conventions require.
9. **Delete.** Delete operations of imported entities are off by default, because the other application's foreign keys and logic may depend on rows. The import report can switch them on per entity.
10. **Eolent's own tables.** The tables Eolent itself needs (identity, audit, outbox, localization and others) go into a separate schema, `eolent`, where the database has schemas, and into the same database with their usual prefixes where it does not. The imported tables are never moved.
11. **Database user.** The application runs as its own database user, which may read and write the chosen tables and owns the `eolent` schema. The adoption script runs once as a separately privileged user. The import report writes the grants.
12. **Drift.** At start-up the application checks that every mapped table and column still exists, and is not ready otherwise. Extra columns are allowed. A repeated import compares the schema with the previous report and writes changes to existing entities as a patch, because generated code belongs to the user and is never rewritten.

## Consequences

- The API conventions allow `createdAt` and `updatedAt` to be absent on resources of imported entities. Every other rule of the API, permission, audit and event contracts applies to imported entities unchanged.
- The conformance suite gains a sample database with integer keys and a fixture for an imported module bound to one of two tenants, checking that identifiers are UUIDs, that foreign keys are UUIDs on the wire, that lists page by the table's key without exposing it, that the version changes when a row is changed directly in SQL, and the bound-tenant isolation. The fixture and tests follow in a separate change.
- Writes made by the other application are not in Eolent's audit log. Business rules that the other application enforces in its own code are not in the schema, so the generated screens do not enforce them until someone adds them to the generated rules.
- Adding columns is a change to someone else's tables. It may break an application that inserts without a column list, reads by column position or validates its schema, so it is never done without the owner's answers and consent, and always with a rollback script.
- The claims about locking are assumptions until each implementation measures the adoption script with concurrent writers on every database version it supports.

## Alternatives considered

- **Use the table's own key as the API identifier.** Rejected: the identifier rule requires UUIDs, and whole-number keys can be guessed and enumerated.
- **A version column that only Eolent writes.** Rejected: it would miss changes made by the other application, and a stale edit would overwrite them.
- **Add `createdAt` and `updatedAt` columns.** Rejected: two more columns in someone else's tables, kept correct only with triggers on some databases.
- **Copy the data into Eolent's own tables.** Rejected for this use: the other application keeps writing to its tables, so a copy goes stale; a one-time migration is a different task.
- **Never run the adoption script from Eolent.** Rejected: the batched, online form is easy to get wrong by hand; the confirmation and the questions keep it a person's decision.
- **Put Eolent's tables into the other application's schema, or into a separate database.** Rejected: the first clutters a schema someone else owns; the second breaks the single transaction between a change and its audit event.
