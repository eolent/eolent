# Load contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how the data of an old application is loaded into an Eolent application: the mapping, what is written and what is refused, repeating a load, and the check of the result. It builds on the [tenancy](tenancy.md), [permission](permissions.md), [audit](audit.md), [event](events.md), [soft delete](soft-delete.md), [record access](record-access.md), [files](files.md), [settings](settings.md) and [import](import.md) contracts. The decision is [ADR 0045](../docs/adr/0045-loading-old-data.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Parts and commands

| Part | Holds |
|---|---|
| Load library | readers, mapping, load map, batches, resume, marks, merges, series, files, history, checks, report |
| Load program of the application | the loading operations and the application's special steps |
| Mapping file | what this application needs (section 3) |

The **old** system is the source of a load. The **new** application is its target. An **entry** is one item of `entities` in the mapping: one source table loaded into one entity.

| Command | What it does | Writes to the new database |
|---|---|---|
| `plan` | checks the mapping against the schema and the application's model, reads and transforms, lists what would be rejected, marked and left out, and the rows that a unique rule would refuse | no |
| `duplicates` | proposes merge groups (section 10) | no |
| `run` | loads | yes |
| `check` | compares the old and the new data and writes the report (section 12) | no |
| `close` | sets the number series and closes the load (section 9) | yes |

`plan` MUST say which entities of the mapping do not declare `import` in their manifest, because creating their records may call an outside service ([import contract](import.md) section 1).

`plan` MUST name the rows that a unique rule it can read would refuse: two old rows with one value, and a value that a record of the application holds already. It looks at the records of the tenant of the run only, deleted ones included where the rule covers them. It names the entity, the fields, the code of the rule and the legacy identifiers, never the value, and it counts among the rejected rows those that are rejected because the row they refer to is. The rules it can read are those that the application's model declares and those that a module declares for a load; it MUST say that other rules show only in a run. No option loads such rows: the ways out are a merge rule (section 10) or a mapping that makes the values differ.

A load has no dry run of the whole: later rows need earlier ones. A rehearsal is a `run` into a database that is thrown away.

## 2. Who may load

- A load MUST run in a load program that is not the web host of the application.
- No HTTP route of an application MAY reach a load, a loading operation or the load map. The one exception is the test-only operation of a conformance host (section 14).
- The load program acts for the system: it holds the permission `<Module>.Migration.Resolve` (scope `host`) of each module it loads ([ADR 0009](../docs/adr/0009-cross-module-references.md) rule 2). No tenant role holds it.
- A run loads into exactly one tenant, whose id the run is given, and sets the tenant context explicitly ([tenancy contract](tenancy.md) section 4). In a `single` deployment it is the built-in tenant.
- A record of a bound-tenant entity MUST NOT be loaded when the tenant of the run is not its bound tenant.
- An owned entity is reached through the explicit system context ([record access contract](record-access.md) section 6).
- A load MUST NOT write into an [imported entity](../docs/adr/0018-imported-entities.md).
- Only one `run` or `close` MAY work on a tenant at a time. A second one MUST be refused.

## 3. The mapping

The mapping is the file `load/mapping.json` of the application. It is JSON that MAY hold `//` and `/* */` comments, and no trailing commas. It MUST be valid against [load-mapping.schema.json](load-mapping.schema.json) ([examples](load-examples/)). The load MUST check it against the schema and against the application's model before it writes anything, and MUST refuse it as a whole when it fails.

| Property | Meaning |
|---|---|
| `mappingVersion` | `"1"` |
| `source` | short name of the old system, the first part of every legacy identifier |
| `timeZone` | IANA zone of old moments that carry none |
| `secretColumns` | `table.column` names that are never read |
| `entities` | the entries |
| `users`, `series`, `merge`, `files`, `history`, `checks` | sections 9 to 12 |

An entry has:

| Property | Meaning |
|---|---|
| `target` | `Module.Entity` |
| `from` | the source table |
| `alias` | the name used in legacy identifiers in place of `from` |
| `key` | the columns that identify a row of `from` |
| `join` | further tables of the same record: `table`, its `column`, and the column of `from` that it `equals`. A missing row gives empty values; more than one rejects the row |
| `query` | one `SELECT` that is read in place of `from`; `from` still names the rows |
| `where` | conditions, all of which must hold; other rows are **left out** |
| `fields` | one rule for each field that is written, by the name the field has in the API |
| `later` | fields that are filled in a second pass |

A column of a joined table is written `table.column`. A column without a table is one of `from`.

