# Conformance suite

> **Status:** the runner, the fixtures format and nine categories (tenancy isolation, error format, permissions, API conventions, localization, audit, bound tenant, imported entities and single mode, plus a fixed-tenant check), and the two optional categories of [ADR 0016](../../docs/adr/0016-company-sign-in-and-permission-services.md) (assignments from groups, external grants), the jobs category ([jobs contract](../jobs.md)) the secret settings category ([settings contract](../settings.md)) and the webhooks and incoming webhooks categories ([event envelope](../events.md) sections 9 and 10), exist in [`conformance/`](../../conformance). Tokens, events and manifest consistency are planned.

The conformance suite is a set of black-box HTTP tests. It runs against any backend that claims to follow the Eolent specification, regardless of language. It runs from a container image or directly with Node.js 20 or later (the image and CI use Node.js 22), configured with the base URL of a test deployment.

## Test categories

| Category | Status | What it checks |
|---|---|---|
| Tenancy isolation | runs | Tenant A cannot read or list tenant B's data; header, token and host rules; unknown and non-UUID tenants |
| Error format | runs | Problem details shape, status codes, validation items, trace id, no caching |
| Permissions | runs | `403` for a missing permission on reads and changes, no permission named in the response, `401` before `403`, the access endpoint |
| API conventions | runs | Cursor pagination, limits, `includeTotal`, sorting, ETag and `If-Match` (`428`, `412`), `Idempotency-Key` |
| Localization | runs | `Accept-Language` and `Content-Language`, fallback, the public resources operation |
| Fixed tenant | runs when the deployment has one; deprecated, replaced by the single-mode category ([ADR 0017](../../docs/adr/0017-single-and-multi-tenant-deployments.md)) | A host principal needs no tenant signal; a tenant principal's mismatching header is still refused |
| Single mode | runs when the fixtures say `deployment.tenancy` is `single`; its first check runs in every deployment | A token without `tenant_id` acts in the built-in tenant, another `tenant_id` is refused with `401` (but ignored on an operation that needs no authentication), a tenant header changes nothing, no host-only operation is served, the access endpoint says `single` ([tenancy contract](../tenancy.md) section 2a) |
| Bound tenant | runs when the fixtures have an imported module | Another tenant sees no rows, gets the not-found answer for a read or change by identifier (and changes nothing), `403` on create (no row written) and `UnknownValue` for a reference ([tenancy contract](../tenancy.md) section 4) |
| Imported entities | runs when the fixtures have an imported module | Over the [sample shop](../../conformance/fixtures/sample-shop/README.md): identifiers are UUIDs, also for rows the other application inserted; the table's own key is in no row and no cursor; references are UUIDs; paging returns every row once in list order; a change made directly in the database changes the version, so an edit with the old one gets `412` ([ADR 0018](../../docs/adr/0018-imported-entities.md)) |
| Audit | runs, through the audit log API | Entries for changes, denied attempts and tenant switches appear within the wait time, with actor, tenant, change set and trace id; isolation of the log; the log is read-only |
| Tokens | planned | Bearer tokens only: wrong signature, issuer, audience or expiry and malformed claims are refused with `401`; a credential sent only as a cookie or another header is not accepted ([token contract](../tokens.md)) |
| Assignments from groups | runs when the deployment claims `groups` | A mapped group gives the role, a later token without the group removes it (also from the last administrator), a token without the `groups` claim removes nothing, an older token cannot give back what a newer one removed, a host role from a host token only, never from a tenant token, hand-made assignments untouched, a `system` actor in the audit log, and, where the fixtures name `groups.administrator.reportPrincipal`, the tenant's `administrator` property is `active` before the removal and `none` after it, and, where the fixtures name `groups.mappingReport`, the report of the mapping (`GET /api/v1/group-mapping`) shows a mapped group and a group nothing maps with when they were seen, counts a token without the `groups` claim, and is refused to a tenant principal; the suite does not check the cut of a name at 200 characters, the value of `tenantsWithoutRole`, the drop of data after 90 days or the cap of 200 names, which need more than a conformance run can wait for or make ([permission contract](../permissions.md) section 2) |
| External grants | runs when the deployment claims `externalGrants` | Role-changing operations and an invitation that names roles answer `409 Eolent.ExternallyManaged`, after `401` and `403` (a caller without the operation's permission gets `403`), and an invitation without roles succeeds; with the suite's permission service as the source, a permission removed at the source stops passing within 60 seconds and a source that cannot answer gives `503 Eolent.Unavailable` once nothing fresh is cached (a request may pass on a cached answer for up to 60 seconds), never a pass or a `403` after that; where the fixtures name `externalGrants.reportPrincipal`, the report of the mapping shows when the source last allowed the row of its resource and verb |
| Jobs | runs when the deployment claims `jobs` | Starting a job creates one run and a repeated `Idempotency-Key` returns it; a second start while a run is in progress is `409 Jobs.Runs.AlreadyRunning`; a job without its run permission is `403`; another tenant neither lists a run nor finds it by identifier; host jobs and their runs are invisible to tenant principals; a run's change is audited in its tenant with the `system` actor naming the job; a failing job ends `failed` after `maxAttempts` attempts with an error summary and no stack trace; a holiday override of one tenant is not seen by another ([jobs contract](../jobs.md) section 8). The event `jobs.run.failed` needs the event sink (Events) |
| Described responses | runs when the deployment claims `describedResponses` | The answers of the reads that the fixtures name (`describedResponses.reads`: a path and a principal, by-id reads included) are valid against the deployment's own description at `/openapi/v1.json`: no `required` property is absent and none has a type the description does not allow; a secret setting's answer has no `value` key at all ([API conventions](../api-conventions.md) section 4) |
| Secret settings | runs when the deployment claims `secretSettings` | A secret setting's value is never returned (item, list, the answer to the write), only `isSet` and `updatedAt`; clearing makes `isSet` `false` and an empty value is `400`; tenant A's value is not set for tenant B; the audit entry is redacted with no `old` or `new`; on the host operations a host principal does not see a global value either ([settings contract](../settings.md) section 4) |
| Webhooks | runs when the deployment claims `webhooks` | Through the suite's webhook receiver: a subscription receives its tenant's event in the CloudEvents structured mode, `webhook-id` is the event id, and the signature verifies with the secret shown once at creation, which no read returns; another tenant's subscription and a host subscription never receive it; a resent delivery carries the same `webhook-id`; a subscription to a private address is refused ([event envelope](../events.md) section 9) |
| Incoming webhooks | runs when the deployment claims `incomingWebhooks` | A wrong signature, an hour-old timestamp or no signature is `401` with no effect; the same event id twice has one effect; an endpoint bound to tenant A never writes tenant B's data, whatever the body names ([event envelope](../events.md) section 10) |
| Mail | runs when the deployment claims `mail` | Through the suite's mail catcher and a test-only operation of the deployment: a queued message arrives once, from the configured sender, with a `Message-Id`; a second message with the same key queues nothing and the same key in another tenant is another message; an abandoned unit of work sends nothing; a subject with a line break or an invalid address is `400` and sends nothing ([mail contract](../mail.md)) |
| Events | planned, needs the conformance event sink | Published events use the CloudEvents envelope with tenant, trace and actor context, are recorded with the change, and match the manifest |
| Manifest consistency | planned | The permissions, entities and events exposed at run time match each module's manifest |

## Layout

```
conformance/
  tests/              test cases, one file per category (Node.js test runner)
  lib/                configuration, HTTP client and the problem details assertions
  fixtures/           fixtures files that describe a test deployment
    sample-shop/      the database of an existing application, for the imported-entities category
  data/
    holidays.json     the pinned public holidays of the built-in working-day calendars, for implementations' own tests
  fixtures.schema.json  JSON Schema for a fixtures file
  stub/               a minimal stub backend, used only to test the runner
  permission-service/ a permission service that the suite controls, for the external grants category
  webhook-receiver/   a webhook receiver that the suite reads, for the webhooks category
  mail-catcher/       an SMTP sink that the suite reads over HTTP, for the mail category
  selftest.mjs        proves the runner: passes on the stub, fails on stubs that break one rule
  Dockerfile          runner image
```

## Running it

| Setting | Meaning |
|---|---|
| `EOLENT_BASE_URL` | Base URL of the deployment under test, required |
| `EOLENT_REQUIRE_ALL_PRINCIPALS` | Set to `1` to fail, instead of skipping tests, when an optional principal or its token is missing. CI sets it |
| `EOLENT_AUDIT_WAIT_MS` | How long the audit tests wait for an entry, default `60000`. Audit is asynchronous ([audit log](../audit.md)) |
| `EOLENT_REQUEST_TIMEOUT_MS` | Timeout of each request in milliseconds, default `10000` |
| `EOLENT_JOBS_WAIT_MS` | How long the jobs tests wait for a run to end, default `60000` |
| `EOLENT_WEBHOOK_RECEIVER_URL` | The suite's webhook receiver, as both the deployment and the suite reach it, for the webhooks category (see below) |
| the variable named in `incomingWebhooks.secretEnv` | The `whsec_` secret of the deployment's conformance incoming-webhook endpoint, a test value |
| `EOLENT_MAIL_CATCHER_URL` | The HTTP address of the suite's mail catcher, as the suite reaches it, for the mail category; the deployment sends to its SMTP port with `Mail.Smtp.Security` `none` (see [mail contract](../mail.md), section 6) |
| `EOLENT_GRANTS_WAIT_MS` | How long the groups and external grants tests wait for a change of what a principal holds, default `65000`: the 60 seconds an implementation may cache effective permissions, and a margin |
| `EOLENT_GROUP_TOKEN_URL` | The deployment's endpoint for tokens with a `groups` claim, for assignments from groups (see below) |
| `EOLENT_PERMISSION_SERVICE_URL` | The suite's permission service that the deployment asks, for the external grants tests that change the source (see below) |
| `EOLENT_FIXTURES` | Path to a fixtures file, default `conformance/fixtures/example.json` |
| the variables named in `tokenEnv` | Bearer tokens of the principals in the fixtures file |
| the variable named in `importedModule.directUpdate.commandEnv` | A shell command that reads one SQL statement on standard input and runs it against the deployment's database, such as `psql "$SHOP_DB_URL" -v ON_ERROR_STOP=1`. Without it the direct-change test is skipped; with `EOLENT_REQUIRE_ALL_PRINCIPALS=1` its absence stops the whole run, every category included, before any test. The runner image has no SQL client |

```bash
EOLENT_BASE_URL=http://localhost:8080 \
EOLENT_TOKEN_TENANT_A=... EOLENT_TOKEN_TENANT_B=... EOLENT_TOKEN_TENANT_A_LIMITED=... \
EOLENT_TOKEN_HOST=... EOLENT_TOKEN_HOST_SWITCH=... \
node --test conformance/tests/*.test.mjs
```

The same, from the image: `docker build -f conformance/Dockerfile -t eolent-conformance .`, then `docker run` with the settings above and a fixtures file mounted at the path in `EOLENT_FIXTURES`.

### Fixtures

A fixtures file ([schema](../../conformance/fixtures.schema.json)) names two tenants that exist in the deployment (one in a single deployment, below), the principals that can call it and one tenant-scoped collection that supports create and get by id. Tokens are never stored in the file; each principal names the environment variable that holds its token. The principals are: a user of each tenant who holds every permission of the collection and of the audit log (`tenantA`, `tenantB`), and optionally `tenantALimited` (a user of tenant A with none of those permissions), `host` (a host principal without the tenant-switching permission, which must not hold it) and `hostSwitch` (a host principal that holds it). A host principal holds host permissions only ([permission contract](../permissions.md)), so neither needs a permission of the collection or of the audit log: the host tests call `GET /api/v1/me/access`, which is tenant-scoped and needs no permission, so a refusal there can come only from authentication or tenant resolution. The `resource` gives the collection path, a body to create and a merge patch to change it, the permission that creating needs, and a sortable property. The `deployment` says its tenancy mode (`tenancy`, `multi` by default), the paths of operations only a host principal may call (`hostOnlyPaths`, such as `/api/v1/tenants`), whether the deployment has a fixed tenant, which optional parts of the contract it supports (`concurrency`, `idempotency`, `localization`, `audit`), and a second culture it has messages for. The deployment is set up with these tenants and principals before the run. Tests that need an optional principal, or a capability the deployment does not have, are skipped with the reason; with `EOLENT_REQUIRE_ALL_PRINCIPALS=1` a missing principal is an error instead. The check for `405` sends `DELETE` to the collection, so it assumes that the collection exists and does not support `DELETE`.

**Single deployment.** With `deployment.tenancy` `single` ([`example-single.json`](../../conformance/fixtures/example-single.json)), tenant A is the built-in tenant and the fixtures have no tenant B, `tenantB`, `host` or `hostSwitch`, and no fixed tenant. Instead they name, optionally, `noTenantClaim` (a user of the built-in tenant whose token has no `tenant_id`, with the permissions of `tenantA`) and `otherTenantClaim` (a token valid in every other way whose `tenant_id` names another tenant); with `EOLENT_REQUIRE_ALL_PRINCIPALS=1` both are required. The categories and tests that need a second tenant or a host principal are skipped with that reason: tenancy isolation, bound tenant, and the audit tests of another tenant's log and of tenant switches. Every other category runs as in a multi deployment.

**User invitation.** The optional `userInvitation` names the operation that invites a user and a body that names no roles. The suite adds a role id that is not one and expects the `400` of the [permission contract](../permissions.md) section 1. It is skipped where the deployment claims `externalGrants`.

**Imported module.** The optional `importedModule` describes a module whose entities are mapped onto the tables of an existing database and bound to tenant A, such as the [sample shop](../../conformance/fixtures/sample-shop/README.md) ([`example-shop.json`](../../conformance/fixtures/example-shop.json)): a collection with list, create, get and update, a body to create a row, the table's own key column, a property that refers to another imported entity of the module (bound to tenant A too, like every imported entity), optionally a tenant-scoped collection whose create refers to the entity (`referrer`), and optionally a SQL statement that changes a row as the other application would (`directUpdate`). Tenant B's principal holds every permission of the module, so each refusal in tenant B can come only from the bound tenant. Placeholders in its strings (`{marker}`, `{ref}`, `{id}`, `{value}`) are described in the [schema](../../conformance/fixtures.schema.json).

The tests create entities, job runs, holiday overrides, setting values and webhook subscriptions, and do not remove them all, and the list checks read every page (up to 100 pages of 200 items), so use a test deployment that is reset between runs; one that accumulates more than that fails the list checks, with a message that says so, because a list that cannot be read in full proves nothing and a skipped test would look like a pass.

### Jobs

The category runs only when `deployment.capabilities` claims `jobs`, and the fixtures then name, in `jobs` ([schema](../../conformance/fixtures.schema.json)), jobs that the deployment provides for the run: a `perTenant` job that makes an audited change and succeeds (`succeeds`), one whose run lasts at least two seconds (`slow`), one that fails every attempt with its `maxAttempts` and a short backoff (`fails`), one whose run permission tenant A's principal does not hold (`restricted`), and optionally a `host` job that the host principal starts (`host`). Tenant A's and tenant B's principals hold `Jobs.Runs.Read`, `Jobs.Calendars.Manage` and the run permissions of the jobs except `restricted`; the host principal holds `Jobs.HostRuns.Read` and the host job's run permission (host permissions only, so it still holds no permission of the collection). A conformance build of an application registers these jobs; they never belong in a production manifest.

**Working-day calendars.** The black-box suite cannot see which days a calendar treats as working days. [`conformance/data/holidays.json`](../../conformance/data/holidays.json) pins the public holidays of each built-in calendar for the current and the next year, with its sources, and each implementation checks its holiday library against that file in its own tests ([jobs contract](../jobs.md) section 6). The validation of this repository re-derives every date from the rules it comes from.

### Described responses

The category runs only when `deployment.capabilities` claims `describedResponses`; the fixtures then give `describedResponses.reads`, each a `path` under `/api/v1/` and the `principal` that calls it. The suite fetches `GET /openapi/v1.json` without a token, finds the `200` JSON schema of the read's operation, and validates the answer against it (`conformance/lib/described.mjs`, with no dependency). A property that the description lists under `required` and the answer lacks fails the test with its pointer, and so does a `$ref` that does not resolve. The `format` of a value (`date-time`, `uuid`) is not checked: a pass is not format conformance.

### Secret settings

The category runs only when `deployment.capabilities` claims `secretSettings`, and the fixtures then name, in `secretSettings.name`, a declared setting with `valueType` `secret` and `scope` `tenant`. Tenant A's and tenant B's principals hold `Settings.Settings.Read` and `Settings.Settings.Manage`, and the host principal `Settings.HostSettings.Read` and `Settings.HostSettings.Manage`. Every value the tests write is a fresh random marker, and the tests look for it in every response and audit entry they read.

### Webhooks and incoming webhooks

- **Webhooks.** `conformance/webhook-receiver/server.mjs` (`npm run conformance:webhook-receiver -- --port 8098`) stores every `POST /hooks/<name>` and returns them at `GET /received/<name>`. The deployment delivers to it at `EOLENT_WEBHOOK_RECEIVER_URL` and exempts that address from its check of private targets (a test deployment only, [event envelope](../events.md) section 9); `webhooks.privateUrl` names a private address it does not exempt. Creating the fixtures resource publishes `webhooks.eventType`. Tenant A's and tenant B's principals hold `Webhooks.Subscriptions.Manage`, and the host principal `Webhooks.HostSubscriptions.Manage`. The receiver has no authentication: run it on a test network only.
- **Incoming webhooks.** The deployment provides, for the conformance run, an incoming endpoint at `incomingWebhooks.path` registered to tenant A, verifying Standard Webhooks signatures with the secret in the variable named by `secretEnv`. A verified `{"type": "conformance.ping", "data": {"marker": "<m>", "tenantId": "<uuid>"}}` creates one row that tenant A finds at `effectPath` with `{marker}` replaced; the endpoint ignores the `tenantId` in the body, which the tests set to tenant B. Like the conformance jobs, this endpoint belongs in a conformance build only.

### Assignments from groups and external grants

These categories run only when `deployment.capabilities` claims `groups` or `externalGrants`, and the fixtures then describe them in `groups` and `externalGrants` ([schema](../../conformance/fixtures.schema.json)). A deployment usually runs the suite a second time with these settings, because in a deployment that takes its grants from an external source the other categories' principals hold what the source says.

- **Tokens with groups.** Assignments change only with a new token, so the suite asks the deployment for them: `EOLENT_GROUP_TOKEN_URL` is an endpoint of the deployment's own test token issuer, never of a production deployment. `POST` with `{"subject": "...", "tenantId": "<uuid>" or null, "groups": [...]}` answers `200 {"token": "<JWT>"}`: a token of that subject (its `sub`), of that tenant (`null`: a host principal's token, with no tenant claim), with the `groups` claim exactly as given (left out: a token without the claim), an `iat` of the time it was issued, and a lifetime of 60 seconds or less. Only a token issued later than the last one reconciled changes anything, so the suite waits for the next second when the endpoint repeats an `iat`. The fixtures name a member (a user of tenant A who holds nothing by hand), a group mapped to a role and the permission that role holds, a group mapped to the tenant administrator role with a tenant whose only administrator is the member's assignment from it (so its removal takes the last administrator), and optionally a user who holds the role by hand and a group mapped to a host role with a host operation that only that role allows. What a principal holds is read from `GET /api/v1/me/access` and from that host operation.
- **The permission service.** `conformance/permission-service/server.mjs` (`npm run conformance:permission-service -- --port 8099`) answers `GET /check?subject=&resource=&verb=` with `{"allowed": true|false}` (the tenant and issuer parameters are accepted and not used), and the suite changes its answers through `POST /control/allow`, `/control/deny` and `/control/failing`. Point the deployment's external grant source at it (for example a check URI `http://<host>:8099/check?subject={subject}&tenant={tenant}&resource={resource}&verb={verb}` with the answer at `/allowed`) and map the fixtures' `externalGrants.source` resource and verb to its permission. `--allow subject:resource:verb` gives permanent answers at start, for the principals of the other categories. It has no authentication, so it listens on the loopback interface; `--host` makes it listen on another (for a deployment in a container or on another machine), and then it belongs on a test network only.

