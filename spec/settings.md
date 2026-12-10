# Settings contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how settings are declared and resolved, and the rules for secret settings. It builds on the [tenancy contract](tenancy.md) and the [audit log contract](audit.md). The decision behind secret settings is [ADR 0020](../docs/adr/0020-secret-settings.md); secrets that belong to a record are in section 2a. Section 3 gives the operations of the settings module for tenant and deployment values; values per user are specified later.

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

## 2a. Secrets that belong to a record

A module whose data holds a secret per row (a password per source system, a token per environment) does not use a secret setting, which is one value per declared name. The decision is [ADR 0026](../docs/adr/0026-secrets-that-belong-to-a-record.md).

- **Written, never read.** The value is accepted on a write and never returned by a read, a list, a search or an export. A read shows `isSet` or the time it was set.
- **Never recorded.** It MUST NOT appear in an audit entry (the property is recorded with `redacted` `true`: it is listed in the entity's `sensitiveProperties` and named by the rule in the [audit log contract](audit.md), section 5), in an event's `data`, a log, a trace or an exception message.
- **Stored protected.** With the secret protector of section 2, under a purpose that names the module, the entity, the property and the record's id, so a value written under the record purpose and copied to another row cannot be read there. Rows still written under a legacy purpose (a module that moves to the record purpose) are read under it until the module's re-encryption has rewritten them and the fallback is removed ([ADR 0026](../docs/adr/0026-secrets-that-belong-to-a-record.md) Consequences); the guarantee holds for a row only after that. The module registers its secret storage and each such column for re-encryption, so that an old key of the key ring can be removed.
- **Like a secret setting.** The value is a runtime value, never a manifest value, has no default, and an empty string is `400 Eolent.Validation` (section 2).
- **Lives with the row.** Deleting the row deletes the secret (a soft-deleted row keeps it until it is purged, and a restore needs no new one; an entity that never restores clears it on soft delete); copying or cloning a row leaves the secret unset.

## 3. Operations

The platform module `settings` ([example manifest](examples/settings.module.json)) reads and changes the values of declared settings at the tenant level and at the deployment (global) level.

| Operation | Method and path | Tenancy | Permission |
|---|---|---|---|
| List the settings that can be set per tenant (`scope` `tenant` or `user`), with the values of the current tenant | `GET /api/v1/settings` | `tenantScoped` | `Settings.Settings.Read` |
| Get one | `GET /api/v1/settings/{settingName}` | `tenantScoped` | `Settings.Settings.Read` |
| Set the tenant's value | `PUT /api/v1/settings/{settingName}` | `tenantScoped` | `Settings.Settings.Manage` |
| Clear the tenant's value | `DELETE /api/v1/settings/{settingName}` | `tenantScoped` | `Settings.Settings.Manage` |
| The same for global values, for every declared setting | `GET /api/v1/host-settings`, `GET`, `PUT`, `DELETE /api/v1/host-settings/{settingName}` | `none` | `Settings.HostSettings.Read`, `Settings.HostSettings.Manage` |

- **User-scoped settings on the tenant operations.** A setting with `scope` `user` is listed and changed there at the tenant level: its value is the tenant's, which applies to every user of the tenant who has no value of their own. A user's own value is not shown or changed by these operations.
- **Representation.** `name`, `valueType`, `scope`, and:
  - for a setting that is not secret, `value`: the value that applies at the operation's level (section 1), and `isSet`: whether a value is set at exactly that level;
  - for a secret setting, `isSet` and, when it is set, `updatedAt`, and never `value` (section 2).
- **Set.** The body is `{ "value": ... }` of the setting's `valueType`; a value of another type is `400 Eolent.Validation`. The answer is `200` with the representation.
- **Clear.** Removes the value at that level, so the next level applies; `204`. Clearing a value that is not set is not an error.
- A setting name that no installed module declares, or a setting with `scope` `global` on the tenant operations, is `404 Eolent.NotFound`.
- **Audit.** Setting and clearing are audited as an `update` of the resource type `Settings.SettingValue` (tenant values) or `Settings.HostSettingValue` (global values), the module's entities in its manifest, whose `id` is the setting's name, with one change item at `/value` (section 2 for secret settings).
- In a `single` deployment ([tenancy contract](tenancy.md), section 2a) the host operations are not offered; global values are set in the deployment's configuration.

## 4. Conformance

The conformance suite checks that:

- a read of a secret setting returns `isSet` and `updatedAt` and never the value, in the item and in the list, for a tenant principal and, on the host operations, for a host principal;
- clearing a secret setting makes `isSet` `false`, and an empty string is refused with `400`;
- after a write, the audit entry of the change has `redacted` `true` and no value;
- a secret setting of tenant A is not set for tenant B.

That the value is encrypted at rest and absent from logs is tested in each implementation's own tests.
