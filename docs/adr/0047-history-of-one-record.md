# ADR 0047: History of one record, without access to the audit log

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

A person who works with a record asks who changed it and when. The audit log knows, but its permission opens the log of the whole tenant, which most people must not have. The entries of an owned record are moreover shown only to a reader of all the records, so not even the owner sees them.

## Decision

The contract is [spec/history.md](../../spec/history.md).

1. **History is an operation of the record**: `GET /api/v1/<plural>/{id}/history`. The audit log and its permission stay as they are.
2. **A permission per kind of record**, `Module.Plural.ReadHistory`, together with the permission to read the record. The record is found by the rules of its read, so the owner of an own record sees its history.
3. **A soft-deleted record** answers `404`, as its read does. A person who may restore it reads the history after restoring it.
4. **The manifest says `history: true`.**
5. **The log stays the only source.** What it redacted stays redacted, and what is sensitive today is not shown.
6. **Names are looked up when read** and only for a caller who may see them. The log gets no names.
7. **The entries of lines are part of the history of their record**, through `parent` ([ADR 0046](0046-lines-of-a-record.md)).
8. **It is free.** It is a foundation of the kernel and is not on the [list of planned commercial add-ons](../free-and-commercial.md#planned-commercial-add-ons).

## Consequences

- A deployment without the audit module has no history.
- The audit module offers a reading by record through the kernel, and each backend needs an index of the log on resource type and id, and one on the parent.
- History goes back only as far as the log is kept.
- Granting `ReadHistory` shows old values of a record to a person who sees only the current ones today.

## Alternatives considered

- **A narrower permission of the audit log, filtered by resource.** Rejected: the log would have to know the rules of every record.
- **A history table in each module.** Rejected: a second copy of the log, which redaction and retention would have to find.
- **Names written into the entries.** Rejected: the log cannot be erased.
- **The history of a deleted record for a person who may restore it.** Rejected: the history would follow other rules than the read of the record.
