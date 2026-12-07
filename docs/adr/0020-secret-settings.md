---
id: ADR-0020
rules:
  - id: ADR-0020-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A secret setting's value must never be returned by an API operation, written to a log, a trace or an audit entry, or included in an exception message.
  - id: ADR-0020-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A secret setting's value must be stored encrypted by the application, not as plain text that relies only on the database's encryption at rest.
  - id: ADR-0020-R3
    severity: warning
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'src/**/*.json', 'src/**/*.yml', 'src/**/*.yaml', 'src/**/*.properties']
    text: An API key, password or client secret for an outside service belongs in a secret setting, not in code or in a configuration file of the repository.
---

# ADR 0020: Secret settings

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Integrations with outside services need credentials that an operator sets while the application runs: an API key for a business register, a client secret for a bank, a shared secret that verifies a partner's callbacks. Often each tenant has its own. Settings already exist: a module declares them in the manifest with a `valueType` of `boolean`, `integer`, `number` or `string` and a `scope` of `global`, `tenant` or `user`, and the most specific value applies. They are stored as plain values and nothing stops a settings screen or an API from showing them, an audit entry from recording them or a log line from printing them.

The deployment's own secrets (the database password, the signing keys of the identity provider) are a different case: they are set when the application is deployed, in environment variables or the platform's secret store, and do not change at run time.

## Decision

1. **A setting type `secret`.** A manifest setting may have `valueType` `secret`, whose content is a string. Its `scope` is `global` or `tenant`, never `user`, and it has no `default` in the manifest ([spec/settings.md](../../spec/settings.md), section 2).

2. **Encrypted by the application.** A secret value is encrypted before it is stored, so a database dump, a backup or a read-only reporting role does not reveal it. .NET uses ASP.NET Core Data Protection with a purpose per setting name. Kotlin uses AES-256-GCM with keys from the deployment's configuration and the key id stored with each value. Both keep a **key ring**: new values are written with the current key, older keys stay readable until no value uses them, and a `host` job ([ADR 0019](0019-background-jobs-and-the-scheduler.md)) re-encrypts old values with the current key; only then may an old key be removed. The key ring is kept apart from the encrypted values, or protected by a key that is (for example in a platform key store), so a database dump alone reveals nothing; the deployment backs it up whenever it backs up the database, because a value whose key is lost cannot be read.

3. **Write-only through the API.** No operation returns a secret value, to any principal, host principals included. Reading a secret setting returns whether it is set and when it was last changed. Writing sends a new value; clearing removes it. The module's own code reads the value through the implementation's settings interface, in the tenant context of the call.

4. **Never recorded.** A change of a secret setting is audited with `redacted` `true` and no values, whatever the setting's name; the secret-name rule of the [audit log contract](../../spec/audit.md), section 5, is extended to every setting of `valueType` `secret`. A value never appears in logs, traces, events, error responses or exception messages.

5. **Outside secret stores later.** A later version MAY let a secret setting hold a reference to a value in an outside secret store (a vault or a cloud key service) instead of the encrypted value, for deployments that have one. The API and audit rules stay the same.

## Consequences

- The manifest schema accepts `valueType` `secret`, and refuses a secret setting with `scope` `user` or with a `default`. The draft manifest stays at `0.2`; the change is additive.
- Both implementations add the encryption, the key ring, the re-encryption job and a test that fails when a secret value appears in the captured logs. The deployment kit of each stack persists and backs up the key ring before secret settings are released.
- The settings screen of the frontend kit shows a secret as set or not set, with the date and an action to replace or clear it.
- A secret can be replaced but not read back, so an operator who loses it gets a new one from the outside service.

## Alternatives considered

- **Rely on the database's encryption at rest.** Rejected: it protects a stolen disk, not a dump, a backup restored elsewhere or a reporting role that can read the table.
- **Only references to an outside secret store.** Rejected for now: most deployments of a small application have no such store; kept as a later option (decision 5).
- **A secret as a `string` setting named with a secret-like suffix.** Rejected: the audit rule would catch the name, but nothing would encrypt the value or stop an API from returning it.
- **Allow `user` scope.** Rejected: per-user credentials for outside services are a different feature (a user connects an account, usually through OAuth), not an operator setting.
