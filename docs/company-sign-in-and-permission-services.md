# Using your company's sign-in and permission services

Many companies already have a service that signs people in and one that decides who may do what. This guide shows how an Eolent application uses them. The decisions behind it are in [ADR 0016](adr/0016-company-sign-in-and-permission-services.md); the rules every implementation follows are in the [token contract](../spec/tokens.md) and the [permission contract](../spec/permissions.md) (section 2).

One rule holds throughout: **an Eolent application accepts bearer tokens only**. It never reads a session cookie or an opaque session token. Every way in below ends in a signed JWT that the application verifies.

## 1. Which case is yours

| | Your company has | What you do | Section |
|---|---|---|---|
| A | An identity provider that issues JWTs (OpenID Connect) | Point the application at it | 2 |
| B | A session service that can turn a session into a JWT, or a proxy of your own that can | Let the browser or your proxy exchange the session for a token; the web project runs in proxy mode | 3 |
| C | A session service with opaque sessions only (a cookie, a session token header) | Put a proxy in front that turns the session into a JWT: one of your own that follows the token contract (or, later, Eolentis Labs' planned auth gateway) | 4 |
| D | Groups (in the identity provider or the session service) that should decide roles in the application | Map the groups to roles | 5 |
| E | A permission service that must stay the one place that decides access | Take grants from it | 6 |
| F | Services that call each other with one shared key and a user id the caller chooses | Not supported; see why, and what to do instead | 8 |

A, B and C are about who the person is. D and E are about what the person may do, and combine with any of A to C.

## 2. An identity provider that issues JWTs (A)

Configure the issuer and the audience. The identity module binds each person to a user by the token's issuer and subject: an invitation of the person's verified e-mail address, or, when you turn it on, a new user with no role.

| | Kotlin | .NET |
|---|---|---|
| Issuer (its keys come from its discovery document) | `eolent.jwt.issuer-uri` | `Authentication:Authority` |
| Key set instead of discovery | `eolent.jwt.jwk-set-uri` | set in code: the JWT bearer options in the host's `Program.cs` (no configuration key) |
| Audience | `eolent.jwt.audience` | `Authentication:Audience` |
| Users without an invitation get a user with no role | `eolent.identity.sign-in.auto-provision` | `Identity:AutoProvision` |
| Claim names, if your provider cannot write the defaults | `eolent.identity.sign-in.claims.*` | `Identity:Claims:*` |

The tenant comes from the token's `tenant_id` claim; a deployment with one tenant needs none ([tenancy contract](../spec/tenancy.md)). The web project signs in at the provider with its OpenID Connect client (`--auth oidc`, the default of `eolent new`).

## 3. A session service or a proxy that mints JWTs (B)

If your session service can give out a JWT for a session, or you run a proxy in front of your internal tools, the application needs nothing beyond section 2: configure the issuer of those tokens.

The usual arrangement for the browser is a **same-origin proxy**: the proxy serves the web project and the API under one address, signs people in with its own login page and session cookie, and adds `Authorization: Bearer <token>` to every request it passes to the API. The web project then holds no token at all. `@eolent/core/proxy` (`createProxySession`) is its sign-in for this case: requests are sent with the browser's cookies and no token, "sign in" sends the browser to the proxy's login page with the address to come back to, a `401` sends it there again, and "sign out" goes to the proxy's logout page. `eolent web add --auth proxy` (on both stacks, and `eolent new <Name> --auth proxy --web` on .NET) writes such a web project, for a host that verifies the tokens of your proxy as in section 2. It needs `@eolent/web` 0.2.0-alpha.7 or later; an older release refuses the option and says so. With an older kit, create the session with `createProxySession` yourself.

What your proxy must produce is the [token contract](../spec/tokens.md):

- a JWT signed with an asymmetric key, whose key set you publish (so the application verifies it, section 2);
- `iss`, `aud` (the application's audience), `exp`, and `sub`, your stable id of the person, which must not change when the person's name or address does;
- `tenant_id` when the deployment has more than one tenant, `email` and `email_verified` for invitations, and `groups` for section 5;
- a short life. With `groups` it MUST live 60 seconds or less and carry `iat`; mint a new token for each request or keep one only until it expires.

The proxy, not the application, must protect its cookie: `HttpOnly`, `Secure`, `SameSite`, and a check of the `Origin` of every request that changes something.

## 4. Opaque sessions only (C)

If your session service cannot give out a JWT, something must turn its session into one: **your own proxy** that follows section 3. It asks the session service whose the session is and signs a token. The token contract is public and both implementations accept tokens that follow it, so any proxy that produces such tokens works; a conformance category that checks the token rules against a running application is planned ([conformance suite](../spec/conformance/README.md)). The application sees scenario A.

Eolentis Labs plans an **auth gateway** that does this as a commercial add-on, offered no earlier than the first release ([what is free and what is commercial](free-and-commercial.md), [ADR 0016](adr/0016-company-sign-in-and-permission-services.md)); it does not exist yet. The open-source path above does not depend on it.

## 5. Groups that decide roles (D)

When the token carries the person's groups, a mapping in the configuration turns them into role assignments ([permission contract](../spec/permissions.md) section 2):

| | Kotlin | .NET |
|---|---|---|
| Group to a tenant role (by its name, or `@administrator` for the tenant administrator) | `eolent.identity.sign-in.group-roles.tenant-roles[<group>]=<role>` | `Identity:GroupRoles:TenantRoles:<group>` = `<role>` |
| Group to a host role (by its name, or `@administrator` for the host administrator; host operators' tokens only) | `eolent.identity.sign-in.group-roles.host-roles[<group>]=<role>` | `Identity:GroupRoles:HostRoles:<group>` = `<role>` |
| Longest life of a token with groups (1 to 60 seconds) | `eolent.identity.sign-in.group-roles.max-token-lifetime` | `Identity:GroupRoles:MaxTokenLifetime` |
| The claim's name (default `groups`) | `eolent.identity.sign-in.claims.groups` | `Identity:Claims:Groups` |

What to know before you turn it on:

- **Absent is not empty.** A token without the claim changes nothing; a token with an empty array takes every role that came from groups. Make sure your issuer sends the claim in every token while the mapping is on.
- **The newest token wins.** Only a token issued later than the one last applied changes the roles, so an older token that is still valid cannot give back a role a newer one took away. A removal takes effect within the 60-second life of the tokens.
- **A group of administrators makes administrators.** Mapping a group to `@administrator` makes everyone your company puts in that group an administrator of the tenant, without anyone in the application granting it. The removal from the group wins even over "the last administrator stays": the tenant can be left without an administrator, which is reported to host operators and repaired with the host operation that invites a tenant administrator.
- **Roles given by hand stay.** The mapping changes only the assignments it made itself. A role that does not exist in the tenant is skipped, never created; create the roles first.
- Roles changed this way are audited with a `system` actor that names the groups.

## 6. A permission service that decides (E)

When your permission service must stay the one place that decides, the application asks it instead of keeping its own grants. You give it one address with placeholders and a mapping from your service's resources and verbs to Eolent permissions. This mapping is not the one of section 5: that one turns groups into roles, this one turns your service's answers into permissions, and its `scope` says whether a row is for tenant users or for host operators:

| | Kotlin | .NET |
|---|---|---|
| The check, an absolute URL with `{issuer}`, `{subject}`, `{tenant}`, `{resource}` and `{verb}` | `eolent.identity.external-grants.check-uri` | `Identity:ExternalGrants:CheckUri` |
| Where the JSON answer says yes or no (a JSON Pointer, default `/allowed`) | `...allowed-pointer` | `Identity:ExternalGrants:AllowedPointer` |
| One row of the mapping | `...mapping[n].resource`, `.verb`, `.grants`, `.scope` (`tenant` or `host`) | `Identity:ExternalGrants:Mapping:n:Resource`, `:Verb`, `:Grants`, `:Scope` |
| How long an answer is kept (0 to 60 seconds) | `...cache-duration` | the authorization cache (`AuthorizationOptions.CacheDuration`) |

For each person the application asks one question per mapping row (at once, not one after the other) and holds the permissions of the rows your service allows.

- **Administrators stay the application's.** Who is a tenant administrator is still an assignment in the identity module (from groups, section 5, or by the host invitation), and an administrator still holds every permission of the installed modules.
- **An outage is a refusal to answer, not a pass.** When your service does not answer (an error, a timeout, an answer without a boolean at the pointer) and nothing fresh is cached, a request that needs a permission gets `503 Eolent.Unavailable`.
- **The role screens stop editing.** The operations that change roles, their grants or role assignments, and an invitation that names roles, answer `409 Eolent.ExternallyManaged`, so nobody edits data that decides nothing. Reading roles keeps working.
- **A removal takes effect within 60 seconds**, the bound of every permission change.
- The application checks the mapping at startup: an unknown permission, a host permission in a tenant row, a check address without `{subject}`, and a mapping without a check address stop it from starting.

## 7. Moving from one issuer to another

The identity module binds a person by the pair (issuer, subject). If you replace one issuer with another, for example your own proxy with an identity provider that issues JWTs itself, keep the issuer string the same. Otherwise nobody can sign in: a person whose token has the same verified address as a bound user is refused, and one without a verified address is refused or, with auto-provisioning, becomes a new user without roles. An implementation can move people at their first sign-in with a former issuer ([token contract](../spec/tokens.md) section 5b), and an administrator can reset one person's sign-in; until your implementation offers this, keep the issuer string.

## 8. Services that call the application, and why not a shared key (F)

A service that calls the application **for a person** uses either a token your identity provider issued for that person (passed on), or an **agent** principal acting for the user, which the specification limits to that user's permissions and audits as an agent.

A service that acts **as itself** signs in as a **host principal** with its own credentials from your identity provider (client credentials) and holds host roles.

Eolent does not accept one shared key together with a user id that the calling service chooses, and the planned auth gateway is not to accept it either. Such a key cannot prove that the person is there, one leaked key is every user at once, and it is the pattern behind real incidents. Give each service its own credentials instead.

## 9. Trying it without your company's services

- Both stacks' sample hosts sign tokens of a test identity provider with groups, so you can try section 5 without any external service.
- The hub's conformance suite has a small permission service (`conformance/permission-service`) that you can point the application at to try section 6: it answers the application's checks and you change its answers over HTTP. It has no authentication; use it on your own machine only.
- The React kit's end-to-end tests include a minimal test proxy (`e2e/test-proxy.ts` in `eolent-react`) that shows the same-origin arrangement of section 3.

## 10. Checking that the mapping matches

A mapping that matches nothing grants nothing and says nothing: a group that was renamed, a typo in a role name, a resource or verb that your permission service never allows. The application keeps a short record of what it has seen, so a host operator can check the mapping against the real tokens. It is the host operation `GET /api/v1/group-mapping` (`identityGroupMappingGet`), read only, and it needs the host permission `Identity.GroupMapping.Read` (the host administrator role of the reference implementations holds it; otherwise give it to an operator by a host role). The reference is [the permission contract](../spec/permissions.md) section 2, "Checking the mapping".

What it shows, for the last 90 days:

- **Each row of the mapping**: how many users hold the role from it now, and, for tenant rows only, how many active tenants lack a role of that name (the mapping skips it there). `lastSeenAt` is when a token last carried the group; a row without it saw no token with that group in the window, which for a group you expect people to have usually means a misspelled name.
- **Groups no row maps**: names that tokens carried and nothing maps, the most recent first (at most 200). A group you meant to map is usually here, spelled a little differently from the row.
- **Tokens without the groups claim**: how many arrived without the claim while the mapping is on, and when the last one did. Section 5's "absent is not empty" is why this number should stay at zero.
- **Rows of a permission service (section 6)**: for each row, how many times the service was asked and when it last allowed it. A row with no `lastAllowedAt` was not allowed in the window: look for a misspelled resource or verb, but remember that a grant that is rare, or older than the window, looks the same. The service answers yes or no to the application's questions only, so a name the service knows and no row asks about cannot show here; compare the mapping with your service's own list.

Things to know:

- **The numbers are lower bounds.** Recording happens in the background and writes at most once per name every five minutes per instance, so a count is never more than what was seen, and a time may be up to five minutes late. A first sighting shows within about a minute.
- **It records names and times only**, never a person, a tenant or a token. A group name can still be business information, so do not name groups after people.
- **Recording starts with the version that has the report**: `since` says when it began and does not move, so nothing earlier is in the report. Read it a few days after you start using it, not at once.
