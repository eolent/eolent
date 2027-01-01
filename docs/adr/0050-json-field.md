# ADR 0050: A JSON field type

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Some facts differ from record to record: the attributes of products of different kinds, settings that belong to one row, what another system sent along. Without a field type for it a module either adds many optional columns or writes JSON into a long text by hand, with no check. A document database would answer far more than this need.

## Decision

1. **One field type, `json`**, on the platform's relational databases. Its value is a JSON object; the contract is [API conventions](../../spec/api-conventions.md) section 4.
2. **Free by default, typed by hand.** The tools generate a free object. A module that knows the shape binds it to a type of its own and checks it.
3. **Limited** to 40,000 characters and 32 levels, the limits of a long text.
4. **Replaced as a whole by `PATCH`.** A merge that goes into the value could not keep a `null` in it and would surprise a client that sends what a form holds.
5. **Not searched.** No sort, filter or search, and no index. What has to be found is a field.
6. **Stored** as `jsonb` in PostgreSQL, `nvarchar(max)` with a check that it is JSON in SQL Server, and `json` in MySQL.
7. **It is free** and on no list of planned commercial add-ons.

## Libraries

None is added: each stack uses the JSON library and the database driver it already has.

## Consequences

- Every stack maps the type in the generator, the validation, the OpenAPI description, the audit log, events, import, load and the screens.
- The databases differ in what they keep: member order, white space and precision beyond a double are not promised, so the contract is the same everywhere.
- A later search by a member would be a new decision, with indexes per database.

## Alternatives considered

- **Any JSON value**, arrays and scalars too. Rejected for now: an object is what grows without a change of clients, and widening later breaks nothing.
- **A schema per field in the manifest.** Rejected: it is a type system of its own; a module that has a shape has code.
- **A JSON array for the lines of a record.** Rejected: lines have their own fields, checks and totals.
