# API conventions (OpenAPI profile)

> **Status:** draft `0.1`, part of the [Eolent specification](README.md). Everything here can change until the first release.

This profile defines how an Eolent backend describes and shapes its HTTP API. An implementation exposes an OpenAPI 3.1 description of its API, and the description follows these conventions. The frontend kit and API client generators rely on them, so that one generated client works against any conforming backend.

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119). Error responses are defined by the [error format profile](error-format.md) and tenancy by the [tenancy contract](tenancy.md) and permissions and features by the [permission contract](permissions.md); this document only states how they appear in the API description.

## 1. Description and versioning

- The API description MUST be OpenAPI 3.1 and MUST be served as JSON at `/openapi/v1.json`, where `v1` is the API major version.
- The API major version MUST appear in the path: `/api/v1/...`. A breaking change to an operation requires a new major version. Adding optional request fields, response fields, operations or enum values is not breaking, so clients MUST ignore unknown response fields and MUST tolerate unknown values of a response enum, for example by displaying them as raw strings. Removing or renaming an enum value is breaking.
- Each module's operations are tagged with the module's manifest `name`.

## 2. Naming

| Thing | Convention | Example |
|---|---|---|
| Path segments | plural nouns, lowercase, hyphen-separated; a run of capitals in a name is one word, and a capital that starts a lower-case word begins the next (`VATRate` is `vat-rates`, its id `vatRateId`) | `/api/v1/users`, `/api/v1/audit-logs` |
| Path parameters | `camelCase` | `/api/v1/users/{userId}` |
| JSON properties and query parameters | `camelCase` | `createdAt`, `includeTotal` |
| Enum values | `camelCase` strings | `"pendingApproval"` |
| `operationId` | `camelCase`: module, resource, action | `identityUsersList`, `identityUsersCreate` |
| Schema names | `PascalCase` | `User`, `UserCreateRequest` |

`operationId` values MUST be unique across the whole description, which is why they start with the module name. Generated clients use them as function names.

