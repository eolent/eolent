# ADR 0016: Company sign-in and permission services

- **Status:** Proposed
- **Date:** 2026-12-04

## Context

Many companies that would build internal applications on Eolent already run their own services for who may sign in and what each person may do. A common shape has two parts:

- a **session service**, which signs people in and keeps a session: a cookie in the browser, an opaque session token for other callers, and an endpoint that says whose session it is;
- a **permission service**, which stores who may do what (groups, resources, verbs such as view and edit) and answers whether a person may do something.

The specification already allows any identity provider that issues bearer tokens ([API conventions](../../spec/api-conventions.md) section 6), and ADR 0005 says a deployment can plug in a different identity provider without changes to modules. It does not say:

- what a token must contain, so that a company's own issuer or proxy can produce one. The implementations read the same claims with the same defaults, but this is written down nowhere;
- whether a company's groups may decide a person's roles, and what happens when a group membership ends;
- whether the company's permission service, rather than the identity module's grants, may decide what a person holds.

A third pattern also exists in such companies: services that call each other with a shared key plus a user id that the calling service chooses. One leaked key then acts as every user, and the receiving service cannot tell whether the person is present at all.

## Decision

1. **Bearer tokens are the only credential.** Implementations accept only bearer tokens. They do not accept session cookies, opaque session tokens or other headers. A deployment whose people sign in with something else puts a proxy in front of the application that exchanges the session for a token. The proxy can be the company's own, or any product that follows the token contract; this keeps cookie handling, CSRF protection and session checks out of every implementation.
2. **A token contract.** The [token contract](../../spec/tokens.md) states the claims a token carries and their default names, the optional groups claim, and the lifetime that the 60-second rule of the [permission contract](../../spec/permissions.md) requires when groups decide roles: tokens that carry groups for that purpose live 60 seconds or less, or the deployment does not use assignments from groups. It is written so that an identity provider, a company's proxy or a commercial product can all produce valid tokens.
3. **Assignments from groups.** An implementation MAY let a deployment map the groups of the token's groups claim to roles. Such *external* assignments are reconciled with the claim whenever a token's groups differ from the last reconciled set, not only at the first sign-in, and are a system change: exempt from the grantor rule ([ADR 0011](0011-grants-within-the-callers-permissions.md)) like a seed, and audited with a `system` actor. Mapping a group to an administrator role makes everyone the company puts in that group an administrator, without anyone in the application granting it; the deployment decides that when it writes the mapping. A token *without* the claim never removes an assignment; a token with an empty claim does. Only a token issued later than the one last reconciled changes the assignments (its `iat` orders them, and the same `iat` does not count as later). Host roles come only from the tokens of host principals and tenant roles only from the tokens of tenant principals, so a tenant sign-in can never give a host role. Agents are never given roles from groups. Assignments made by hand are never touched.
4. **A group removal wins over the last-administrator rule.** The rule that the last administrator of a tenant cannot be removed protects a tenant from being locked out through the API. A removal from a company group is the company's own decision about a person, so the administrator assignment made from that group MUST be removed, even when it is the tenant's last administrator. An administrator assignment the same person was given by hand is not touched, and the person keeps the role through it, because someone in the application decided it. A tenant left without an administrator this way is reported to host operators and repaired with the existing host operation that invites a tenant administrator, which makes an assignment by hand.
5. **Grants from an external source.** A deployment MAY take what principals hold from an external source instead of the identity module's grants. The source supplies ordinary grants only: who is an administrator stays an assignment of the identity module (from groups, by the host operation that invites a tenant administrator, or from the bootstrap setting for the first host principal), and the administrators' permissions are still computed from the installed modules. Every other rule of the permission contract holds unchanged (exact names, host permissions only for host principals, the agent intersection, the 60-second bound). When the source cannot answer and nothing fresh is cached, a request that needs a permission fails with `503 Eolent.Unavailable`, never passes. The identity module's operations that change roles, grants or role assignments answer `409 Eolent.ExternallyManaged` (after the usual `401` and `403` checks, before the grantor check), and so does an invitation of a user that names roles, so that nobody edits data that decides nothing; the host operation that invites a tenant administrator is the exception and stays the one way to add an administrator by hand.
6. **No shared keys with a chosen user.** A service that calls an Eolent application for a person forwards a token issued for that person, or acts as an agent for the user (`principal_type` `agent`, `on_behalf_of`). A service that acts as itself uses a host principal with its own token. The specification defines no credential that lets a caller name the user it acts as.

## Consequences

- Until this ADR is accepted, the rules it adds to the specification (the token contract, assignments from groups, grants from an external source, `Eolent.ExternallyManaged`) are proposals in the draft, not requirements an implementation is measured against.
- The authentication rules of the API conventions and the tenancy contract do not change: the tenant still comes from the token.
- The permission contract gains two optional mechanisms, external assignments and an external grant source, and one exception to the last-administrator rule. The error format gains `Eolent.ExternallyManaged`.
- The conformance suite gains a tokens category, which every implementation runs, and two optional categories, assignments from groups and external grants, claimed per implementation, like the other optional capabilities.
- A company with opaque sessions needs a proxy. That is extra work for the company, or a product it acquires. Eolentis Labs may offer one as an enterprise extra under [ADR 0003](0003-free-and-commercial-boundary.md); the token contract is public so that any proxy, including one a company writes, works the same.
- Group mapping is part of the identity module and stays open source. Synchronising accounts from a directory before anyone signs in is not part of this decision.

## Alternatives considered

- **Accept session credentials in the implementations**, with a request-aware authentication port, cookie CSRF checks and a session introspection adapter in each implementation. Rejected: every implementation would carry cookie and CSRF handling and a dependency on a session service at every request, and the same work can be done once in a proxy.
- **Keep the last-administrator rule for group removals** (the removed person keeps the role until someone fixes it). Rejected: a person the company has removed would keep administrator rights for as long as nobody notices.
- **Let the external grant source also decide who is an administrator.** Rejected: two mechanisms could give the same role, and the specification could not say which one wins.
