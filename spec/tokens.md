# Token contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract states what an access token carries, so that an identity provider, a company's own token issuer or a proxy in front of an application can produce tokens that every implementation accepts ([ADR 0016](../docs/adr/0016-company-sign-in-and-permission-services.md)). It builds on the [API conventions](api-conventions.md) (section 6: bearer tokens are the credential), the [tenancy contract](tenancy.md) and the [permission contract](permissions.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Scope

Implementations accept only bearer tokens. A deployment whose people sign in with a session cookie or another credential puts a proxy in front of the application that exchanges it for a token as described here.

The contract covers tokens issued outside the application. Tokens an implementation issues itself (for development, tests, or its own sign-in) follow the same claims, but their keys and lifetimes are the implementation's business. An application that signs its people in itself MAY use the identity module: it is then the issuer of their tokens, which MUST carry `iss`, `sub` (the account's id, never the id of a user, and never given to another account), `aud` and, for a person who has an e-mail address, `email` and `email_verified` (`true` only when the application verified that the person holds the address; a person without an address cannot accept an invitation by e-mail), and the identity module treats these people as those of any issuer (invitation by e-mail, binding of `iss` and `sub`). Which setups the tooling of a stack generates for this is the choice of that stack ([tooling](tooling/README.md)).

## 2. Format and verification

