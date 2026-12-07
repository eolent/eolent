---
id: ADR-0022
rules:
  - id: ADR-0022-R1
    severity: error
    appliesTo: ['packages/**/src/**/*.ts', 'packages/**/src/**/*.tsx', 'src/**/*.cs', 'src/**/*.kt']
    text: An access token of the application must be sent only to the application's own API, or as the subject token of a token exchange at the token endpoint of the issuer that issued it, never to any other address.
  - id: ADR-0022-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: An operation must not call an outside address taken from its request, nor forward its caller's request body or headers to an outside service unchanged.
  - id: ADR-0022-R3
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A credential set at global scope or in the deployment's configuration, a stored connection of a person, or a token obtained by token exchange for a person must not be sent to an outside address that a tenant can set.
  - id: ADR-0022-R4
    severity: error
    appliesTo: ['packages/**/src/**/*.ts', 'packages/**/src/**/*.tsx', 'apps/**/src/**/*.ts', 'apps/**/src/**/*.tsx']
    text: Frontend code must not contain a credential for an outside service, except a key that the service issues for browsers, and must read such a key from a setting rather than from source code.
---

# ADR 0022: Calls to outside services

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Scheduled jobs, outgoing calls from the server and webhooks are decided in [ADR 0019](0019-background-jobs-and-the-scheduler.md), [ADR 0020](0020-secret-settings.md) and [ADR 0021](0021-webhooks-in-and-out.md). A screen of an application may still need an outside service at once, while a person works: suggest an address while it is typed, check a VAT number when a party is entered, show the person's documents from another system. It can call the service from the browser, or call an operation of its own module that calls the service from the server.

Today the browser holds the person's access token for the application ([token contract](../../spec/tokens.md)), and the generated web application's Content Security Policy allows connections only to its own origin and the identity provider. Nothing says which route a module takes, what credential each route may use, or where the application's access token may be sent. The token contract already says that a service calling the application for a person forwards a token issued for that person and that no credential lets a caller choose the user it acts as ([ADR 0016](0016-company-sign-in-and-permission-services.md), rule 6); this ADR applies the same rules to calls that go out.

## Decision

1. **Through the module's API by default.** A screen that needs an outside service calls an operation of its own module, and the server calls the service. The operation has its own permission, validation and audit, and the outside call follows the outgoing-call convention of each stack (timeouts, safe retries, a circuit breaker, traces).

2. **From the browser only in narrow cases.** A screen calls an outside service directly only when all of these hold: no secret is needed in the browser; the server does not trust the result (it is shown, or copied into a form the server validates like typed input); nothing about the call needs the audit log; and the service accepts calls from the application's origin. The credential is then either a key the service issues for browsers (restricted by origin at the service, read from an ordinary setting) or the person's own sign-in to that service. Each origin is allowed in the deployment's Content Security Policy by configuration, never with a wildcard.

3. **The application's access token stays with the application.** It is sent only to the application's own API, with one exception: as the subject token of an OAuth 2.0 token exchange ([RFC 8693](https://www.rfc-editor.org/rfc/rfc8693)) at the token endpoint of the issuer that issued it. The issuer is not another audience: it already holds what the token says. A call that needs the person's identity at another service uses a token issued for that service.

4. **Three server credentials.** The server authenticates to an outside service with (a) the application's own credential, a secret setting, when the service does not decide by person; (b) a token for that service obtained by token exchange, with the person as subject and the application as actor, when the identity provider supports it and the service decides by person; or (c) a stored connection per person, for a service that does not trust the application's identity provider. The application's own credential plus a user id it chooses is never used to act for a person. A stored connection is a row of the module that owns it, not a setting (the settings contract has no per-person secrets): the person sees and revokes it, and its refresh token is encrypted with the same key ring and kept out of API responses, logs, traces, events, audit entries and errors under the same rules as a secret setting ([settings contract](../../spec/settings.md) section 2).

5. **A credential goes only to an address that whoever could misuse it cannot change.** A credential set at global scope, or in the deployment's configuration, is sent only to an address that tenants cannot change. A person's credentials (a stored connection, or a token obtained by exchange for that person) are also sent only to an address that tenants cannot change, from the deployment's configuration or a global setting, since a tenant administrator who could set the address would receive the credentials of every person of the tenant. A tenant that sets an address uses only its own tenant credential with it. The address checks of ADR 0021 (decision 5) apply on top; they stop internal targets, not public hosts.

6. **No generic proxy.** There is no operation that forwards a request to an address or with a body chosen by its caller. Each use is its own operation that names what to look up, never where to call.

7. **Failures are the module's.** An outside service that cannot answer gives `503 Eolent.Unavailable` ([error format](../../spec/error-format.md)); a refusal by the service is mapped to the module's own error; the service's error body is never passed to the caller as it is.

## Consequences

- The [token contract](../../spec/tokens.md) gains a section on where a token is sent, and the [API conventions](../../spec/api-conventions.md) a section on calls to outside services.
- The web kit gets a client for outside services that has no access to the application's session, and its API client refuses to send the token to another origin.
- Token exchange is optional per deployment: a deployment whose identity provider does not support it has (a) and (c) only.
- An agent token (`principal_type` `agent`) keeps both the agent and the person in an exchanged token; an identity provider that cannot express that is not used for agents.
- These rules cannot be checked by the black-box conformance suite, which sees only the application's API; they are checked in each stack's tests and by the standards rules above.

## Alternatives considered

- **Browser calls whenever the service accepts them.** Rejected: secrets, permissions, audit and trusted results belong on the server, and a browser call bypasses all four.
- **Server calls only.** Rejected: address suggestions and file pickers are built for browsers and would gain only latency.
- **Send the application's token to services of the same company.** Rejected: a token valid at several services is stolen at the weakest of them.
- **One token with several audiences at sign-in.** Rejected for the same reason; token exchange gives each service its own token.
- **A proxy limited to a list of hosts.** Rejected: every listed host becomes reachable with the application's credentials, with no meaningful permission or audit per use.
