---
id: ADR-0026
rules:
  - id: ADR-0026-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A secret that belongs to a record must be stored protected with the secret protector under a purpose that names the module, the entity, the property and the record's id, and the module must register its secret storage and its column for re-encryption.
  - id: ADR-0026-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A secret that belongs to a record must never be returned by a read, a list or an export, and must not appear in an audit entry, an event, a log line or an exception message.
---

# ADR 0026: Secrets that belong to a record

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

A secret setting ([ADR 0020](0020-secret-settings.md)) is one value per declared name, set for the deployment or a tenant. A module whose data holds a secret per row (a password for each source system, a token for each environment) cannot use it. The webhooks module already stores a secret per subscription with the secret protector, but nothing documents that path, the key-ring re-encryption job reaches only the settings tables (so an old key can never be retired in a deployment that has such columns), and every row uses the same purpose, so a ciphertext copied to another row decrypts there. The plan is [RECORD-SECRETS-PLAN.md](https://github.com/eolent/strategy/blob/main/RECORD-SECRETS-PLAN.md) in the strategy repository.

## Decision

1. **The existing protector is the way.** A secret of a record is stored protected by the secret protector of ADR 0020, with a **purpose that names the record**: module, entity, property and the record's id. A value written for one row does not decrypt for another.
2. **Key rotation covers module columns.** A module registers each such column, with the legacy purposes it was written under, in a registry that the re-encryption jobs read after the settings tables. A row read under a legacy purpose is rewritten under the record purpose; a row no purpose can read is left, counted and logged without its text. A legacy purpose is dropped only when the count shows no row uses it.
3. **The rules of section 2a of the [settings contract](../../spec/settings.md) apply:** written and never read, `isSet` or a set time on reads, absent from lists, exports, audit entries, events, logs and exception messages, deleted with the row, never copied by a clone.
4. **Declared as sensitive.** The entity lists the property in `sensitiveProperties` and names it so that the audit rule of the audit contract redacts it. The manifest schema has no per-property type, so no `format: secret` is added; the list is the declaration.
5. **The module registers its secret storage**, so a Production host without a kept key ring does not start.

## Consequences

- The settings contract gains section 2a, and the implementations gain a record purpose, a helper and the registry. The webhooks module is the first user and moves to the record purpose with a one-time migration by the job.
- Copy protection of rows is complete only after the legacy fallback is removed.
- The templates and the plugin gain a recipe for an entity with a secret property.

## Alternatives considered

- **Dynamic setting names per row.** Rejected: settings are declared in the manifest, and a name per row breaks the declaration and the list operations.
- **A kernel secret store referenced by id.** Deferred: a larger change (orphan cleanup, cross-module reads) for a need the helper and the registry meet; the record purpose and the storage format stay compatible with it.
- **Leave each module to its own encryption.** Rejected: nothing would rotate the keys.
