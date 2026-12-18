# Security model

This page states, in one place, the rules the Eolent framework follows about who can see and change what, where each rule is defined, and which test checks it. It is written for a developer who builds on Eolent and for a company's IT reviewer who has to decide whether to allow it.

Read it with the status in mind: Eolent is an alpha, the specification is a draft (`0.1`) and can change until the first release, and **there has been no outside security review**. Every rule on this page is required by the [specification](../spec/README.md). The conformance suite checks many of them against a running backend, but not all: some cannot be seen from outside and are tested in each implementation's own tests, and some are not tested yet. Each section says which tests cover its rule and what is not covered, and the last section collects the gaps. None of this is a promise that a backend has no bugs, and we make no security guarantee. The last section lists what is not covered.

To report a security problem, see [SECURITY.md](../SECURITY.md).

## How the rules are tested

The [conformance suite](../spec/conformance/README.md) is a set of black-box HTTP tests in [`conformance/tests/`](../conformance/tests). It runs against any backend that claims to follow the specification, whatever its language, and sees only what a client sees: requests and answers, and the audit log through its API.

- **Categories.** Each test file is one category. Some categories run only when the deployment under test claims the capability (for example `files` or `recordAccess`); a test whose principal or capability is missing is skipped with the reason. With `EOLENT_REQUIRE_ALL_PRINCIPALS=1` a missing principal fails the run instead.
- **The suite tests itself.** `npm run conformance:selftest` runs the suite against a stub backend, then against stubs that each break one rule (reading another tenant's entity, listing across tenants, ignoring or mishandling the tenant header, and so on), and checks that the suite fails on exactly the tests that cover that rule. The CI of this repository runs it ([`.github/workflows/conformance.yml`](../.github/workflows/conformance.yml)).
- **Both backends run it.** The CI of [eolent-dotnet](https://github.com/eolent/eolent-dotnet) and of [eolent-kotlin](https://github.com/eolent/eolent-kotlin) runs this suite, at a commit of this repository that each pins, against a sample application on every pull request and every push to `main`, with every principal required. Both samples claim the capabilities of the categories named below, among them `audit`, `secretSettings`, `webhooks`, `incomingWebhooks`, `files`, `recordAccess` and `groups`. Both also run the external grants category against the suite's permission service. eolent-kotlin runs the sample on PostgreSQL and on MySQL.

In the sections below, a test is named by its file and its exact name in that file.

## 1. Tenant isolation

**The rule.** A tenant is an isolated customer space inside one deployment. Every row of tenant-scoped data belongs to exactly one tenant, set when it is created and never changed. Every read, change and delete is confined to the caller's tenant. An identifier that exists only in another tenant gets the same answer as one that does not exist at all, so a caller cannot learn what another tenant holds. The tenant of a request comes from the token; a tenant header or host name that names another tenant is refused, never followed. Code that runs without a request (a job, an event handler) has no tenant until it sets one, and touching tenant-scoped data without one is an error, never a query across all tenants.

**Defined in.** [Tenancy contract](../spec/tenancy.md): section 2 (resolution), section 4 (data isolation, fail closed, bound-tenant entities), section 5 (errors). [Error format](../spec/error-format.md) section 6 (no existence leak across tenants).

**Tested by.**

- [`tenancy.test.mjs`](../conformance/tests/tenancy.test.mjs): "another tenant's entity looks exactly like a nonexistent one"; "another tenant cannot list the entity"; "a tenant header that differs from the token is a tenant mismatch"; "a tenant header naming a nonexistent tenant is also a tenant mismatch"; "a tenant header that is not a UUID is a validation error".
- [`bound-tenant.test.mjs`](../conformance/tests/bound-tenant.test.mjs): "another tenant's list of a bound-tenant entity is empty"; "another tenant reading or changing a bound-tenant row gets the answer for a nonexistent one"; "another tenant's create is refused with 403 Forbidden and writes no row"; "a reference to a bound-tenant row from another tenant's data is an UnknownValue".
- [`single-mode.test.mjs`](../conformance/tests/single-mode.test.mjs), for a deployment with one tenant: "a token whose tenant_id names another tenant is refused with 401"; "a tenant header changes nothing, whatever it names"; "no host-only operation is served".
- Isolation is also checked inside other categories: the audit log, secret settings, webhooks, incoming webhooks and files each have a test that another tenant sees nothing (named in their sections below).

**Not covered.**

- The suite checks another tenant's read by identifier and its list. It does not check, for the tenancy category's own collection, a change or delete by another tenant, filters and search over another tenant's data, or a reference to another tenant's entity in a body; the specification requires all of these (tenancy section 6).
- The fail-closed rule for code without a request cannot be seen from outside; each implementation tests it in its own tests.
- An anonymous caller can learn whether a tenant exists (see the last section).

## 2. Sign-in: bearer tokens only

**The rule.** The application accepts only bearer tokens: signed JSON Web Tokens from a configured issuer. It checks the signature, the expiry, the issuer and the audience, and refuses a token that fails any of them with `401`. A claim that is present but malformed makes the token invalid. A cookie or another header is never accepted as a credential; a company that signs people in with a cookie puts a proxy in front that exchanges it for a token ([guide](company-sign-in-and-permission-services.md)). There is no credential that lets a caller choose the user it acts as. An access token is sent only to the application's own API, with one stated exception for a token exchange at its issuer.

**Defined in.** [Token contract](../spec/tokens.md): sections 2 and 3 (verification and claims), section 5 (service-to-service calls), section 5a (where a token is sent). [API conventions](../spec/api-conventions.md) section 6.

**Tested by.**

- [`permissions.test.mjs`](../conformance/tests/permissions.test.mjs): "an unauthenticated request is 401 before any permission check".
- [`problem-details.test.mjs`](../conformance/tests/problem-details.test.mjs): "an unauthenticated request returns 401 with WWW-Authenticate: Bearer".
- [`single-mode.test.mjs`](../conformance/tests/single-mode.test.mjs): "a token whose tenant_id names another tenant is refused with 401".

**Not covered.** The tokens category of the suite is **planned, not built**: no conformance test yet sends a token with a wrong signature, issuer, audience or expiry, a malformed claim, or a credential only as a cookie ([conformance suite](../spec/conformance/README.md), "Tokens"). Each implementation tests token verification in its own tests. Protecting a session cookie is the job of the proxy that holds it, not of the application.

## 3. Permissions, and host versus tenant scope

**The rule.**

- **Tokens carry no permissions.** The server evaluates what a caller may do on every request, from the roles assigned in the application (or from the company's own permission service, where a deployment takes grants from one). A change takes effect within 60 seconds, without a new token.
- **Exact match, additive grants.** A check for a permission passes only if the caller holds exactly that permission. There are no deny rules. A permission added by an upgrade reaches nobody until it is granted, except the built-in tenant administrator.
- **A missing permission is `403` and does not name the permission.** Authentication is checked first (`401`), then the tenant, then the permission.
- **A grantor gives only what they hold.** Giving a permission to a role, or a role to a user, succeeds only if the caller holds every permission given; otherwise nothing changes and the answer is `403 Eolent.PermissionNotHeld`.
- **Host and tenant are separate.** A caller is either a tenant principal (bound to one tenant) or a host principal (an operator of the deployment, bound to none). Host permissions are held only by host principals; a tenant role can never hold one, and no tenant principal passes a check for one. A host principal acts within a tenant only with the tenant-switching permission `Tenants.Tenants.Switch`, and every such request writes an audit entry (section 5).
- **Agents.** An agent acting for a user holds at most the intersection of that user's permissions and the permissions granted to the agent.
- **Groups from the company.** Where a deployment maps the sign-in token's groups to roles, a later token without the group removes the role, a token without the `groups` claim removes nothing, and a tenant principal's token never gives a host role.
- **The access endpoint is not a security boundary.** `GET /api/v1/me/access` tells an interface what to show; the server checks again on every operation.

**Defined in.** [Permission contract](../spec/permissions.md): section 1 (operation checks), section 2 (grants, host permissions, grantor rule, assignments from groups, external grants, agents), section 4 (access endpoint). [Token contract](../spec/tokens.md) section 3 ("Permissions are never carried in a token"). [Tenancy contract](../spec/tenancy.md) section 2 (tenant switching). [ADR 0011](adr/0011-grants-within-the-callers-permissions.md), [ADR 0016](adr/0016-company-sign-in-and-permission-services.md).

**Tested by.**

- [`permissions.test.mjs`](../conformance/tests/permissions.test.mjs): "a caller without the permission of a change is refused with 403 Forbidden"; "a caller without the permission of a read is refused with 403 Forbidden"; "the 403 does not name the missing permission"; "a caller with the permission succeeds"; "the access endpoint lists the caller's own permissions, sorted, and is not cacheable"; "the access endpoint of a caller without the permission does not list it"; "an invitation that names a role id that is no role is 400 at that id".
- [`tenancy.test.mjs`](../conformance/tests/tenancy.test.mjs): "a host principal without a tenant context gets TenantRequired"; "a host principal without the switching permission cannot send a tenant header"; "a host principal naming a nonexistent tenant also gets Forbidden"; "a host principal with the switching permission needs a tenant, and acts within the one it names".
- [`external-grants.test.mjs`](../conformance/tests/external-grants.test.mjs), with one token kept for the whole test: "a permission removed at the source stops passing within 60 seconds"; "a source that cannot answer gives 503 Unavailable, never a pass"; "without a token the answer is 401, and without the operation's permission 403, not 409".
- [`groups.test.mjs`](../conformance/tests/groups.test.mjs): "a mapped group gives the role, and a later token without the group takes it away"; "a token without the groups claim removes nothing"; "a token issued no later than the last one reconciled changes nothing"; "a group removal takes the administrator role, also from the tenant's last administrator"; "a tenant principal's token never gives a host role"; "a change from groups is audited with a system actor".

**Not covered.** The permission contract lists more checks (section 6) than the suite makes today. The suite does **not** yet test: the grantor rule (`403 Eolent.PermissionNotHeld`), refusing a host permission in a tenant role, the agent intersection, exact match against the permission hierarchy, feature gating, the protection of the last tenant administrator, or a permission removed from a role taking effect within 60 seconds (it tests this only for grants from an external source and from groups). Each implementation tests these in its own tests.

## 4. Own records

**The rule.** An entity can declare that each record belongs to a person or to a department ([ADR 0034](adr/0034-own-records.md)). Then, for a caller who does not hold the entity's `readAll` permission:

- **A record that is not theirs does not exist for them.** A request for it by identifier (read, change, delete, its files) is `404 Eolent.NotFound`, the same answer as for an identifier that does not exist (rule R1). Lists, counts and totals leave it out (R2).
- **The owner is set by the server.** For a person, the owner is the caller; it is never taken from the body. For a department, the caller may only name a department they belong to; another department is refused like one that does not exist.
- **Changing what one only reads needs `writeAll`.** A caller who sees a record only through `readAll` gets `403` when changing or deleting it, and giving a record to another owner needs `writeAll`.
- **The audit filter.** An audit entry about an owned record is shown only to a reader who also holds that entity's `readAll`; for other readers it is left out of lists and is `404` by identifier.
- **The rule is in the data layer**, next to the tenant condition, so no operation of a module has to remember it. Code without a person sees no owned record unless it names an explicit system context.

Two disclosures are accepted on purpose (ADR 0034, decision 7): a visible record may hold the identifier of an invisible one and shows that identifier only (R3), and a create that repeats the unique value of an invisible record gets the ordinary `409`, without naming the record, so the caller learns that the value is taken and nothing else (R4).

**Defined in.** [Record access contract](../spec/record-access.md): section 3 (R1 to R4), section 4 (owner, `writeAll`), section 6 (code that has no person), section 8 (what follows the rule, the audit filter). [Audit log contract](../spec/audit.md) section 6.

**Tested by.** [`record-access.test.mjs`](../conformance/tests/record-access.test.mjs): "a record of a department is listed and opened by its members and by nobody else"; "the answer for a record the caller cannot see is the answer for an id that does not exist"; "a count and a total leave a record the caller cannot see out"; "a caller who holds readAll sees the record and needs writeAll to change one that is not theirs"; "a change or a removal of a record the caller cannot see is not found"; "a department the caller may not name is refused like a department that does not exist"; "giving a record to another department needs writeAll"; "a record of a person belongs to the person who created it"; "the owner of a record of a person is not taken from the body"; "the unique value of a record the caller cannot see is the ordinary 409, without naming the record"; "the files of a record the caller cannot see are not found"; "the audit log leaves out the entries about a record of an owned entity for a reader without readAll".

**Not covered.**

- Events and outgoing webhooks are **not** narrowed by the rule: whoever may subscribe to an event receives every record of that entity, as a holder of `readAll` does (record access section 8, item 6). An operator grants the subscription permission as it grants `readAll`.
- A change of department membership can take up to 60 seconds to reach the person it concerns; a person who is removed keeps reading the department's records during that time (section 5).
- The system context of section 6 cannot be seen from outside; each implementation tests it.

## 5. Audit log

**The rule.** Every successful change of an audited entity writes an entry with the actor, the tenant, the resource, the changed properties and the trace id of the request. The entry of a change is committed in the same unit of work as the change: a committed change always has its entry, a rolled-back one has none. A refused attempt (a missing permission, a feature that is off, a grant of something not held) writes a `denied` entry, without changing the response. Every request in which a host principal acts within a tenant writes a `tenantSwitch` entry, reads included; if that entry cannot be recorded, the request fails with `503` rather than run unrecorded, and a refused switch is visible to the named tenant. Values of properties whose names end in `password`, `secret`, `token`, `apikey` or `privatekey`, and of properties an entity marks as sensitive, are recorded as `redacted`, never with their value. The log is read-only: no operation creates, changes or deletes an entry, and each tenant sees only its own entries. An agent's entry names the user it acted for.

**Defined in.** [Audit log contract](../spec/audit.md): section 1 (what is audited, denied entries, rate limit), section 1.1 (how entries are recorded), section 5 (change set and redaction), section 6 (reading), section 7 (integrity and retention).

**Tested by.** [`audit.test.mjs`](../conformance/tests/audit.test.mjs): "a create produces an entry with the actor, tenant, resource and trace id"; "an update records exactly the changed property with its old and new value"; "a refused request produces a denied entry, and the response is the same 403"; "a host principal acting within a tenant produces a tenantSwitch entry for that tenant"; "a refused tenant switch produces a denied tenantSwitch entry in the named tenant's log"; "another tenant cannot see the entry, and its identifier looks like a nonexistent one"; "the log has no operation that creates, changes or deletes an entry". Redaction is tested in the secret settings category (section 6).

**Not covered.**

- Audit is asynchronous: an entry appears after a delay that the implementation documents (the specification asks for at most 10 seconds normally; the suite waits up to 60).
- A denied entry is best effort: it can be lost in a crash and is not retried. Denied entries are rate-limited per actor (30 a minute by default) and then summarised.
- Authentication failures (`401`), tenant mismatches, validation errors and conflicts are not recorded as denied entries; authentication belongs to the identity provider's own log.
- Reads are not recorded unless an entity opts in (`auditReads`, optional in 0.1), except every opening of a file's content (section 9).
- Entries with no tenant go to a host store that no API reads in 0.1, so the suite cannot check them; neither can it make the event store fail to check the `503` of a tenant switch ([conformance suite](../spec/conformance/README.md), "Not yet covered").
- The suite does not test the agent fields (`onBehalfOf`) or the rate-limit summary, which the specification lists among its checks.
- Retention is set per deployment. The log is append-only for the application; it does not protect against someone with direct access to the database.

## 6. Secret settings, and secrets that belong to a record

**The rule.** A secret setting holds a credential an operator sets at run time, such as an outside service's key. No operation returns its value, to any principal: a read returns only `isSet` and `updatedAt`. The value is encrypted by the application before it is stored, with a key ring kept apart from the encrypted values. It never appears in audit entries, events, logs, traces or error responses; its audit entry is `redacted`, with no old or new value. A secret of one tenant is not a secret of another. A secret that belongs to a record (a password per source system) follows the same rules: written, never read, never recorded, encrypted under a purpose bound to its record.

**Defined in.** [Settings contract](../spec/settings.md): section 2 (secret settings), section 2a (secrets that belong to a record), section 4 (conformance). [Audit log contract](../spec/audit.md) section 5. [ADR 0020](adr/0020-secret-settings.md), [ADR 0026](adr/0026-secrets-that-belong-to-a-record.md).

**Tested by.**

- [`secret-settings.test.mjs`](../conformance/tests/secret-settings.test.mjs): "a secret setting's value is never returned, only isSet and updatedAt"; "clearing a secret setting makes isSet false, and an empty value is refused"; "a secret setting of one tenant is not set for another"; "the audit entry of a secret change is redacted"; "a host principal sets and reads a global secret value without seeing it".
- [`described-responses.test.mjs`](../conformance/tests/described-responses.test.mjs): "a secret setting has no value property in its answer".

**Not covered.** That the value is encrypted at rest and absent from logs cannot be seen from outside; each implementation tests it in its own tests (settings section 4). The suite has no category for secrets that belong to a record. The deployment's own secrets (database credentials, the identity provider's keys) are not secret settings: they stay in environment variables or the platform's secret store, and protecting them is the deployment's job.

## 7. Calls to outside services and private networks

**The rule.** An operation that calls an outside service never calls an address taken from its request and never forwards the caller's body or headers as they are. A credential set for the whole deployment, or a person's token, is never sent to an address a tenant can set. Every address a tenant or an operator can set is checked: private, loopback, link-local and unspecified addresses are refused, the checked address is pinned for the connection (so a name that resolves differently a second time cannot reach an internal address), and redirects are not followed. A deployment may list private networks that an outgoing client may reach; the list comes from the deployment's configuration only, loopback, link-local and cloud metadata addresses stay refused whatever it says, and webhooks do not use it.

**Defined in.** [API conventions](../spec/api-conventions.md) section 6a. [Event envelope](../spec/events.md) section 9, "Addresses" and "Allowed private networks" (rules N1 to N5). [ADR 0022](adr/0022-calls-to-outside-services.md), [ADR 0025](adr/0025-private-networks-for-outgoing-calls.md).

**Tested by.** [`webhooks.test.mjs`](../conformance/tests/webhooks.test.mjs): "a subscription to a private address is refused".

**Not covered.** That one test is the only conformance check of the address rules; it covers webhook subscriptions only. The rules for other outgoing clients, pinning, redirects, the floor of always-refused addresses and the start-up refusal of a bad private-network list are tested in each implementation's own tests (ADR 0025). A test deployment may exempt named addresses from the check (the conformance run does, for the suite's own receivers); the specification forbids it in production.

## 8. Webhooks

**The rule.**

- **Out.** A tenant's subscription receives only that tenant's events; a host subscription receives only events with no tenant. Each delivery is signed with [Standard Webhooks](https://www.standardwebhooks.com/) (HMAC-SHA256), with a secret generated by the server, shown once at creation or rotation and stored encrypted like a secret setting. A resent delivery carries the same `webhook-id`, so a receiver can drop duplicates.
- **In.** An incoming webhook is verified on the raw bytes of the request before its handler runs; a wrong signature, a missing one or a timestamp outside the tolerance (5 minutes by default) is `401` and changes nothing. The same event id twice has one effect. The tenant comes from the endpoint's configuration, never from the body. The body size is limited while it is read.

**Defined in.** [Event envelope](../spec/events.md): section 9 (webhooks out), section 10 (incoming webhooks). [ADR 0021](adr/0021-webhooks-in-and-out.md).

**Tested by.**

- [`webhooks.test.mjs`](../conformance/tests/webhooks.test.mjs): "a subscription receives its tenant's events, signed with the secret shown once"; "another tenant's subscription never receives the event"; "a resent delivery carries the same webhook-id"; "a subscription to a private address is refused"; "a host subscription receives no tenant's events".
- [`incoming-webhooks.test.mjs`](../conformance/tests/incoming-webhooks.test.mjs): "a wrong signature or an expired timestamp is 401 and changes nothing"; "the same event id twice has one effect"; "an endpoint bound to tenant A never writes tenant B's data".

**Not covered.** Event data sent to a subscription is not narrowed by own records (section 4), and a file name in an event can contain personal data ([files contract](../spec/files.md) section 6). The general event checks (envelope, one event per change, no event for a rolled-back change) need an event sink that does not exist yet, so the [event envelope](../spec/events.md) section 8 checks cannot run. The body size limit of incoming webhooks is not in the suite.

## 9. Files on a record

**The rule.** A file is reached only through its record: every operation first finds the record by the record's own rules (tenant, permissions, own records), and a file is found by the record and its identifier together, never by its identifier alone. A record or file the caller cannot see is `404`. The server checks permission and record before it stores any content, enforces a size limit without trusting `Content-Length`, accepts only listed extensions, checks that a PDF or picture really is one, and chooses the media type from the extension, not from the request. A file name is kept as data, without its path, and is never used as a storage key. Content is served as a download with `nosniff`, a `sandbox` content security policy and `no-store`, and only with the bearer token, never with a token or signature in the address. Every opening of content writes an audit entry before the first byte is released.

**Defined in.** [Files contract](../spec/files.md): section 1 (F1 to F4), section 2 (adding), section 3 (serving), section 4 (storage), section 7 (audit). [ADR 0029](adr/0029-files-on-a-record.md).

**Tested by.** [`files.test.mjs`](../conformance/tests/files.test.mjs): "a caller without the record's permissions cannot list, add, download or remove"; "the files of another tenant's record are not found"; "a file asked for under another record is not found"; "a file over the limit is refused with 413"; "a type that is not allowed is refused"; "an empty file is refused"; "a PDF or a picture whose content is something else is refused"; "the media type of a file comes from its extension, not from the request"; "a name loses its path and keeps its letters"; "content is served as a download that nothing renders or caches"; "a removed file is not found"; "the files of a deleted record are not found"; "adding, downloading and removing a file are audited". With own records: "the files of a record the caller cannot see are not found" in [`record-access.test.mjs`](../conformance/tests/record-access.test.mjs).

**Not covered.** Virus scanning is optional and needs a scanner the deployment provides. That content outlives its row by 7 days, that nothing younger is cleaned up, that a failed upload leaves no row and that a backup restores the files are tested in each implementation's own tests (files section 8). A client that opens a type other than PDF and common pictures as a page of its own origin would run any script in it; the contract forbids it, and the suite cannot check a client.

## 10. Error responses

**The rule.** Every error is an [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details object with a stable `code` and the request's `traceId`. A `500` carries no stack trace, exception message, SQL or file path. A `401` or `403` does not name the missing permission or say why a credential was refused. A resource that exists only in another tenant gets the same answer as one that does not exist. An error answer is not cached, and its `detail` never echoes a secret from the request.

**Defined in.** [Error format profile](../spec/error-format.md): section 1 (shape), section 6 (safety rules).

**Tested by.** Every test that expects an error checks its shape and `Cache-Control: no-store` through the shared assertion in [`conformance/lib/problem.mjs`](../conformance/lib/problem.mjs). [`problem-details.test.mjs`](../conformance/tests/problem-details.test.mjs): "an unknown path returns 404 problem details"; "an unauthenticated request returns 401 with WWW-Authenticate: Bearer"; "an error response carries the trace id of the request's traceparent". The same-answer rule is tested in [`tenancy.test.mjs`](../conformance/tests/tenancy.test.mjs) ("another tenant's entity looks exactly like a nonexistent one") and in [`record-access.test.mjs`](../conformance/tests/record-access.test.mjs).

**Not covered.** The suite does not induce a server failure, so the rule that a `500` reveals nothing internal is not checked by it, although the error format lists that check. That `detail` never echoes a secret is not checked either.

## What is not covered, and known limitations

- **No outside security review has happened.** The rules here were written and checked by the maintainers and their tooling. The README and both implementations' stability pages say the same.
- **Anonymous callers can learn whether a tenant exists.** An unauthenticated request that names a tenant by header or host name gets `404 Eolent.TenantNotFound` when it does not exist. The specification accepts this: slugs are public because they appear in host names, and tenant identifiers are random UUIDs ([tenancy contract](../spec/tenancy.md) section 5, [error format](../spec/error-format.md) section 6). There is no guarantee that tenant existence is secret from anonymous callers. An authenticated tenant principal cannot probe this way: it gets `Eolent.TenantMismatch` for any other tenant, existing or not. The [.NET stability page](https://github.com/eolent/eolent-dotnet/blob/main/docs/stability.md#8-known-limitations-of-the-first-alphas) lists it among its known limitations.
- **Accepted disclosures of own records.** The identifier of an invisible record inside a visible one (R3), the `409` for a unique value held by an invisible record (R4), and events and webhooks that are not narrowed by the rule (section 4).
- **Categories that are planned, not built.** Tokens, events (they need an event sink) and manifest consistency ([conformance suite](../spec/conformance/README.md)). Until they exist, those rules rest on each implementation's own tests.
- **Rules the suite cannot see from outside.** Encryption at rest of secrets, the absence of secrets from logs, the fail-closed rule for code without a request, the system context of own records, file cleanup and backups. Each implementation tests them itself; this repository does not verify those tests.
- **Checks the specification lists that the suite does not make yet,** named under "Not covered" in each section above.
- **Each implementation has its own known limitations,** listed on its stability page: [eolent-dotnet](https://github.com/eolent/eolent-dotnet/blob/main/docs/stability.md#8-known-limitations-of-the-first-alphas) and [eolent-kotlin](https://github.com/eolent/eolent-kotlin/blob/main/docs/stability.md#4-known-limitations-of-the-first-alphas). For example, the Kotlin page says that each instance remembers which user a token belongs to for up to 60 seconds, so another instance keeps admitting a disabled user for up to that long.
- **What the framework does not do for you.** Running the deployment: the identity provider, the proxy and its cookie, TLS, the network, the database and its backups, the key ring and its backup, the deployment's own secrets, and who has direct access to the servers. The framework's rules apply inside the application; they do not replace the operator's.
- **The specification is a draft.** Everything here can change until the first release; every change is recorded in the changelog of [`spec/README.md`](../spec/README.md).