An operation path (method and path) MUST also be unique across all modules of a host, so a module that offers a lookup or other helper under a name that another module uses for its own resource takes a different path (the identity module's names-only lookup is `/api/v1/user-lookup`); a module's own resources keep their name.

The module part of an `operationId` is the manifest module name in `camelCase`: dots and hyphens are removed and the following letter is capitalised, and the first letter is lowercase (`identity` stays `identity`, `user-admin` becomes `userAdmin`, `billing.invoices` becomes `billingInvoices`). The resource and action parts are `PascalCase`, so the result is `<module><Resource><Action>`. Tags use the module name exactly as in the manifest. The conversion is not injective (for example `user-admin` and `user.admin` both give `userAdmin`), so two modules whose names convert to the same prefix MUST NOT be installed in the same application, and the uniqueness check in section 9 detects a collision.

## 2a. Uniqueness across modules and reserved names

Everything below is global to a host, because the modules of a host share one API. The registry check (`scripts/registry/check.mjs` in the hub, run on the kernel's and every add-on's pull requests; [docs/api-paths.md](../docs/api-paths.md) is the generated list of all operations) fails on:

- the same method and path in two modules, after path parameters are normalised (`/people/{personId}` and `/people/{id}` are one route);
- a static segment that shadows a parameter of another module (`/users/lookup` next to `/users/{userId}`);
- the same `operationId`, permission name, published event name or error code in two modules;
- an operation that one implementation of a module declares and another does not;
- a path under a reserved name that the module does not own.

**Reserved names.** The kernel reserves the first path segment, after `/api/v1/`, of each of its own resources and helper endpoints. A module other than the owner MUST NOT declare a path under one, with the exceptions listed after the table (paths that shipped before the rule). The table is a copy of [`modules/reserved-names.json`](../modules/reserved-names.json), which is the source of truth; the registry check fails when the two differ.

<!-- reserved-names:start -->
| Name | Owner |
|---|---|
| `audit-logs` | audit |
| `departments` | identity |
| `files` | files |
| `group-mapping` | identity |
| `holidays` | jobs |
| `host` | identity |
| `host-job-runs` | jobs |
| `host-jobs` | jobs |
| `host-settings` | settings |
| `host-webhook-deliveries` | webhooks |
| `host-webhook-subscriptions` | webhooks |
| `job-runs` | jobs |
| `jobs` | jobs |
| `localization` | localization |
| `me` | identity |
| `permissions` | identity |
| `public-images` | files |
| `roles` | identity |
| `settings` | settings |
| `tenants` | tenants |
| `user-lookup` | identity |
| `users` | identity |
| `webhook-deliveries` | webhooks |
| `webhook-subscriptions` | webhooks |
<!-- reserved-names:end -->

Existing exceptions, where a module declares a path under a name another module owns:

<!-- existing-names:start -->
| Module | Name |
|---|---|
| `identity` | `tenants` |
<!-- existing-names:end -->

A new module takes its own resource names, which are not on the list; a name the kernel adds later is added to the list in the same change, and the check then reports any module that already uses it.

## 3. Standard operations

For a resource `users` in module `identity`:

| Operation | Method and path | Success | Notes |
|---|---|---|---|
| List | `GET /api/v1/users` | `200` | Paginated, see section 5 |
| Get | `GET /api/v1/users/{userId}` | `200` | |
| Create | `POST /api/v1/users` | `201` | Returns the created resource and a `Location` header |
| Update | `PATCH /api/v1/users/{userId}` | `200` | JSON Merge Patch ([RFC 7396](https://www.rfc-editor.org/rfc/rfc7396)) |
| Replace | `PUT /api/v1/users/{userId}` | `200` | Optional |
| Delete | `DELETE /api/v1/users/{userId}` | `204` | For entities with `softDelete: true`, the resource is soft-deleted and hidden from all other operations; the [soft delete contract](soft-delete.md) defines restore, the list of deleted records and purge. Otherwise it is removed |
| Custom action | `POST /api/v1/users/{userId}/actions/deactivate` (one literal path per action) | `200` or `202` | Each action is its own path with its own `operationId`, `x-eolent-permission` and responses. Action names are lowercase, hyphen-separated verbs. Use `202` when the work continues asynchronously |
| Custom action on a collection | `POST /api/v1/products/actions/sync` (one literal path per action) | `200` or `202` | The same rules as a custom action on a row: its own `operationId` (`<module><Resource><Verb>`), `x-eolent-permission` and responses. It answers a record that the action declares, never the list. The path cannot clash with a row's (`/<plural>/{id}` has two segments after the version, a collection action three, a row action four); the literal segment `actions` is reserved, so no id and no nested resource is called `actions` (a collection action `/roles/actions/permissions` and a child collection `/roles/{roleId}/permissions` never meet: `actions` is never a `roleId`, and a literal segment wins over the `{id}` template). The tools write `200`; a `202` is written by hand. It belongs to a top-level entity: a child's collection (`/<parent>/{parentId}/<children>`) has none. One verb is a row action or a collection action of an entity, never both |

Nested resources are used only when the child cannot exist without its parent: `/api/v1/roles/{roleId}/permissions`.

**Several records** are deleted, changed or restored by collection actions of their own, with the versions in the body and not in `If-Match` ([many rows contract](many-rows.md)).

**The history** of one record, `GET /api/v1/<plural>/{id}/history`, is not a nested resource and not a list operation of section 5: it takes `limit` and `cursor` only ([history contract](history.md)).

**Lines** of a record are not a nested resource. A record with lines carries them in its own representation, its create and update save them, and it has the collection action `preview` for computed values ([lines contract](lines.md)).

The one singleton resource is `me`, the current caller, with sub-resources such as `/api/v1/me/access`. Its `operationId` follows the same rule, for example `identityMeAccessGet`.

## 4. Representations

- Request and response bodies are `application/json`, except `PATCH` request bodies, which are JSON Merge Patch documents sent as `application/merge-patch+json`, and the operation that adds a file to a record, whose request body is `multipart/form-data` ([files contract](files.md), section 2). The response body of a file's download is the content of the file (section 3 of that contract). Errors use `application/problem+json`.
- Resource identifiers are UUIDs, serialised as lowercase hyphenated strings, with `format: uuid` in the description.
- Timestamps are [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339) strings in UTC, with `format: date-time`. Dates without a time use `format: date`.
- In responses, an optional value that is absent is omitted or `null`, and clients MUST treat both the same. In `PATCH` request bodies the difference is meaningful, as defined by JSON Merge Patch: an absent property is left unchanged and an explicit `null` clears the value. A [JSON field](#json-fields) is not merged: its new value replaces the old. In `POST` and `PUT` request bodies, an omitted optional property and `null` are treated the same.
- A property is in `required` of a response schema in the OpenAPI description only when the server always writes its key. A property that is absent when it has no value (the contract of its module says so) is not `required`; its type MAY include `null`, because a server may write `null` instead of leaving the key out, and clients treat both the same. A property of secret data that must never be shown, such as the `value` of a secret setting, is not written at all, not even as `null`. The conformance category *described responses* checks the answers of named reads against the description.
- Every persisted resource includes `id`, `createdAt` and `updatedAt`, except that a resource of an imported entity, mapped onto a table of an existing database ([ADR 0018](../docs/adr/0018-imported-entities.md)), MAY omit `createdAt` and `updatedAt` when no column of the table is mapped to them (the table has none, or the user did not confirm one); its OpenAPI description then does not declare them, and clients MUST NOT assume those two properties on such a resource. Resources that support optimistic concurrency also include a `version` string, which is their concurrency token, see section 7.
- **Imported entities** ([ADR 0018](../docs/adr/0018-imported-entities.md)). One resource may be kept in several tables of the other application; it is still one resource with one `id` and one `version`, which changes when any of its rows changes. A read-only imported entity, the state of every imported entity until writing is switched on for it, has no create, update or delete operation: those methods are not declared and answer `405 Eolent.MethodNotAllowed`. A property that holds the other application's codes is a string of names with fixed values in request bodies; each of those names is one PascalCase word (`Active`, `SaoPaulo`), as every value of a field of an application is, and a generator refuses any other name before it writes a file; in responses it is a string without `enum`, because the database may hold a code that has no name, which is then shown as stored. Where the owner of the database says that people use a whole-number key, the resource has it as a read-only property beside `id`, which no request declares (ADR 0018, decision 21). A save that the existing database refuses by a rule of its own is `409 Eolent.RefusedByDatabase` ([error format](error-format.md) section 4b).
- **The number of a 64-bit key is a string.** A client that reads a JSON number as a floating point number, as a browser does, loses digits beyond 9007199254740991. So where the read-only number of an imported entity (ADR 0018, decision 21) comes from a key of 64 bits, every answer, event and audit entry that holds it holds a string of its decimal digits, described as `{ "type": "string", "pattern": "^(0|-?[1-9][0-9]*)$" }`, without leading zeros and with a sign only when negative. The server compares and orders it as a number: `sort` is numeric and `filter[<property>]` takes the digits in that same form, and refuses `007` or `-0` like any other value that is not a number. The number of a key of 32 bits or less is a JSON integer. The type follows the column, not the values it holds, so it does not change as the numbers grow. This rule is about that property only: another 64-bit property stays a JSON number.

### Long text

A **long-text** property is a string property that its module declares as long text: a value that is read as a whole, such as notes or a description of any length. The tools' field type `text` declares one. It has a largest length, which the API enforces (`400 Eolent.Validation` with an `Eolent.Validation.TooLong` item at its pointer), so a list of many records must not carry it:

- A list operation MUST leave a long-text property out of its items, also when the value is short or absent, and the item schema of the list in the description MUST NOT have the property. This holds for every list of the resource: its collection, the list of its deleted records ([soft delete](soft-delete.md)) and a nested list.
- The items of the list of a resource with long text are therefore of a type of their own, not the schema of the read: what is generated from such a definition, the backend's code and a client's types alike, has one type for the item of a list and one for the record, and MUST NOT use one for the other.
- An implementation MUST NOT answer a shortened value anywhere. A value that is cut and then written back destroys the rest.
- The read of one record returns the whole value, and so do the answers of create, of change and of an action that answers the record. Their schemas have the property.
- A long-text property is not in `x-eolent-sortable` or `x-eolent-filterable`, and a search need not look into it.
- A client MUST NOT take an item of a list for the whole record: to show or to edit a long-text property it reads the record. A merge patch that does not name the property leaves it; a client that replaces a record with `PUT` reads it first.
- The export of a list to a file runs the list's own operation, so the file does not have the property. A client that offers the export of such a list MUST say so where it offers it. An [import](import.md) accepts the property, as a create does.

### JSON fields

A **JSON field** is a property whose value is a JSON object with a shape that the contract does not fix: attributes that differ from record to record, or what another system sent along. The tools' field type `json` declares one. The decision behind it is [ADR 0050](../docs/adr/0050-json-field.md).

- **Value.** A JSON object, or `null` for an optional field with no value. An array, a string, a number or a boolean is `400 Eolent.Validation` with an `Eolent.Validation.Invalid` item at the property's pointer. A required field takes `{}`.
- **Size.** It has a largest length: the number of characters of the value written without insignificant white space (default 20,000, at most 40,000). A longer value is `Eolent.Validation.TooLong` at the property. A value nested more than 32 deep, or with the character U+0000 in a name or a string, is `Eolent.Validation.Invalid`.
- **What is kept.** A read returns a value equal as JSON to what was written. The order of members and white space are not kept. Of two members of one object with the same name, the last one is kept. Numbers are kept to the precision of an IEEE 754 double and whole numbers within 2⁵³; a value that needs more, such as money with many digits, belongs in a string or in a field of its own.
- **Change.** In a `PATCH`, the value of a JSON field **replaces** the whole stored value: the merge of RFC 7396 does not go into it. `null` clears it, and a patch that does not name it leaves it. A `null` inside the value is kept.
- **Checking the content.** A module MAY check what is inside, in code, and answers an item whose pointer goes into the value, such as `/attributes/colour`. It MAY bind the value to a type of its own; the description then shows that type. Otherwise the OpenAPI description declares an object with any properties.
- **Lists.** As for long text above: no list returns it, and the item schema of a list does not have it. It is never in `x-eolent-sortable` or `x-eolent-filterable`, and a search does not look into it. A value that has to be found, sorted or referred to is a field of its own.
- **Not for secrets.** A JSON field MUST NOT be used to hold a secret. Where the audit log or an event carries the value, members whose names would make a property secret ([audit log contract](audit.md), section 5) are left out, at any depth.
- **Personal data.** An entity that keeps personal data in a JSON field lists the property in `sensitiveProperties`, which keeps the whole value out of the audit log and events, and its erasure clears or replaces the whole value.
- **Screens.** The form edits it as text and refuses what is not a JSON object before it is sent; the record page shows it formatted; no list has a column for it.

## 5. Pagination, sorting and filtering

List operations MUST support `limit`, `cursor`, `sort` and `includeTotal`. They support `filter[<property>]` and `q` where the operation declares them with the extensions described below. The parameters are:

| Parameter | Meaning | Default |
|---|---|---|
| `limit` | Maximum items to return, `1` to `200` | `50` |
| `cursor` | Opaque token from a previous response's `nextCursor` | none (first page) |
| `sort` | Comma-separated property names; a leading `-` means descending | the resource's documented default order |
| `filter[<property>]` | Equality filter; a comma-separated list means "any of" | none |
| `q` | Free-text search, when the resource supports it: a condition on the list, as a filter is | none |
| `includeTotal` | Boolean. When `true`, the response includes `totalCount` | `false` |

The response is an envelope:

```json
{
  "items": [ { "id": "...", "name": "..." } ],
  "nextCursor": "opaque-token-or-null",
  "totalCount": 123
}
```

The `totalCount` property in this example is present only when the request sets `includeTotal=true`; generated clients MUST treat it as optional.

- A response MUST NOT leave matching items out without saying so: while more items match the request than the pages so far have returned, `nextCursor` is not `null`.
- `q` narrows the list and composes with `filter`, `sort`, `limit`, `cursor` and `includeTotal`: the pages of a search are followed as the pages of any list, `totalCount` counts the matches, and a request that names `q` together with a declared filter or sort is answered, not refused. Which properties `q` looks into is the resource's choice. A cursor belongs to the request it came from: a client follows it with the same `q`, filters and sort. What a list answers to another combination is not specified, and the conformance suite does not check it.
- `nextCursor` is always written, and is `null` on the last page. Cursors are opaque and expire; clients MUST NOT parse them.
- `totalCount` is present only when the request sets `includeTotal=true`, because counting can be expensive.
- Range filters use `filter[<property>][gte]`, `[gt]`, `[lte]` and `[lt]`. A list operation declares what it supports with three extensions: `x-eolent-filterable` and `x-eolent-sortable`, each an array of property names, and `x-eolent-searchable`, a boolean. A property in `x-eolent-sortable` MAY be one that a resource can be without (absent or `null`; an empty text is a value). The items without a value then come after every item that has one, in the ascending and in the descending order alike, and the cursor goes on over them: following `nextCursor` returns every item once, as for any sort. Both arrays name only properties that the item has, so a resource that omits `createdAt` and `updatedAt` (section 4) does not list them. A request that filters or sorts by a property not in the declared array MUST return a validation error and MUST NOT be silently ignored. `q` is accepted only where the operation declares `x-eolent-searchable: true`. A declared property name MAY be a dotted path to a nested property of the item (for example `actor.id`), and is then used as is inside the brackets, as in `filter[actor.id]`.

## 6. Tenancy, authentication and permissions in the description

- Authentication is OAuth 2.0 / OpenID Connect bearer tokens, declared as a security scheme named `bearerAuth` of type `http` and scheme `bearer`. Bearer tokens are the only credential an implementation accepts: a deployment whose people sign in with a session cookie or another credential puts a proxy in front that exchanges it for a token. What a token carries is defined by the [token contract](tokens.md).
- Every operation that requires a permission declares it with the extension `x-eolent-permission`, whose value is a permission name from the module manifest (for example `Identity.Users.Create`). The permission MUST be declared in the manifest of the module the operation belongs to, that is, the module named by the operation's tag. An operation cannot reference a permission declared by another module.
- An operation MAY declare `x-eolent-feature`, the name of a boolean feature that must be enabled for the tenant, as defined by the [permission contract](permissions.md). It is allowed only on `tenantScoped` operations.
- Every operation declares `x-eolent-tenancy` with the same vocabulary as the manifest's entity `tenancy`: `tenantScoped` for operations that act within one tenant, and `none` for operations that are not tenant-scoped (for example host administration or public endpoints). The manifest's entity `tenancy` has a third value, `boundTenant` ([tenancy contract](tenancy.md) section 4), whose operations are `tenantScoped`. Unlike the manifest's entity `tenancy`, the operation-level value has no default: an operation without `x-eolent-tenancy` does not conform. How the tenant is identified is defined by the [tenancy contract](tenancy.md).
- The list operation and the read operation of an imported entity ([ADR 0018](../docs/adr/0018-imported-entities.md)) declare `x-eolent-imported: true`; other operations do not declare the extension. A client that shows such a resource or its history says that changes made in the other application are not shown. A screen definition may say it for a screen that is built from a definition: the optional boolean `externalChanges`, `false` when absent. A screen with `externalChanges: true` says that changes made in the other application are not shown until the record is loaded again.

## 6a. Calls to outside services

An operation that calls an outside service for its caller follows [ADR 0022](../docs/adr/0022-calls-to-outside-services.md):

- **One operation per use.** The request names what to look up or do, never the address to call. An operation MUST NOT call an address taken from its request, and MUST NOT forward its caller's body or headers to an outside service as they are. The operation declares its own `x-eolent-permission` like any other.
- **Credentials stay on the server and match the address.** The credential for the outside service is a secret setting ([settings contract](settings.md) section 2), a token obtained by token exchange ([token contract](tokens.md) section 5a), or a stored connection of the person. A credential set at `global` scope or in the deployment's configuration, a stored connection of a person, and a token obtained by token exchange for a person MUST NOT be sent to an address that a tenant can set; a tenant that sets an address uses only its own `tenant` credential with it. A stored connection is a row of its module, not a setting, and its refresh token is stored and kept out of every response, log, trace, event, audit entry and error as section 2 of the settings contract requires for a secret setting. Addresses a tenant or an operator can set are checked as the [event envelope](events.md) requires for webhook targets (section 9, Addresses): private, loopback, link-local and unspecified addresses refused, the checked address pinned for the connection, no redirects followed.
- **Errors.** When the outside service cannot answer (a timeout, a connection failure, a `5xx`, an open circuit), the operation fails with `503 Eolent.Unavailable` ([error format](error-format.md)) and SHOULD carry `Retry-After`. A refusal by the outside service is mapped to the module's own error code. The outside service's error body is never returned to the caller as it is.
- **Results that are stored are audited** like any change; an operation with a side effect at the outside service MAY accept `Idempotency-Key` (section 7) and passes an idempotency key to the service when the service accepts one.

## 7. Concurrency and idempotency

- A resource that supports optimistic concurrency exposes a `version` property in its body. The `ETag` response header carries the same value as a strong entity tag: `ETag: "<version>"`. The body property is authoritative, and clients that cannot read headers can use it. The `version` value is an opaque, non-empty string of visible ASCII characters (`0x21` to `0x7E`) other than the double quote, which is the character set of an entity tag in [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110#name-etag) restricted to ASCII.
- For such a resource, `PATCH` and `DELETE`, and `PUT` where the resource offers it, MUST be sent with `If-Match: "<version>"`. A request without `If-Match` returns `428 Precondition Required`; a stale value returns `412 Precondition Failed`. Request bodies do not carry `version`. The operation's description declares the `If-Match` header as required, so generated clients send it.
- Resources without a `version` property do not support optimistic concurrency, and `If-Match` is ignored for them.
- Operations that create resources or trigger side effects MAY accept an `Idempotency-Key` header. A repeated request with the same key and the same body returns the original result; the same key with a different body returns `422`.
- The header `Eolent-Confirm` confirms [warnings](warnings.md). It is part of the request: the same `Idempotency-Key` with another value of it returns `422`.

## 8. Example

A fragment of a conforming description (abridged). `info.version` is the version of the application's own API, not of this specification:

```json
{
  "openapi": "3.1.0",
  "info": { "title": "Eolent API", "version": "1.0.0" },
  "paths": {
    "/api/v1/users": {
      "get": {
        "operationId": "identityUsersList",
        "tags": ["identity"],
        "x-eolent-permission": "Identity.Users",
        "x-eolent-tenancy": "tenantScoped",
        "security": [{ "bearerAuth": [] }],
        "x-eolent-sortable": ["createdAt", "name"],
        "x-eolent-filterable": ["status"],
        "parameters": [
          { "name": "limit", "in": "query", "schema": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 } },
          { "name": "cursor", "in": "query", "schema": { "type": "string" } },
          { "name": "sort", "in": "query", "schema": { "type": "string" } },
          { "name": "includeTotal", "in": "query", "schema": { "type": "boolean", "default": false } }
        ],
        "responses": { "200": { "description": "A page of users" } }
      }
    }
  }
}
```

## 9. Conformance

The conformance suite checks, against a running backend, that:

- the description is served at `/openapi/v1.json` and is valid OpenAPI 3.1
- `operationId` values are unique and follow the naming rules, including the module conversion above
- every custom action, on a row or on a collection, is a literal path with its own unique `operationId`; templated verb paths are rejected, and so is a collection action whose verb is also a row action of the same entity
- `x-eolent-tenancy` is present on every operation and has a value of `tenantScoped` or `none`
- list operations accept `limit`, `cursor`, `sort` and `includeTotal`, return the envelope, and include `totalCount` only when `includeTotal=true`
- `filter` parameters are accepted exactly for the properties in `x-eolent-filterable`, `sort` for those in `x-eolent-sortable`, and `q` only where `x-eolent-searchable` is `true`; anything else returns a validation error
- a create operation returns `201` with a `Location` header
- for a resource that exposes `version`, `PATCH` and `DELETE`, and `PUT` where that operation exists, return `428` without `If-Match` and `412` for a stale value, and the `ETag` header equals `"<version>"` (the `version` value in double quotes)
- every `x-eolent-feature` value names a boolean feature declared by the module named by the operation's tag
- every `x-eolent-permission` value is declared in the manifest of the module named by the operation's tag
- a request with an unsupported filter or sort property returns a validation error
- where the fixtures name a sortable property that a resource can be without: the items without a value come last in both directions, and the pages of either direction return every item once
- where the fixtures name a long-text property: the read of a record returns its whole value, the list's items and their schema do not have it, and a value over the largest length is a validation error at its pointer