- A token is a JSON Web Token ([RFC 7519](https://www.rfc-editor.org/rfc/rfc7519)), signed with an asymmetric algorithm. The issuer publishes its keys as a JSON Web Key Set, found through OpenID Connect discovery or configured directly.
- An implementation verifies the signature, `exp`, `iss` (the configured issuer) and `aud` (the deployment's audience), and refuses a token that fails any of them with `401 Eolent.Unauthenticated`.

## 3. Claims

The names below are the defaults. An implementation MAY let a deployment rename the claims marked *renamable*, for an issuer that cannot write these names.

| Claim | Required | Renamable | Meaning |
|---|---|---|---|
| `iss` | yes | yes | The issuer. Together with `sub` it identifies the person; the identity module binds the pair to a principal |
| `sub` | yes | yes | The issuer's stable identifier of the person or service. It is the issuer's identifier, not an Eolent principal id, unless the issuer is the application itself |
| `aud` | yes | no | The deployment's audience |
| `exp` | yes | no | Expiry |
| `iat` | with `groups` | no | Issue time. Required in a token that has the `groups` claim: it orders tokens for assignments from groups (newest token wins, [permission contract](permissions.md) section 2) and bounds their lifetime (section 4). A token with `groups` and no `iat` is refused with `401` |
| `tenant_id` | for a tenant principal in a `multi` deployment | yes | The tenant a tenant principal belongs to ([tenancy contract](tenancy.md) section 2). In a `multi` deployment: always present for a tenant principal; absent for a host principal. In a `single` deployment ([tenancy contract](tenancy.md) section 2a) it MAY be absent, and a value other than the built-in tenant is refused with `401` |
| `principal_type` | no | no | `agent` for an agent acting for a user; absent or `user` otherwise |
| `on_behalf_of` | with `principal_type` `agent` | no | The user the agent acts for |
| `email` | no | yes | The person's e-mail address, used to accept an invitation |
| `email_verified` | no | yes | `true` when the issuer has verified `email`. An address that is not verified never accepts an invitation |
| `groups` | no | yes | An array of strings: the groups the person belongs to at the issuer, for assignments from groups ([permission contract](permissions.md) section 2) |

A claim that is present but malformed (a `tenant_id` that is not a UUID, a `principal_type` with another value, a `groups` claim that is not an array of strings) makes the token invalid: it is refused with `401`, never read as if the claim were absent.

Permissions are never carried in a token. Groups are an input to role assignments, and MAY also fill a person's departments ([record access contract](record-access.md) section 7); the server evaluates permissions for each request.

## 4. Groups and lifetime

- **Absent is not empty.** A token that has the `groups` claim says which groups the person is in, and an empty array means "in no group". A token without the claim says nothing about groups: it MUST NOT cause any assignment to be removed. So in a deployment that uses assignments from groups, the issuer MUST put the `groups` claim (empty when the person is in no group) into every token of a person whose groups it maps; otherwise a removal would never reach the application.
- **Lifetime.** A change of group membership reaches the application only with the next token. The permission contract requires a change of what a person holds to take effect within 60 seconds, so in a deployment that uses assignments from groups the issuer MUST issue tokens that live 60 seconds or less. A deployment whose issuer cannot do this MUST NOT use assignments from groups. An implementation MAY refuse, with `401`, a token whose `exp` is more than 60 seconds after its `iat` while assignments from groups are on.
- **A proxy that cannot read the groups** of a session MUST NOT issue a token with an empty `groups` claim, nor, while the deployment uses assignments from groups, one without the claim: it issues no token, and the request fails, for example with `503`.

## 5. Service-to-service calls

A service that calls the application for a person forwards a token issued for that person, or uses an agent token (`principal_type` `agent`, `on_behalf_of` the user). A service that acts as itself uses a token of a host principal, or, in a `single` deployment, which has no host principals, a token of its own principal of the built-in tenant. There is no credential that lets a caller choose the user it acts as.

## 5a. Where a token is sent

An access token of the application is sent only to the application's own API. The one exception is a token exchange ([RFC 8693](https://www.rfc-editor.org/rfc/rfc8693)): the application MAY present a person's token as the `subject_token` at the token endpoint of the issuer that issued it (its `iss`, from the deployment's configuration, never from a setting a tenant can change), authenticating with its own client credential, to obtain a token for another service with the person as subject and the application as actor. A frontend, a backend or a proxy MUST NOT send the token to any other address, also not to a service of the same company that trusts the same issuer: a service that needs the person's identity gets a token issued for that service ([ADR 0022](../docs/adr/0022-calls-to-outside-services.md)).

## 5b. A former issuer

When a deployment changes its issuer, an implementation MAY let people keep their user, roles and history ([ADR 0037](../docs/adr/0037-former-issuer-and-sign-in-reset.md), [plan](../docs/plans/change-of-issuer.md)). The deployment's configuration, never an API or a tenant's setting, names the former issuer (the exact `iss` string), an end date and the addresses of administrators. A user of the tenant is moved to the token's issuer and subject only when **all** of these hold:

1. no user of the tenant is bound to the token's issuer and subject;
2. the token has an address that its issuer marks as verified (`email_verified`), and it is this user's address;
3. the user is active and bound to exactly the former issuer;
4. the time is before the end date;
5. if the user holds the tenant administrator role, the address is in the list of administrators.

Addresses are compared without surrounding spaces and in lower case, otherwise exactly; issuer and subject exactly, character by character. Moving replaces issuer and subject in one transaction, keeps the id, status, roles and name, audits the move (one entry or more, with one trace id) and publishes `identity.user.moved`. An implementation that offers this MUST refuse to start when the end date is more than 90 days ahead, when only one of issuer and end date is set, or when the former issuer is the configured one. After the end date the rule is off. Roles from groups are reconciled after the sign-in has found or moved the user, so condition 5 looks at the roles the user had before this token. A person the rule cannot move is reset by an administrator ([permission contract](permissions.md) section 2).

The conformance suite runs against one issuer and does not check this section; both implementations test it themselves.

## 6. Conformance

The conformance suite checks, against a running backend, that:

- a token with a wrong signature, a wrong issuer, a wrong audience or a past expiry is refused with `401 Eolent.Unauthenticated`
- a token with a present but malformed `tenant_id` or `principal_type` is refused with `401`
- in a `single` deployment, a token without `tenant_id` is accepted and a token whose `tenant_id` is not the built-in tenant is refused with `401` on an operation that needs a caller (on one that needs no authentication that tenant check is skipped, see [tenancy](tenancy.md) section 2a)
- a request that sends a credential only as a cookie or another header, with no bearer token, is treated as unauthenticated