A field rule has exactly one of these:

| Rule | Value |
|---|---|
| `column` | that column. `map` translates it; a value that is not in `map` rejects the row unless `else` is given; an empty value stays empty. `transform` names a function of the load program that is applied first |
| `value` | a fixed value |
| `sum` | the sum of the columns; an empty one counts as 0; all empty gives empty |
| `join` | the texts of the columns that are not empty, with `separator` (default one space) between them |
| `first` | the first column that is not empty |
| `ref` | the new id of the record of that entity whose old key is in `column` or `columns`. `table` names the entry (its `alias` or `from`) and is required when the entity has several entries |
| `user` | the new user id of the old user whose id is in that column (section 11) |

`default` gives the value of a rule that yields empty. A record that uses it is marked.

Two entries with the same `target` MUST differ in the name used in their legacy identifiers (`alias`, else `from`). One source row MAY be read by several entries.

**Order.** Entries are loaded so that the target of every `ref` comes first. Fields named in `later` are left empty in the first pass and written after all entries. A cycle of references that `later` does not break MUST be refused. A field in `later` MUST be one that the record can be stored without.

A **condition** (`where`, `only`, `when`) is a `column` with exactly one of `equals` (a value), `in` (a list of values) or `empty` (`true` or `false`). Values of `map` and conditions are compared with the old value written as text by section 8.1.

The other parts of the mapping are:

