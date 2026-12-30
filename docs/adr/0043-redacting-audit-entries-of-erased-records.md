# ADR 0043: Removing the personal values of an erased record from the audit log

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

A person or company can be erased ([Parties](../prd/parties.md), D3). Versions before the audit rule of D3 wrote their names, numbers, contacts and addresses into audit entries, and into the audit events that carry them. The [audit log](../../spec/audit.md) is append-only, so an erasure leaves those values. A request under [Article 17 of the GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj) covers them unless an exception of Article 17 (3), such as a legal obligation to keep them, applies; the application cannot know that one does.

## Decision

1. **One narrow exception to append-only:** the values of **sensitive** properties of a record **that its module has erased** can be removed from that record's entries, as section 7.1 of the contract says. The marker is the `redacted` flag the format already has.
2. **The entry stays.** Who did what, when, to which record and to which properties is kept.
3. **The redaction is recorded** as an entry of its own, which holds no values.
4. **No general editor.** There is no HTTP operation, no choice of entries or properties by a person, and no redaction of a record that is not erased. Code asks by resource; the manifest says which properties.

## Alternatives

- **Leave the old entries** until retention removes them. Retention is per deployment and may be for ever.
- **Delete the entries.** It hides that a change was made and by whom.
- **Encrypt personal values per record and destroy the key.** Stronger for new data, but new entries hold no such values, and old ones would have to be rewritten anyway.

## Consequences

- The log is no longer strictly immutable. A deployment that needs a tamper-evident log has to chain or export entries knowing that this exception exists.
- Copies outside the application (receivers, forwarded logs, backups) are not reached.

**For a lawyer to confirm:** whether a legal obligation requires any of these values to be kept in the log for a time (Article 17 (3) (b)), and what has to be done about backups and copies already sent.
