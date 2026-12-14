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
| Hub conformance | The category `fixed-tenant.test.mjs`, the fixture `example-fixed-tenant.json`, the `deployment.fixedTenant` property and its schema rule, the stub flag `--fixed-tenant`, the second self-test run, and the `fixedTenant` conditions in `tenancy.test.mjs`. |
| Hub docs | The deprecation wording in ADR 0017 becomes a record that it was removed; `spec/conformance/README.md` loses the row. |
| eolent-dotnet | `TenancyOptions.FixedTenantId` and its internal field, the fixed-tenant branches of `TenantResolver`, the start-up check that refuses it in single, the `JobScheduler` fallback to it, the tests and docs that name it, the `fixedTenant` property in the fixtures. |
| eolent-kotlin | `eolent.tenancy.fixed-tenant-id`, `TenancyOptions.fixedTenantId`, `JobScheduler.fixedTenantId`, the `TenantSeeds` parameter, the `onlyTenantId` fallback, the start-up warning, the tests, `docs/configuration.md`, the fixtures and the `fixedTenant` line in `tools/cli/check-conformance.sh`. |

eolent-react and the Claude plugin do not mention the fixed tenant.

## Decisions

1. **Remove, do not keep a shim.** The stacks are pre-1.0 alpha. A deployment that sets the option stops with a clear start-up error naming `mode=single`, for one release; the error is then dropped too. (In .NET the property is removed and a configuration key `FixedTenantId` is checked by name; in Kotlin an unknown property is already visible to Spring.) A silent ignore is not allowed: it would turn a one-tenant deployment into a multi one without a word.
2. **Fixtures stay readable.** The conformance schema keeps accepting `deployment.fixedTenant: false` for one release and refuses `true`, so a stack can drop the property on its own schedule. The property is then removed from the schema in the same change that removes the refusal.
3. **The stacks go first, the hub last.** Their CI pins a hub commit, so nothing breaks while the hub still has the fixed tenant. Once both stacks have dropped the option and the fixtures, the hub removes the category and the spec step, and the stacks then move the pin. The reverse order would fail the stacks' conformance run on a fixture field.
4. **One version rule.** The removal is a breaking change in the alpha line and is listed under "Removed" in each changelog, with the one-line migration (`mode=single` plus the built-in tenant id).

## Steps

| Step | Where | Content |
| --- | --- | --- |
| F1 | eolent-dotnet | Remove `FixedTenantId`, the resolver branches and the scheduler fallback. Add the start-up error for a configured `FixedTenantId`. Drop `fixedTenant` from the sample fixtures and the tutorial. Update `AGENTS.md`, `docs/single-deployment.md`, the changelog. Tests: resolver, single mode, scheduler. |
| F2 | eolent-kotlin | Same for Kotlin: property, options, scheduler, seeds, warning. Update `docs/configuration.md`, the fixtures, `tools/cli/check-conformance.sh`, the changelog. |
| F3 | hub | Remove the category, fixture, stub flag, schema property and self-test run; remove step 4 and the mentions in the spec; update ADR 0017 and the conformance README. The self-test counts change (the "fixed tenant" run goes). |
| F4 | eolent-dotnet, eolent-kotlin | Move the hub pin (`build/hub-ref.txt` and `HUB_REF` in `ci.yml`; `hub-ref.txt`) to the commit of F3. Check the conformance runs. |

F1 and F2 run in parallel; F3 starts when both are merged; F4 when F3 is.

## Risks

- **A deployment still sets the option.** Covered by the start-up error (decision 1) and the changelog line. Both stacks' own sample and template configurations are checked in F1 and F2.
- **The scheduler used the fixed tenant for per-tenant jobs.** After removal, a `single` deployment uses the built-in tenant and a `multi` one the active-tenant list. Both are already tested; F1 and F2 keep those tests and delete only the fixed-tenant cases.
- **Seeds in Kotlin.** `TenantSeeds` takes the tenant list from the fixed tenant first. After removal it uses the built-in tenant in `single` and the active tenants otherwise; the single-mode seed test covers the first, an existing multi test the second.
- **A stack lags.** The hub does not remove anything until both stacks have merged F1 and F2 (decision 3).

## Out of scope

- Removing the `deployment.tenancy` fixture default or any single-mode behaviour.
- The change from `multi` to `single`, which stays unsupported.