| Part | Properties |
|---|---|
| `users` | `from` (the table), `key`, `signInName`, `email`, `active` (columns) |
| `series` | per series: `shape` and `fields`, each an `entity` and a `field` |
| `merge` | per entity: `entity` and `by`, each a `field` with an optional `compare` (`exact`, the default, `lowerCase` or `lettersAndDigits`) |
| `files` | `entity`, `table` (the name in the record's legacy identifiers), `from` (the table of files), `record` (the columns with the record's old key), `path`, `name` (both columns; without `name` the last segment of the path), `folder` |
| `history` | `entity`, `table` (as in `files`), `from` (the table of changes), `key` (of a change), `record` (the columns with the record's old key), `at`, `user` (columns), `kind` (`column` and `map` to `create`, `update` or `delete`), `changes`: each a `field`, the columns `old` and `new`, an optional `when` and `confirmed` |
| `checks` | section 12.2 |

A relative `folder` starts at the folder of the mapping file.

Within an entry, rows are processed in ascending order of `key`, so the same data gives the same result.

A value mapped to a [JSON field](api-conventions.md#json-fields) is JSON text, a column of a JSON type or, in a folder of JSON files (below), a property whose value is an object. A value that is not a JSON object, or breaks a limit of the field, rejects the row.

## 4. Reading the old data

- A load MUST NOT write to the old system: no table, no row, no file.
- A load MUST read the old database in read-only transactions, and in one snapshot per run. Where the database has no read-only transaction, the load MUST refuse a database user who can write.
- A load SHOULD be given a read-only database user, and MUST say in `plan` and in the report when its user can write.
- A `query` MUST be a single statement that only reads, and MUST NOT hold a `;`, not even in a text. The mapping's schema checks how the query begins and that it has no `;`; it cannot see a statement that begins with `WITH` and writes. That one is refused by the read-only transaction of this section or by the rights of the database user (LT6).
- The connection string MUST come from the environment variable `EOLENT_LOAD_SOURCE` and MUST NOT be in the mapping, a log or the report.
- A column that is in `secretColumns`, or whose name ends with `password`, `secret`, `token`, `apikey` or `privatekey` (compared without case, `_` and `-` removed), MUST NOT be selected. A mapping that names such a column MUST be refused. A `query` whose result has such a column MUST be refused before a row is read.
- A field that holds a secret of the record ([settings contract](settings.md) section 2a) MUST NOT be a target.
- A load MUST also read a folder with one file `<table>.json` per table, an array of objects whose properties are the columns. It is meant for development and tests.

## 5. Loading a record

A **loading operation** is the module's own way to create or update a record from a load. It differs from a create and from an [import](import.md) as follows.

| | Create and import | Loading operation |
|---|---|---|
| Tenant, types, lengths, unique rules, references that exist | enforced | enforced: the row is rejected |
| Business rules | refused | loaded and marked |
| Id, number, created and changed times, who | made now | from the source and the load map |
| Events, jobs, e-mail, webhooks | as usual | none (section 6) |
| Audit | an entry per record | one entry per entity and run (section 7) |
| A record that has the same unique value and that no load made | refused or skipped | the row is rejected |
| A record that a load made from the same old row | not known | section 9.2 |

### 5.1 Rejected

A row is **rejected** when it cannot be stored truthfully or safely. It is always rejected when:

- a value has the wrong type, is too long or too precise, or a required value is empty and has no `default`;
- it breaks a unique rule, also against a deleted record ([soft delete contract](soft-delete.md) section 6);
- a reference has an old value and no record to point to, or points to a deleted record. Where the old row it names has a tombstone (section 9.3), the record was erased here: the code is `Eolent.Load.ReferenceErased`, with the name of the field, so that it is told apart from a reference that the mapping gets wrong;
- a text is not valid UTF-8 or holds the zero character;
- it breaks a rule that the database enforces;
- it breaks a rule that the module has not named as one that may be marked.

A rejected row writes nothing and does not stop the run. A load MUST NOT adopt or merge a record that it did not create because a value is the same.

### 5.2 Marked

A module names the business rules that its loading operation MAY pass, such as totals that agree, a state that can be reached or a check digit. A row that breaks one of them MUST be loaded as it is, without correcting or recomputing it, and marked. The rule that refuses a new reference to a deactivated record ([ADR 0009](../docs/adr/0009-cross-module-references.md) rule 2) is such a rule: a reference that the old row already had is not a new one.

- A **mark** holds the tenant, entity, record id, rule code and field. The code is the one a create would report.
- A record loaded with a `default` has the mark `defaulted`. A record of an owned entity without an owner has the mark `no-owner`. A `later` reference without a target has the mark `unresolved`. The row waits: a later `run` that finds the target MUST fill the reference in and take the mark away, also when the old row did not change, and MUST NOT write the record again while the target is still missing.
- A load rewrites the marks of each record it writes. Nothing else changes them, except that erasure and purge remove them.
- The ordinary rules apply at the next ordinary change of a marked record.

### 5.3 Modules without a loading operation

Such a module is loaded by its normal create inside a **load scope**, which keeps the silence of section 6, the ids of section 8 and the audit rule of section 7. A row that breaks any rule is rejected. Times and the creator are set as by any create, and existing records are not updated: a changed old row is listed as `not-updatable`. An entity whose create assigns a number that people see MUST NOT be loaded this way.

A record of another module is reached only through that module's contracts.

### 5.4 Left out by a writer

A writer may leave a row out by a code of its module, for an old row for which there is nothing to write. Nothing is written and no map row is made; the row is counted in `leftOut` and listed with that code; and a later run asks again. A module names the codes by which its writer MAY do so; any other code rejects the row. Only a row that would make a new record can be left out. A `plan` does not create, so it does not say which rows a writer will leave out.

### 5.5 Lines of a record

A [lines entity](lines.md) has no create of its own in the API, and a load is not bound by that ([lines contract](lines.md) section 1). It is loaded by **an entry of its own**, one old row to one line, whose loading operation adds the line to its record through the module. The mapping names the record in the field that holds its id (such as `orderId`) with `ref`, so records are loaded before their lines.

- The **position** is the value of the field `position` where the mapping gives one. Without it a new line goes after the last line of its record, so lines come in the order of the entry's `key`.
- Amounts of lines and totals of the record are **computed by the module** from the stored lines, with the function a save uses. An old total is never written over them. Where the old data kept a total of its own, a check of that column against the record's field shows where the two differ (section 12.2).
- The record is changed in the same unit of work, so its version moves, and the load map follows it (section 9.1). It gets no audit entry of its own (section 7).
- A line that would give its record more lines than the limit ([lines contract](lines.md) section 9) is rejected with `Eolent.Validation.OutOfRange`. A line whose record was rejected or is deleted is rejected as any reference is (section 5.1).
- A line has no version. In its place the load map keeps a **fingerprint** of the line: a hash of every value the database stores for it, its record's id, position and computed amounts included and the tenant id left out. The same stored values MUST give the same fingerprint, so decimals are compared without trailing zeros, moments to the microsecond and JSON values without regard to the order of their members.
- For section 9.2 the line's new record is **changed** when its fingerprint differs from the one in the map, also when a person only moved it to another place among its lines, and **deleted** when a save removed it. The table of section 9.2 then applies as it stands.
- A line that the old data moved to another record, and that the table would update, is rejected with `Eolent.Validation.Invalid` and stays where it is. One that a person changed is kept, and is a conflict, as the table says.

## 6. Silence

- A load MUST NOT publish an event of a module, and MUST NOT queue a message, job, e-mail or webhook.
- The only events of a load are the audit events of section 7, and they MUST NOT be delivered to webhooks.
- A handler that runs in the same unit of work and keeps data of the new database right MUST still run.
- A module that fills a read model from its events MUST give a `rebuild` step, and the load MUST run it after that module's entities.

Jobs that run later see loaded records like any others. The documentation of an application SHOULD say which of its jobs would act on old records.

## 7. Audit

### 7.1 The load entry

A load writes no `create` or `update` entry for a record it loads. For each entity of which it created or updated at least one record it writes an entry with `kind` `action`, `action` `load`, `resource.type` the entity, no `resource.id`, `count`, and `actor` `{ "type": "system", "x-component": "load" }` ([audit contract](audit.md)).

`count` is the number of records of the entity that loads have created or updated and that no earlier load entry counted. The entry MUST be recorded in the same transaction that marks them as counted, so a run that resumes also counts what a stopped run wrote.

Two changes by a load have their ordinary entry as well, with the same actor: an update that replaces a change made by someone else (`--overwrite`), and a delete (`--delete-gone`).

### 7.2 Carried history

`history` in the mapping names the old tables of changes. Each old change of a loaded record becomes one audit entry:

| Audit property | Value |
|---|---|
| `id` | derived as in section 8.2 from the entity `history:<Module.Entity>` and the legacy identifier of the change, `<source>:<from>:<key>` |
| `occurredAt` | the old time |
| `kind` | `create`, `update` or `delete` |
| `actor` | `type` `system`, `x-component` `load`, `x-source` the `source` of the mapping, `x-sourceUserId` the old user's id when there is one |
| `resource` | the loaded record |
| `changes` | the carried fields |

- Entries MUST be published as audit events. A load MUST NOT write the log directly.
- **No personal data enters the log.** An entry MUST NOT hold the name or address of the old user. `x-sourceUserId` is written only when the value of the `user` column is a whole number or a UUID: an old log that names its users by sign-in name or address gives no `x-sourceUserId`.
- A field that is secret, listed in `sensitiveProperties`, or a reference is recorded with `redacted` `true` and no values.
- A text field that is not sensitive carries its values only when its change in the mapping says `confirmed`. Otherwise it is `redacted`.
- A field that the mapping does not name is not carried. Old messages in free text MUST NOT be carried.
- An old value is carried as the field would hold it: the `transform` and `map` of the field's rule apply, and moments are read in the time zone of the mapping. A value that cannot be read as the type of the field (for an enumeration, as one of its names) makes that change `redacted`.
- A field that holds any id counts as a reference.
- `plan` MUST list every field whose values would be carried.
- An entry older than the retention period is not written, and is listed (`expired-history`). The retention of the audit log is a setting of the deployment, so the run is told it; without it no entry counts as old.
- History of an erased record is not carried. History is carried only for a record that the load map holds and that is not deleted; the changes of a merged row go to the record of its survivor.
- A change without a usable key, time or `kind` is rejected like a row. So are two changes with one key.
- A change is published once. The load map remembers it in the same transaction, and a later run publishes nothing for it, also when the old row was changed since: the log is append-only.
- The history of an entity without an audit log cannot be carried; `plan` and `run` MUST refuse such a mapping.

## 8. Identifiers

### 8.1 Legacy identifier

The `legacyId` of a loaded record is `<source>:<name>:<key>`, where `<name>` is the entry's `alias`, else `from`.

1. Each key value is written as text: a whole number in decimal without leading zeros; a text as it is, not trimmed; a UUID in lower case with hyphens; a decimal without trailing zeros; a date as `yyyy-MM-dd`; a boolean as `true` or `false`; bytes in lower-case hexadecimal. A key column of another type MUST be refused, and a row with an empty key value is rejected.
2. In each value `%` is written `%25`, then `:` is `%3A` and `+` is `%2B`.
3. Several values are joined with `+` in the order of `key`.
4. If the identifier would be longer than 100 characters (UTF-16 code units), `<key>` is replaced by the lower-case hexadecimal SHA-256 of the UTF-8 bytes of the escaped key. The load map keeps the full escaped key.

`<source>:<name>:` MUST NOT be longer than 35 characters; `plan` asks for an `alias` when it is. These values MUST give the results in [`conformance/data/load-vectors.json`](../conformance/data/load-vectors.json).

### 8.2 Derived identifiers

The id of a loaded record is derived, so that the same old record gets the same id in every load with the same key.

- The **load key** is at least 32 random bytes, in base64 in the environment variable `EOLENT_LOAD_KEY`. It is made once for a migration, kept by the owner with their other secrets and never committed, logged or reported.
- `h` = HMAC-SHA-256 of the load key over the UTF-8 bytes of `<tenant id>` LF `<Module.Entity>` LF `<legacyId>`, the tenant id in lower case with hyphens.
- The id is the UUID of the first 16 bytes of `h`, with the version set to 8 and the variant to binary `10` ([RFC 9562](https://www.rfc-editor.org/rfc/rfc9562)).

The load map stores a **fingerprint** of the key: the lower-case hexadecimal HMAC-SHA-256 of the key over `eolent-load-key`. A run with another key into a database that holds loaded records MUST be refused. A person who has lost the key MAY confirm a new one: records in the map keep their ids, and only new records get ids of the new key.

## 9. Repeating a load

### 9.1 The load map

The load keeps a map in the new database: tenant, entity, legacy identifier, new id, a hash of the mapped values, the record's version after the last write of a load, and what happened. It holds every old key of a merged record. It stays after the load is closed. The hash MUST NOT change while the mapped values are the same, also across versions of the load library.

The version in the map includes the writes of the second pass and of the handlers that the load ran.

### 9.2 A second run

| Old record | New record | The run |
|---|---|---|
| unchanged | unchanged | does nothing |
| changed | unchanged since the load | updates it |
| unchanged | changed | keeps the new one and lists it |
| changed | changed | keeps the new one and lists a **conflict** |
| gone | unchanged | keeps it and lists it; `--delete-gone` deletes it |
| gone | changed | keeps it and lists it |
| any | deleted or purged in the application | leaves it so and lists it |
| any | erased | never loads it again and lists it |

- "Changed" for the new record means that its version differs from the version in the map; for a line, which has none, that its fingerprint does (section 5.5).
- "Gone" means that no row that the entry reads and keeps has that key. A rejected row is not gone. It is judged among the map rows of the entry's entity whose legacy identifier begins with the entry's `<source>:<name>:`.
- A record that its module does not allow to change, such as an issued document, is not updated when its old row changed, and is listed as `not-updatable`. That is not a conflict and does not fail a check by itself; a sum it makes different does (section 12.2), and that difference can be accepted.
- `--overwrite <Module.Entity>` updates records that were changed in the application too.
- `--delete-gone` uses the entity's ordinary delete. A record that has none, or that may not be deleted, is kept and listed.
- `--overwrite` and `--delete-gone` MUST ask for a confirmation that names how many records they change. Without a terminal they MUST need a further explicit option, which an agent MUST NOT pass without the person's consent.
- A gone record is one of two cases, and the confirmation of `--delete-gone` and the report MUST count them apart, because a change of `where` is easy to make by mistake: **absent**, where the old row is no longer there, and **left out**, where the old row is still there but the entry does not read or keep it. The confirmation names both numbers for the records it would delete; `deletedLeftOut` is the left-out part of `deleted`, and the rest of `deleted` is absent. The report gives both per entry, as `goneAbsent` and `goneLeftOut`, over every gone record that is in the application when the run finds it, counted before `--delete-gone` removes any, so they include the records the run then deletes. A record deleted earlier is not counted. The listed code is `gone` for both.
- A record that no load made is never changed by a load.

### 9.3 Erasure

When a module erases a loaded record, it MUST, in the same unit of work, record a tombstone ([ADR 0009](../docs/adr/0009-cross-module-references.md) rule 2) for the legacy identifier of **every** map row of that record, the keys of merged records included, and remove those rows. A load MUST check tombstones before it writes a row.

A tombstone keeps the id of the record that the erasure left behind, where there is one. A writer of an **issued document** MAY name reference fields that resolve through a tombstone to that record: the row is then written as such a document exists when its party is erased after it was issued. A reference of any other field to a tombstoned legacy identifier rejects the row, and the row of the erased record itself is never loaded.

### 9.4 Stop and go on

- Rows are written in batches. A batch is one transaction that holds the records and their map rows. The default batch is 500 rows.
- A rejected row MUST be undone alone; the other rows of its batch are kept.
- After a stop or a crash, the same command goes on. A row whose map row has the same hash is not written again.
- A load that was stopped and resumed MUST end with the same records, ids and values as one that was not.

### 9.5 Number series and closing

A loaded record keeps its old number. `series` in the mapping names the entities and fields that share a series and the shape of the number, such as `INV-{yyyy}-{n}`: `{yyyy}` is a year and `{n}` a whole number, zeros in front allowed.

- A `run` MUST raise each series in the same way before it writes the first record, so that nobody types a number that a row still to come holds. An application whose series cannot be raised refuses the run before anything is written.
- `close` MUST raise each series so that its next number is above the highest old number of that shape, per year where the shape has a year. A series is never lowered.
- A number that does not have the shape is listed and does not count.
- `close` MUST be refused unless the last `check` passed and neither a `run` nor an erasure of a loaded record (section 12.2) came after it. It MUST ask for confirmation.
- A `run` on a closed load MUST be refused without `--reopen`.

## 10. Duplicates and merges

`merge` in the mapping names, per entity, the fields by which `duplicates` groups records, each optionally compared in lower case (`lowerCase`) or by letters and digits only (`lettersAndDigits`, which also ignores case). `duplicates` writes `load/merge.csv`, UTF-8 with the header `entity,group,legacyId,survivor,confirmed,name`.

`name` is there for the person who confirms: what they know the row by, such as its name field, or the values that the rule compares when the entry has no such field. `duplicates` writes it, and a value that a spreadsheet would run as a formula is held back as in the users file. When the file is read back the column is ignored, and a file without it is valid. The name MUST NOT be written to the tables of the load, to a log or to the report.

- Only a group whose every row has `confirmed` `yes` is merged. It MUST have exactly one row with `survivor` `yes`.
- The merged record has the values of the survivor. A value that differs in another row of the group is listed.
- Every reference to a row of the group points to the survivor's record.
- A merge of records that an earlier run already loaded as separate records MUST NOT be done; it is listed. Load into an empty database instead.
- `duplicates` MUST NOT change the confirmations that the file already has.
- A row that `duplicates` adds to a group is not confirmed, so the group is not merged until a person confirms it. `plan` and `run` MUST name and count every group that has confirmed and unconfirmed rows.

## 11. Users, passwords and files

### 11.1 Users

- A load MUST NOT read password hashes, create accounts, invite anyone or send anything.
- When the mapping has `users`, the load writes `load/users.csv` with the header `oldId,signInName,email,active,userId`. It fills `userId` for an old user whose e-mail is that of exactly one user of the tenant, compared without case. A person fills the rest, and a later run MUST keep what they wrote.
- A `user` field of an old user without a `userId` is empty, and the old user is listed.

### 11.2 Files

`files` in the mapping names the table, the column with the path, the folder and the loaded record.

- Files MUST be added through the [files contract](files.md), with its rules for names, types, sizes and scanning.
- A path MUST resolve inside the folder. One that does not is refused and listed.
- A missing or refused file is listed and does not stop the run.
- The same path with the same SHA-256 on the same record is not added again, also when a person has removed the file since.
- A changed file is added as a further file.
- A file added by a load has no entry and no event of its own; the load entry of `Files.StoredFile` counts it.

## 12. Values, checks and the report

### 12.1 Values

| Value | Rule |
|---|---|
| Moment without a zone | read in `timeZone`. A time that does not exist is moved forward by the gap, a time that exists twice is the earlier one; both are listed |
| Date | stays a date; no zone is applied |
| Decimal | exact, never floating point. More decimal places than the field has reject the row, unless the rule has `round`, which rounds half away from zero; the difference is reported |
| Money | the currency comes from a column or a fixed value |
| Text | white space at the ends is removed |
| Empty text | becomes no value, unless the rule has `keepEmpty`. Blank and absent are counted apart |

Every change of a value by these rules is counted in the report.

### 12.2 Checks

A check compares the old database with the new one. Its old side MUST be computed by its own query from `table` and `columns`, never from the mapped rows.

| Property of a check | Meaning |
|---|---|
| `id` | unique name |
| `kind` | `count` or `sum` |
| `table`, `columns` | what is read; several columns are added, an empty one as 0 |
| `by` | optional groups: a column, or `month(column)` |
| `only` | optional condition on the old rows |
| `map` | optional translation of old group values to new ones |
| `target` | `entity`, the `field` of a sum and the field that groups the new side (`by`) |
| `expected` | optional total measured earlier; shown, not judged |

The new side is read through the application's model, in the tenant of the run, from the records that the load map holds for the source table `table`. Records that no load made are counted apart.

The load SHOULD offer special checks in code, such as a stored balance against a computed one. Their differences are judged like any other. A special check that says which entities it compares names them as a mapping does (`Module.Entity`); `check` MUST refuse a name that no installed module declares.

There is **no tolerance**. A check **passes** only when each of these is zero or has an equal line in `load/accepted.json`:

- the difference of every group of every check;
- every rejected row;
- every conflict.

`load/accepted.json` is an array ([schema](load-accepted.schema.json)). Each line has a `reason` and says what it accepts, all as text:

| What is accepted | Properties of the line besides `reason` |
|---|---|
| a difference of a check | `check`, `group` (when the check has `by`) and `difference` (the exact decimal, new minus old; compared as a number, so `0.5`, `0.50` and `+.5` are the same) |
| a rejected row | `entity`, `legacyId` and `code`, the code of the rejection as the report gives it |
| a conflict | `entity` and `legacyId`, without `code` |

A line accepts only what it names: a row that is rejected with another code than the line has is not accepted, and a line without `code` accepts no rejected row. A line that matches nothing in the check does not accept anything and is listed in `listed` with the code `unused-acceptance`, every such line of any kind; a line of a check has the check's `id` there as `entity` and its group, or empty text, as `legacyId`.

An erasure (section 9.3) changes what a check sees. The erased record is no longer on the new side, while the old side still counts its old row, so a check of its entity can show a difference, which is accepted like any other. The erasure MUST remove what the load keeps about the record for the report, and MUST take a passed check away, so that `close` needs a new one. A row that never became a record, such as a rejected one, is not reached by an erasure: what the load keeps about it for the report, its legacy identifier included, stays until the next run of the same source, also after `close`, because `check` reads it.

#### Entities that no check names

An entity that the mapping loads and that no check names, and no special check says it compares, such as one of an add-on whose mapping entry was written by hand, MUST NOT pass unnoticed. For each such entity the load compares what it can without a check:

- **rows**: the sum `rows:<Module.Entity>`. Each entry of the entity is read as a `run` reads it, with its `query`, `join` and `where`: these comparisons are not checks of the mapping, so the rule that the old side of a check has a query of its own does not hold for them. The rows counted are those read and kept that the last run did not list as rejected, erased, deleted or left out. **Old** is their number. **New** is the number of them that have a record in the application, counted by old row, so rows merged into one survivor count once each. A difference is a row that has no record and that nothing explains.
- **numbers**: for each field that every entry of the entity fills with a plain `column` (no `map`, `transform`, `default` or `round`) and that the record holds as a decimal or an amount of money, the sum `sum:<Module.Entity>.<field>` of the old column, over the same rows, against the field of their records, each record once. The amounts of merged rows are treated as in a check: they are part of the difference and are shown apart.

They are judged and accepted like the differences of any check. The report lists the entity in `notCompared` with the fields that were summed, and the verdict that a person reads MUST say that the entity's values were not compared by a check, naming it. `passed` then means that what was compared agrees, not that the data of that entity was found equal.

### 12.3 The report

`check` writes one HTML file that prints, and the same content as JSON. The HTML gives the verdict first, then tables in business words, and lines for a name and a date. The JSON has at least:

| Property | Content |
|---|---|
| `reportVersion` | `"1"` |
| `verdict` | `passed` or `failed` |
| `tenantId`, `applicationVersion`, `mappingFingerprint`, `source` | what was loaded: `mappingFingerprint` is the SHA-256 of the mapping file; `source` has the `name` and the time of the snapshot, `readAt` |
| `counts` | per entry: `entity`, `table`, `read`, `created`, `updated`, `unchanged`, `kept`, `merged`, `rejected`, `leftOut`, `deleted`, `erased`, `goneAbsent`, `goneLeftOut` |
| `sums` | `check`, `group`, `source`, `target`, `difference` (decimals as text), `accepted` |
| `notCompared` | `entity`, `summed` (the fields of its `sum:` comparisons): the entities that no check names; empty when there is none |
| `rejected` | `entity`, `legacyId`, `field`, `code` |
| `marked` | `entity`, `legacyId`, `id`, `field`, `code` |
| `merged` | `entity`, `legacyId`, `into` (the survivor's legacy identifier) |
| `conflicts` | `entity`, `legacyId`, `accepted` |
| `listed` | everything else that this contract lists: `entity`, `legacyId`, `code` |
| `changedValues` | `entity`, `field`, `rule`, `count`, and for rounding `difference` |
| `samples` | for 20 records of each entity: `entity`, `legacyId`, `id`, `old`, `new` |

- In `counts`, `read` MUST equal the sum of `created`, `updated`, `unchanged`, `kept`, `merged`, `rejected`, `leftOut`, `deleted` and `erased`. `goneAbsent` and `goneLeftOut` (section 9.2) are not part of that sum: they count records, not rows read.
- A `code` of a rejection or a mark is an item code of the [error format](error-format.md) or a code of the module, or one of `Eolent.Load.ReferenceErased`, `defaulted`, `no-owner` and `unresolved`. A code in `listed` is one of `kept`, `gone`, `deleted`, `erased`, `not-updatable`, `merge-difference`, `merge-refused`, `missing-file`, `refused-file`, `unmatched-user`, `inexact-time`, `outside-series`, `expired-history` and `unused-acceptance`, or a code of a module by which its writer left a row out (section 5.4).
- The samples are the records with the smallest ids, so two checks show the same ones.

## 13. Secrets and personal data

- A log of a load MUST NOT hold a value of a record, a legacy identifier, a connection string or the load key. It MAY hold entity names, new ids, codes and counts. The list that a command such as `plan` shows the person who runs it, and the report, are not logs: they name rows by legacy identifier and MUST NOT be written to a log.
- What a command says when an error stops it MUST NOT hold a value of the old data. It SHOULD name the type and the code of the error and what to do; where in the program it was thrown is shown only when asked for.
- An error message from a database can repeat values, so it MUST NOT be logged or reported as it is.
- The report, `merge.csv` and `users.csv` hold personal data. They are written to files that only the person running the load can read, are not stored by the application, and the application's project MUST keep them out of version control.
- The report MUST say that it holds personal data.

## 14. Conformance

The category "Load" of the [conformance suite](conformance/README.md) runs when the fixtures say `load` in `deployment.capabilities`. A load has no HTTP route, so, as for [mail](mail.md) section 6, a **conformance host** (the sample project of a stack, never published) offers one **test-only operation** outside `/api/`, at the fixtures' `load.path`. It needs a signed-in tenant principal, loads into that principal's tenant with a test load key that the fixtures name, and the host MUST refuse to start with it when its environment is Production.

```json
{ "command": "run", "mapping": {}, "tables": { "old_contracts": [] }, "options": {}, "merge": [], "accepted": [] }
```

| Property | Meaning |
|---|---|
| `command` | `plan`, `run` or `check` |
| `mapping` | a mapping (section 3) |
| `tables` | the old database, as the folder of section 4 would hold it |
| `options` | `overwrite` (entity names), `deleteGone`; they stand for the confirmed command options |
| `merge` | the rows of `merge.csv` as objects |
| `accepted` | the lines of `accepted.json` |

The answer is `200` with the JSON report of section 12.3, for `plan` and `run` too. The load entries of a run have the trace id of its request. A mapping that is refused is `400 Eolent.Validation`, and nothing is written.

## 15. Tests each implementation keeps

The suite cannot see these. Each backend MUST have a test of each, on every database it supports.

| Id | Test |
|---|---|
| LT1 | The values of [`load-vectors.json`](../conformance/data/load-vectors.json) give the legacy identifiers, ids and fingerprint it states |
| LT2 | A run that is killed inside a batch and run again ends with the same rows, ids and load entries' total as one that was not |
| LT3 | A run leaves no outbox message of a module, no job, e-mail or webhook delivery; a handler that keeps data right has run; a `rebuild` step ran |
| LT4 | A rejected row in the middle of a batch leaves no row, side row, used number or event, and the rows around it are kept |
| LT5 | A run with another load key into a loaded database is refused |
| LT6 | The old database user cannot be written with: the load's statements are reads in a read-only transaction, or it refuses the user |
| LT7 | Erasing a merged record leaves a tombstone for each of its keys, and a further run does not load it |
| LT8 | A second run over each row of the table in section 9.2 does what the row says, soft-deleted, purged and erased records included |
| LT9 | Carried history has the old times, no user names, no sensitive values, and a second run adds no entry |
| LT10 | A second run adds no file; a missing file and a path outside the folder are listed |
| LT11 | No HTTP route of the application reaches a load, and no tenant role holds `<Module>.Migration.Resolve` |
| LT12 | No log line of a run holds a value, a legacy identifier, the connection string or the load key |
| LT13 | `close` raises a series above the highest old number and is refused after a failed `check` |
| LT14 | Each rule of section 12.1 changes the value as stated and is counted |
| LT15 | An erasure of a loaded record after a passed `check` makes `close` refused |

Before a release, each backend also measures a run of one million records on one named database and writes the rate and the memory it used in its documentation. It is a measurement, not a test with a limit.