### Self-test

`npm run conformance:selftest` starts the stub backend, runs the suite and checks that it passes, then starts stubs that each break one rule (about 60 faults, such as reading another tenant's entity, listing across tenants, ignoring or mishandling the tenant header, a wrong problem type, a missing `Cache-Control`, `Allow` or `WWW-Authenticate` header, a missing validation item, accepting an empty body, showing a bound tenant's rows to another tenant, a version that a direct change in the database leaves unchanged, a group removal that is not applied, a source outage that passes, a wrong `tenancy` in the access endpoint, or, in single mode, a tenant header that is honoured or another tenant's token refused on a public operation) and checks that the suite fails on exactly the tests that cover that rule. CI runs it for every change.

## Running against a database matrix

Implementations that support several databases run the suite once per supported database, so dialect differences surface in CI rather than in production.

## Not yet covered

- **Events.** Published events cannot be observed from outside a backend. A conformance event sink, defined with the kernel (D12), is planned; until then the checks in the event specification cannot be run. The audit category does not need it: audit entries are read through the audit log API.
- The `agent actions` category (H18), the permission hierarchy (exact match is tested only indirectly), the localization of UI labels, and the manifest consistency checks against a running backend (D11).
- **Keys inside cursors.** The imported-entities category finds the table's key in a cursor only in plain forms (a bare number, base64url of one, or the key column's name); a key that is encoded otherwise or encrypted is not detected.
- **Audit entries with no tenant.** Denied attempts on operations with no tenant, a refused tenant switch that names a nonexistent tenant, and rate-limit summaries with no tenant go to the host store, which the tenant-scoped audit log API does not show. These checks need a host-level read that does not exist yet. The rule that a host tenant switch fails with `503` when its audit event cannot be recorded also needs a way to make the event store fail, which the suite does not have.
