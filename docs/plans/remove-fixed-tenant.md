# Plan: remove the fixed tenant

- **Status:** Proposed
- **Date:** 2026-12-14
- **Decides:** how step 4 of tenant resolution (the fixed tenant) leaves the contract, the conformance suite and both implementations, now that `single` mode exists in all of them.
- **Builds on:** [ADR 0017](../adr/0017-single-and-multi-tenant-deployments.md), which deprecated the fixed tenant and said it is removed from the contract once both implementations support `single`.

## Why now

`single` mode is complete in the hub contract, the conformance suite, eolent-dotnet (S1 to S5), eolent-kotlin (K-S0 to K-S5) and the web kit (eolent-react). The condition in ADR 0017 holds. Two ways to say "one tenant" confuse users and agents, and the fixed tenant keeps code, a conformance category and a stub flag alive for no new benefit.

## What goes away

| Where | What is removed |
| --- | --- |
| Hub `spec/tenancy.md` | Step 4 of resolution, the sentence about a deployment with a fixed tenant in the conformance list, and the "without a fixed tenant" qualifier in section 2. |
| Hub `spec/permissions.md`, `spec/audit.md`, `spec/tokens.md` | The mentions of "through a fixed tenant" (the switching permission, audited switches, the `tenant_id` claim rule). |
| Hub conformance | The category `tests/fixed-tenant.test.mjs`, its entry in the `CMD` line of `conformance/Dockerfile`, the fixture `example-fixed-tenant.json`, the `deployment.fixedTenant` property and its schema rule, the default and the single-mode refusal in `conformance/lib/config.mjs`, the `fixedTenant` conditions in `tests/tenancy.test.mjs`, the `fixed-tenant` entries in the `testFiles` list and the `suites` pattern of `selftest.mjs` together with its second run, the header comment of `selftest.mjs` (it counts skipped fixed-tenant tests in the first and third runs as well), and the `--fixed-tenant` flag, the `fixedTenant` parameter of `createStub` and the header comment in `stub/server.mjs`. After the change `git grep -niE "fixed.?tenant"` over the hub finds only the removal record in ADR 0017 and this plan; F3 runs that command and lists its output in the pull request. |
| Hub docs | The deprecation wording in ADR 0017 becomes a record that it was removed. `spec/README.md`: the fixed-tenant sentence in the version 0.1 entry. `spec/conformance/README.md`: the category row, the mention in the status line, the `fixedTenant` description in the fixtures paragraph, and the fixed-tenant sentence in the single-deployment paragraph. |
| eolent-dotnet | `TenancyOptions.FixedTenantId` and its internal field, the fixed-tenant branches of `TenantResolver`, the start-up check that refuses it in single, the `JobScheduler` fallback to it, the tests and docs that name it, the `fixedTenant` property in the fixtures. |
| eolent-kotlin | `eolent.tenancy.fixed-tenant-id`, `TenancyOptions.fixedTenantId`, `JobScheduler.fixedTenantId`, the `TenantSeeds` parameter, the `onlyTenantId` fallback, the start-up warning, the tests, `docs/configuration.md`, the fixtures and the `fixedTenant` line in `tools/cli/check-conformance.sh`. |

eolent-react and the Claude plugin do not mention the fixed tenant.

## Decisions

