# Settings contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how settings are declared and resolved, and the rules for secret settings. It builds on the [tenancy contract](tenancy.md) and the [audit log contract](audit.md). The decision behind secret settings is [ADR 0020](../docs/adr/0020-secret-settings.md). The operations of the settings module that list and change settings are specified when that module is; the rules here bind them.

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Declared settings

A module declares its settings in the manifest's `settings` array ([module.schema.json](module.schema.json), `$defs/setting`): a `name` with the module prefix ([ADR 0004](../docs/adr/0004-naming-and-versioning-conventions.md)), a `valueType`, an optional `default` and a `scope`, the most specific level at which a value may be set: `global` (the deployment), `tenant` or `user`.

A setting is read for a context: the deployment, a tenant, or a user in a tenant. The value is the most specific one that is set, in the order user, tenant, global, then the manifest's `default`. A level more specific than the setting's `scope` is never used.

## 2. Secret settings

A setting with `valueType` `secret` holds a credential that an operator sets at run time, for example an outside service's API key.

- **Declaration.** The value is a string. `scope` MUST be `global` or `tenant`. There is no `default`. The manifest schema enforces both.
- **Storage.** The value MUST be encrypted by the application before it is stored, so that a database dump or backup alone does not reveal it. Keys are kept as a key ring: new values use the current key, older keys stay readable until no value uses them, and old values are re-encrypted with the current key before an old key is removed. The key ring MUST be stored apart from the encrypted values, or protected by a key that is stored apart from them (for example in a platform key store), and the deployment MUST back it up whenever it backs up the database, so that no value is left unreadable after a restore.
- **API.** No operation returns the value, to any principal. A read returns `isSet` (boolean) and `updatedAt` (the time of the last change, absent when never set). A write sets a new value; a clear removes the value at that level, so the next level applies. A write of an empty string is `400 Eolent.Validation`.
- **Code.** The module's code reads the value through the implementation's settings interface, in the tenant context of the call, as for any other setting.
- **Never recorded.** The value MUST NOT appear in audit entries, events, logs, traces, error responses or exception messages. A change of a secret setting is audited like a change of any setting, with the setting's change recorded with `redacted` `true` and no `old` or `new`, whatever its name ([audit log contract](audit.md), section 5).
- **Not for the deployment's own secrets.** Values that the deployment needs to start (database credentials, the identity provider's keys) stay in environment variables or the platform's secret store.

## 3. Conformance

These checks are not binding yet: they need the operations of the settings module, which are not specified. They are added to the conformance suite together with those operations, and then check that:

- a read of a secret setting returns `isSet` and `updatedAt` and never the value, for a tenant principal and for a host principal;
- after a write, the audit entry of the change has `redacted` `true` and no value;
- a secret setting of tenant A is not set for tenant B.

That the value is encrypted at rest and absent from logs is tested in each implementation's own tests.
