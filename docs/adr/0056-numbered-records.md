# ADR 0056: Records numbered from a series

- **Status:** Proposed
- **Date:** 2026-12-30

## Context

Orders, requests and tickets of an application are known to people by a number. The kernels already have gap-free series per tenant, which the invoicing module uses, but a scaffolded entity cannot ask for one: a team writes the series, the column, the unique rule and the tests by hand. A rebuild of an application met this for each of its documents.

## Decision

A generator MAY give a new entity a number from a series.

1. **The number is a text property of the entity**, set by the module when the record is created. No request holds it, and it never changes.
2. **The series is per tenant and per entity, and gap-free for creates:** a create that fails takes no number. A number that was given is never given again, so deleting a record leaves a hole, which is meant.
3. **The number names the record** wherever a name is shown: the first column of the list, the title of the record and the pickers of references. The list is searched by it.
4. **The format is code of the module.** The generated default is the counter with zeros in front to six digits. A prefix or a year is the owner's edit, made before the first record.
5. **It is unique per tenant** in the database.

### What this does not change

No contract of the hub changes: the property is a read-only property of the API, the manifest needs nothing new, and a screen definition says `readOnly`, which it can already say. The generator option is in the command line only. Adding it to `add_entity` of the [tools contract](../../spec/tooling/tools.v1.json) is a later change, if agents need it there.

## Consequences

- The generator gives such a record no way to be written by a load (ADR 0045): the series would number it anew, and a load keeps old numbers. An application that loads old records adds a path of its own that writes each old number and then raises the series past the highest one, so no number is given twice. Until it is raised, a series starts at 1, so the load and the raising are done before the application takes new records.
- A series is a point of serialisation of its creates, which suits documents and does not suit a high-volume log.
