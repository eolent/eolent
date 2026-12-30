# ADR 0046: Lines of a record: saved together with it, totals computed by the server

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

An order, an invoice or a recipe is one record with lines. So far a line could only be an ordinary entity with a reference: each line saved by its own request, the record's `version` not moving when a line changed, totals known only after a save, and no rule for who owns or may see a line. A person who types thirty lines needs one screen, one save and totals that move while they type.

## Decision

The contract is [spec/lines.md](../../spec/lines.md).

1. **A lines entity is part of its parent.** The manifest says `linesOf` on the child. Its records are written only through the parent's create and update. It has a list, and no create, update, delete or permissions of its own.
2. **The array is the whole set.** A `PATCH` that carries `lines` replaces them, as JSON Merge Patch replaces an array. A line with `id` changes that line, one without is new, one left out is deleted. The order of the array is the order of the lines.
3. **One `version`, one unit of work.** The parent's `version` covers the lines. Either all is saved or nothing, and all errors are reported at once, by the line's place in the request.
4. **Totals are computed by the server only.** A preview takes what is on the screen and returns the computed values, from the same function that a save uses. It writes nothing.
5. **500 lines** a record by default, set by the operator up to 2,000.
6. **The audit log has one entry per changed record**, and an entry of a line names its record in the new property `parent`. Events are the parent's only.
7. **Lines follow their record** for visibility, tenancy and deletion. They are not soft-deleted themselves, and a line removed in a save is deleted for good.
8. **It is free.** It is a foundation of the kernel and is not on the [list of planned commercial add-ons](../free-and-commercial.md#planned-commercial-add-ons).

## Consequences

- Code cannot give lines a second way in. A lines entity that later needs operations of its own becomes an ordinary entity again, by hand.
- The server answers a short request after each pause in typing.
- Saving 500 lines can write 500 audit entries, as an import does.
- A save replaces all lines, so a line added by another person would be lost. The parent's `version` refuses the stale save.
- A module that has released operations for single lines cannot declare `linesOf` for that entity while it keeps them, because a lines entity has its list as its only operation. It either keeps them and declares nothing, and may still accept the lines in a save of the whole record as an addition of its own that runs the same use case, or it withdraws them by the rules for a breaking change and then declares `linesOf`.
- The audit entry has a new optional property, `parent`.
- A backend that does not support lines refuses a manifest that declares them.

## Alternatives considered

- **Operations for lines beside the save of the whole record.** Rejected: every rule twice, and a second way can change a line without moving the parent's version.
- **Operations per line in the update** (add, change, remove). Rejected: a second patch language, where a list that is replaced says the same.
- **Totals computed in the browser too.** Rejected: instant, but two calculations round differently sooner or later.
- **Lines that are only JSON inside the record.** Rejected: reports, references and the audit log need them as records.
- **Soft delete of each removed line.** Rejected: a restore of the record would have to know which lines were gone before.
