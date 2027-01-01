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

### Step by step: a session service that can sign a token

Many session services keep an opaque session in a cookie and can, when asked "whose session is this?", also return a signed token made from a template. That is enough:

1. **Give the service a template and a signing key** (asymmetric, such as RS256 or ES256) and publish the key set at an address the application can reach.
2. **Write the claims of the template:** `iss`, `aud`, `sub` (the service's id of the person, never the address), `exp` one minute ahead, `iat`, and `email` with `email_verified`. Take `email_verified` from what the service knows. Never write a constant `true`: an invitation is bound by a verified address, so a wrong `true` lets a person take over somebody else's invitation.
3. **Let the proxy do the exchange.** For each request to `/api/`, it sends the session cookie to the session service, takes the token from the answer and puts it into `Authorization: Bearer`. It removes an `Authorization` header that came from the browser, and it does not pass the cookie on. When there is no session it answers `401`; the web project then sends the person to the login page.
4. **Protect the cookie in the proxy** (above): this is where protection against forged requests belongs, because behind the proxy there is no cookie.
5. **Configure the application** as in section 2 and create the web project with `--auth proxy`. When the service has no discovery document, give the key set's address: `eolent.jwt.jwk-set-uri` in Kotlin; in .NET there is no setting for it, so the host's `Program.cs` sets it in the options of the JWT bearer.
6. **Try it:** an invited person signs in and is bound; a person with an unverified address is refused; after signing out, the next request through the proxy is `401` (a token that was already handed out stays valid until it expires, a minute at most).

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

### Step by step: a permission service with resources and relations

A permission service usually answers "may this person do this verb on this resource?". What it calls a resource can be a kind of thing (`invoices`) or one object (`invoice 4711`). The application asks about **kinds only**, because an Eolent permission holds for the whole tenant.

1. **List the permissions the application has** (each module's manifest, or the role screen) and write beside each one the resource and the verb of your service that should give it. One row may give several permissions, and an unused permission needs no row: nobody but an administrator then holds it.
2. **Give the application a check it can call:** a `GET` that answers `200` with a JSON object for yes **and** for no, which holds a boolean at the pointer you configure: `{"allowed": true}` or `{"allowed": false}` for the default `/allowed`. A bare `true` or `false` as the whole body is not found by that pointer and counts as no answer. This is where most services need a few lines in between:
   - a service that says no with `403` or `404` would look like an outage, because both implementations take only a success status as an answer, and the person would get `503` instead of `403`;
   - a service that takes only a `POST`, or needs a credential, cannot be called directly: the application sends a plain `GET` without one. Put a small adapter in front that holds the credential, and let only the application reach it.
3. **Write the mapping** (.NET; the Kotlin keys are in the table):

   ```json
   {
     "Identity": {
       "ExternalGrants": {
         "CheckUri": "https://permissions.internal.example/check?subject={subject}&resource={resource}&verb={verb}",
         "AllowedPointer": "/allowed",
         "Mapping": [
           { "Resource": "users", "Verb": "view", "Grants": ["Identity.Users.Read"], "Scope": "tenant" },
           { "Resource": "users", "Verb": "manage", "Grants": ["Identity.Users.Read", "Identity.Users.Invite"], "Scope": "tenant" }
         ]
       }
     }
   }
   ```

4. **Make sure the subject is the one your service knows.** `{subject}` is the `sub` of the person's token. If the permission service knows people by another id, the adapter translates it.
5. **Start it and read the report of section 10** a few days after people have begun to work with it, not at once: a row that was never allowed is usually a misspelled name.
6. **Try the three cases:** a permission given in your service works, one taken away stops within 60 seconds, and with the service stopped the answer is `503`, not access.

**What this does not cover.** A rule about single objects ("Jane may open this one project") cannot be mapped. Two things in Eolent come close: [own records](../spec/record-access.md), where people see only their own rows or those of their department, and a check that you write yourself in the use case. If most of your rules are about single objects, keep that part of the application where it is.

## 7. Moving from one issuer to another

The identity module binds a person by the pair (issuer, subject). If you replace one issuer with another, for example your own proxy with an identity provider that issues JWTs itself, the new tokens carry other pairs, and nobody can sign in: a person whose token has the same verified address as a bound user is refused, and one without a verified address is refused or, with auto-provisioning, becomes a new user without roles. Administrators are refused as well.

Both implementations (from `0.2.0-alpha.13`) can move people at their first sign-in at the new issuer, by the verified address they had before, and an administrator can reset one person's sign-in. The rule is described in the [token contract](../spec/tokens.md) section 5b and decided in [ADR 0037](adr/0037-former-issuer-and-sign-in-reset.md); this section is the procedure. If you can, **keeping the issuer string** is still the simplest move: for a proxy that is replaced and keeps its subjects nothing changes and nothing needs to be done.

**What the rule does.** A person bound to the former issuer is moved to the new issuer and subject when all five conditions hold: no user of the tenant is bound to the token's issuer and subject yet; the token's address is verified and is this user's; the user is active and bound to exactly the former issuer; the time is before the end date; and, if the user holds the tenant administrator role, the address is on the list of administrators you give. The id, the roles and the name stay. The rule is configuration only, the end date is at most 90 days ahead, and host operators are not moved.

| | `.NET` | Kotlin |
| --- | --- | --- |
| Former issuer, exactly the `iss` string people are bound to | `Identity:FormerIssuer:Issuer` | `eolent.identity.sign-in.former-issuer.issuer` |
| End date | `Identity:FormerIssuer:Until` | `eolent.identity.sign-in.former-issuer.until` |
| Addresses of the administrators who may move | `Identity:FormerIssuer:Administrators` | `eolent.identity.sign-in.former-issuer.administrators[n]` |

**The steps.**

1. Go through **all** active users and disable everybody who has left, not only those somebody remembers; the last sign-in time (`lastSeenAt`, a column of the users list) helps to find them. The rule cannot know that a person has left, and their address may belong to somebody else now.
2. Check on a test deployment that the new issuer's tokens carry a verified address (`email_verified`). A provider that does not say so cannot be used with this rule; every person would need a reset with a new address (below).
3. In a `multi` deployment, create the new host operators first (they are not moved), and check that the new issuer writes `tenant_id`.
4. Change issuer, audience, the web project's sign-in settings, the group mapping and the former issuer (with its end date and the administrators) together, and restart.
5. A listed administrator signs in first and looks at the users. The users list shows who is still _awaiting a move_ (`awaitingMove`, also as the filter `filter[awaitingMove]=true`) while the rule is on.
6. Reset those who cannot move, for example because their address differs at the new issuer. Remove the setting when nobody **active** is waiting. A disabled user who has left stays waiting for as long as the setting is on, and that is expected; the marker and the filter exist only while the rule is on, so take the list of disabled users before you remove the setting if you want one. Afterwards they stay bound to the former issuer, which no longer signs in, and one who is enabled later needs a reset.

**When somebody is refused.** The answer is a plain `401` that says nothing about the reason. The host logs one line for each refused sign-in with a reason code (for example that the user is disabled, that the address is not verified, or which condition of the former-issuer rule failed), with the issuer, the tenant and the user id where there is one, and no address, subject or name. The reasons are listed for operators in the .NET repository (`docs/sign-in-problems.md`) and in the Kotlin repository (`docs/configuration.md`, "Why a sign-in was refused"); the codes are close but not identical on the two stacks.

**The reset of one person** (`POST /api/v1/users/{userId}/actions/reset-sign-in`, permission `Identity.Users.ResetSignIn`, the _Reset sign-in_ button on the users screen). It takes the person's issuer and subject away and invites them again; the person keeps the id and the roles they already hold (the invitation names none), and accepts by a verified address as anybody does. Giving a new address needs the permission `Identity.Users.ResetSignIn.NewAddress`, which the tenant administrator holds and no other role holds until you grant it, and **whoever controls that address can then sign in as that person**, so give an address only to the person it belongs to. A reset is refused for oneself, for a disabled user (enable them first), for the last active administrator and for an address another user has (all `409`), and for a caller who does not hold the permissions of the person's roles (`403`). Grant the new-address permission to another role only knowing that a holder who also holds the permissions of a person's roles can take that person over.

**Going back.** Set the old issuer again and name the new one as the former. Who has not moved signs in as before; who has moved, moves back by the same rule. A person who was reset is the exception: a reset is not undone by a token of the old issuer, so an administrator resets them once more.

**Not covered here.** Two issuers accepted at the same time, linking several accounts to one user, importing a list of old and new subjects, and moving people between tenants. A provider that does not send a verified address needs a reset for every person. Entra is not confirmed to send a verified-address claim yet; check that first (step 2) before you plan a move to or from it.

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
