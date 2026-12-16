# Plan: the kernel authenticates outgoing calls

- **Status:** Done: built in eolent-dotnet (#325) and eolent-kotlin (#158, #159), released in 0.2.0-alpha.11 (2026-12-16)
- **Date:** 2026-12-16
- **Decides:** how a typed client of an outside service sends its credentials and the other headers every call needs, so that this is a feature of the kernel (`Eolent.Kernel.Http` in .NET, `eolent-kernel-http` in Kotlin) and not code that each application writes or a command generates.
- **Builds on:** [ADR 0020](../adr/0020-secret-settings.md) (credentials are secret settings), [ADR 0025](../adr/0025-private-networks-for-outgoing-calls.md) (outgoing addresses), the tool contract [`spec/tooling/tools.v1.json`](../../spec/tooling/tools.v1.json) (`add_client`).

## Why now

An application built on Eolent as a client of a public booking API (an [OCTO](https://docs.ventrata.com/) supplier) needs `Authorization: Bearer <key>` on every call, and a fixed `Octo-Capabilities` header. Today:

1. **The kernel does not authenticate.** The options of a typed client (`EolentHttpClientOptions`, `OutgoingCallOptions`) cover the base address, timeouts, retries, the circuit breaker and the address check, but no credential.
2. **The command writes it into the client.** `eolent client add --auth key` generates a client that reads the secret setting and adds its value as a header, in the application's code. It can only send the raw value: a scheme such as `Bearer` (the most common one) cannot be expressed, so the agent or the developer edits the generated line by hand.
3. **Every application repeats it.** Each client that needs a credential, or a header the service requires on each call, carries its own copy of the same lines, with its own chance to log the value or send it to a host it should not reach.

Authentication of outgoing calls is a cross-cutting rule like the timeouts are, so it belongs where the timeouts are.

## Decisions

1. **The client's options name how it authenticates.** One option, `Authentication` (.NET) / `authentication` (Kotlin), with these kinds:
   - `None` (the default).
   - `ApiKeyHeader(header, setting)`: the value of the secret setting `setting` as it is, in the header `header` (the current behaviour of `--auth key`; `X-Api-Key` by default).
   - `Bearer(setting)`: `Authorization: Bearer <value of setting>`.
   - `Basic(userSetting, passwordSetting)`: `Authorization: Basic base64(user:password)`; the user may be a plain setting, the password is a secret setting.
   The kernel reads the settings for every request, in the tenant context of the call (the same rule as `BaseAddressSetting`), so an operator changes a credential without a restart, and a tenant's own credential is used for that tenant's calls.
2. **Headers every call needs are options too.** `Headers` (fixed name and value, set in code; never a secret) and `HeaderSettings` (name and the name of a setting, plain or secret, read per request). An OCTO client sets `Octo-Capabilities` this way. **One precedence rule for everything the option adds** (`Authentication`, `Headers`, `HeaderSettings`, on both stacks): a header that the request already carries wins, and the kernel adds nothing under that name, so a request never carries two values and an application that sets `Authorization` itself (decision 7) keeps working unchanged. The kernel then also skips reading the setting, so a missing setting does not fail a request that brings its own value.
3. **A missing credential stops the call before it is sent.** When a setting that `Authentication` or `HeaderSettings` names has no value, no request leaves the process: .NET throws `OutgoingCredentialMissingException`, Kotlin answers `503 Eolent.Unavailable`, as it does for a call that cannot be answered. The message and the log line name the setting, never a value.
4. **Credentials go only to the client's own origin.** The kernel adds `Authentication` and secret `HeaderSettings` only to a request whose origin (scheme, host and port) is the origin of the client's base address as read for that request, and outside Development only over `https`. A request to any other origin goes without them, and a warning is logged once per client; a credential-bearing request over `http` outside Development is refused before it is sent. Redirects are already never followed (docs of both stacks), so a credential cannot follow one.
5. **Values are never written anywhere.** The existing rule (no header and no body in a log line) stays; in addition the credential headers are marked sensitive for the stack's HTTP diagnostics (.NET: the header names are redacted in `HttpClient` logging if a host turns it on; Kotlin: the same for Apache HttpClient's wire log), exceptions never include a value, and the tests check a log at the most detailed level for the value.
6. **The command and the tool configure it, the generated code does not send it.** `eolent client add --auth none|key|bearer|basic` (`--header` stays for `key`) declares the settings (`<Module>.<Service>.ApiKey`, or `.User` and `.Password` for `basic`) and sets the option in the registration; the generated client no longer touches the header. The tool `add_client` takes the same values in `auth` (contract change in `spec/tooling/tools.v1.json`, additive: `key` keeps its meaning).
7. **Applications made earlier keep working.** A client that adds its own header still works; the stacks' `docs/integrations.md` shows the one-line move to the option, and the release notes say so. Nothing is removed.
8. **Out of scope, named for later:** OAuth 2 client credentials (a token fetched and cached by the kernel, refreshed before it expires), request signing (HMAC of the body), mutual TLS. They fit the same option when a service needs them; this plan does not build them.

## Steps

| Step | Repository | What | Done when |
| --- | --- | --- | --- |
| A1 | hub | This plan. | Merged. |
| A1b | hub | `spec/tooling/tools.v1.json`: the new `auth` values of `add_client`, merged together with A2 so the stacks' tool-list checks never disagree with the hub. | Merged with A2. |
| A2 | eolent-dotnet | `EolentHttpClientOptions.Authentication`, `Headers`, `HeaderSettings`; the handler that applies them (decisions 1 to 5); `eolent client add` and `add_client` (decision 6); `docs/integrations.md` section 1 and 2; CHANGELOG. | Tests below pass; the generated client of `--auth bearer` builds and its own test passes. |
| A3 | eolent-kotlin | The same on `OutgoingCallOptions` and `EolentHttpClients`, the CLI template and the MCP tool, docs and CHANGELOG. | The same tests in Kotlin. |
| A4 | all | Released with the next Eolent version (ADR 0024, one version); the release is David's decision. | Published. |

Tests of A2 and A3, each against a local stub server:

- each kind sends the expected header, with the value read for the request's tenant (two tenants, two keys);
- a changed setting is used by the next call without a restart;
- a missing setting sends nothing and fails with the setting's name in the message, and the value of another setting is not in it;
- a request to another origin (another host, scheme or port) gets no credential and no secret header; a credential over `http` outside Development is refused;
- a request that sets `Authorization` (or a configured header) itself keeps its value, gets no second one, and does not read the setting;
- `Headers` and `HeaderSettings` are sent, and a header set on the request wins;
- the value is in no log line at the most detailed level, and in no exception message;
- `client add --auth bearer` (and `basic`) generates a registration with the option and a client without the header line; the generated test passes.

## Risks

- **A tenant-scoped credential read on a host job.** A job with no tenant reads the host value of the setting; a client whose credential is per tenant runs in a per-tenant job. The docs say so; the missing-credential error makes the mistake visible.
- **Two ways during the change.** Until applications move, some clients set the header themselves. Decision 7 keeps them working: by the rule of decision 2, a header the client sets itself wins over the option, so setting the option on such a client changes nothing until the client's own line is removed.
- **Kotlin and .NET drift.** The test list above is the same for both, and A3 follows A2 closely.