1. **Remove, do not keep a shim, but never ignore the option silently.** The stacks are pre-1.0 alpha. A deployment that still sets the option stops at start-up with an error naming `mode=single`, for one release; the error is then dropped too. Both stacks check the old key by name, because neither the property binder nor the options class would notice it once the field is gone: .NET reads the configuration key `FixedTenantId`; Kotlin reads `eolent.tenancy.fixed-tenant-id` from the Spring environment (Spring Boot ignores unknown keys when binding). Each has a test that sets the old key and expects the error.
2. **Fixtures drop the property before the hub does.** F1 and F2 remove `fixedTenant` from each stack's fixtures; the schema still allows it (default `false`) while they do. F3 then removes the property from the schema in one step, with the category, so no grace period is needed and nothing is left to remove later.
3. **The stacks go first, the hub last.** Their CI pins a hub commit, so nothing breaks while the hub still has the fixed tenant. The pinned hub reads the stack's fixtures in `conformance/lib/config.mjs`, where `deployment.fixedTenant` defaults to `false`, and its fixed-tenant category skips itself when the value is `false`, so a fixture without the property behaves exactly as one that says `false`. Once both stacks have dropped the option and the fixtures, the hub removes the category and the spec step, and the stacks then move the pin. The reverse order would fail the stacks' conformance run on a fixture field.
4. **One version rule.** The removal is a breaking change in the alpha line and is listed under "Removed" in each changelog, with the one-line migration: replace `FixedTenantId` (.NET configuration key) or `eolent.tenancy.fixed-tenant-id` (Kotlin property) with `mode=single` plus the built-in tenant id (`Eolent:Tenancy:BuiltInTenantId` in .NET, `eolent.tenancy.built-in-tenant-id` in Kotlin; see `docs/single-deployment.md` and `docs/configuration.md` of the stacks), or with `multi` and no fixed tenant if the deployment really has several tenants.

## Steps

| Step | Where | Content |
| --- | --- | --- |
| F1 | eolent-dotnet | Remove `FixedTenantId`, the resolver branches and the scheduler fallback. Add the start-up error for a configured `FixedTenantId`, with a test that sets the old key and expects the error. Drop `fixedTenant` from the sample fixtures and the tutorial. Update `AGENTS.md`, `docs/single-deployment.md`, the changelog. Tests: resolver, single mode, scheduler. |
| F2 | eolent-kotlin | Same for Kotlin: property, options, scheduler, seeds, and the start-up warning, which is replaced by a start-up error for a set `eolent.tenancy.fixed-tenant-id` (checked by name in the Spring environment, with a test that sets the old key and expects the error). Update `docs/configuration.md`, the fixtures, `tools/cli/check-conformance.sh`, the changelog. |
| F3 | hub | Remove the category, fixture, stub flag, schema property and self-test run; remove step 4 and the mentions in the spec; update ADR 0017 and the conformance README. The self-test counts change (the "fixed tenant" run goes). |
| F4 | eolent-dotnet, eolent-kotlin | Move the hub pin to the commit of F3: in eolent-dotnet `build/hub-ref.txt` and `HUB_REF` in `.github/workflows/ci.yml`; in eolent-kotlin `hub-ref.txt`. Check the conformance runs. |
| F5 | eolent-dotnet, eolent-kotlin | One release after F1 and F2: drop the start-up error for the old key, with its test and its changelog note. Nothing else is left to remove; the hub schema property went in F3. |

F1 and F2 run in parallel; F3 starts when both are merged; F4 when F3 is; F5 in the release after the one that carried F1 and F2, and it is the only later removal.

## Risks

- **A deployment still sets the option.** Covered by the start-up error (decision 1) and the changelog line. Both stacks' own sample and template configurations are checked in F1 and F2.
- **The scheduler used the fixed tenant for per-tenant jobs.** After removal, a `single` deployment uses the built-in tenant and a `multi` one the active-tenant list. Both are already tested; F1 and F2 keep those tests and delete only the fixed-tenant cases.
- **Seeds in Kotlin.** `TenantSeeds` takes the tenant list from the fixed tenant first. After removal it uses the built-in tenant in `single` and the active tenants otherwise; the single-mode seed test covers the first, an existing multi test the second.
- **A stack lags.** The hub does not remove anything until both stacks have merged F1 and F2 (decision 3).

## Out of scope

- Removing the `deployment.tenancy` fixture default or any single-mode behaviour.
- The change from `multi` to `single`, which stays unsupported.
