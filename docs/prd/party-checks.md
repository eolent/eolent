# PRD: Party checks

- **Module:** `party-checks`
- **Status:** Draft
- **ERD:** [Party checks](../erd/party-checks.md)
- **Code:** `eolent-party-checks-dotnet`, `eolent-party-checks-kotlin` and `eolent-party-checks-react` (add-on repositories, [ADR 0013](../adr/0013-add-on-modules.md)); catalog entry in [modules/catalog.json](../../modules/catalog.json) when released
- **Date:** 2026-12-10
- **Depends on:** the [Parties](parties.md) add-on (an extension module of it; it reads parties through the Parties Contracts and listens to the Parties events), background jobs ([spec/jobs.md](../../spec/jobs.md)), settings and the outgoing call convention.
- **Used by:** sales invoicing may later warn before issuing to a company whose VAT number is invalid (not in version 1).

## 1. Purpose

Before a company is invoiced or paid, its VAT number and its registration should be real. Party checks asks the official registers about the numbers a company in [Parties](parties.md) carries, keeps what they answered, and tells people when something that was valid is no longer so. It never stands in the way of working with a company.

## 2. Users

| Who | What they do |
|---|---|
| Office and accounting staff | See the last check on a company and start one by hand |
| The tenant administrator | Chooses the registers and the re-check rhythm |
| Other modules | React to the invalidation event |

## 3. Concepts

- **Company.** The `Company` of the Parties module; only a company has a VAT and a registration number. People are not checked.
- **Provider.** A register behind one interface. Version 1: `vies` (the EU VAT number check) and `ares` (the Czech business register).
- **Check.** One question to one provider about one number of one company, with its **result**: `valid`, `invalid` or `unavailable` (the register could not answer).

## 4. Requirements

### When a check runs

- **W1.** Creating a company with a tax or registration number, and changing either number (a number that differs from the `number` of the newest check of that company and provider, so an event that changed neither queues nothing), **queues** a check for each provider that applies and that the tenant has switched on (S1), after the company is saved.
- **W2.** `vies` applies to a company with a tax number whose VAT prefix (or, without one, its `country`, translated) is an EU member state code **as VIES uses it** (`EL` for Greece, not the ISO code `GR`); `ares` applies to a Czech registration number.
- **W3.** A company can be checked on demand by a person with the permission (*Check now*).
- **W4.** A job (`PartyChecks.Retry`, `perTenant`, hourly) checks again every company whose last result is `unavailable`, with the provider's backoff, skipping companies that are deactivated or erased (R5).
- **W5.** A job (`PartyChecks.Recheck`, `perTenant`, daily) re-checks companies whose last `valid` or `invalid` result is older than `PartyChecks.Recheck.Days`, **only when `PartyChecks.Recheck.Enabled` is on** (default off, see [open questions](#10-open-questions)), skipping companies that are deactivated or erased (R5).

### Results

- **R1.** Every check stores the company, the provider, the number checked, the time, the result and, when the register gives them, the name and address it returned.
- **R2.** The company screen shows the last result per provider with its time and the register's name and address.
- **R3.** A user can list the checks of the tenant with a filter on the result.
- **R4.** A change from `valid` to `invalid` for a company, provider and number publishes `party-checks.check.invalidated` **once**. `unavailable` results are not a change: they publish nothing and are looked past, so `valid`, `unavailable`, `invalid` publishes the event.
- **R5.** No check of a company that is erased or deactivated is started, by an event, a person or a job: before any call the module reads the company's state through the Parties Contracts. Erasing a company removes the checked number, the register's name and address and the error text from its checks.

### Never blocking

- **N1.** An outage, timeout, rate limit or malformed answer of a register is stored as `unavailable` and **never fails** creating or changing a company; the retry job tries again.
- **N2.** The check runs outside the request that saved the company, and nothing it does is thrown back into Parties.
- **N3.** Registers are called with timeouts, retries of safe calls only and a circuit breaker per register (the outgoing call convention). What the register **answers** is a result, not a failure: ARES's `404` for an unknown IČO is `invalid`, like VIES's `isValid` false, and a VIES `userError` that rejects the input itself (such as `INVALID_INPUT`) is `invalid` too, so the retry job does not ask again. `unavailable` is only for transport failures, timeouts, rate limits, `5xx` answers, malformed bodies, `MS_UNAVAILABLE` and the other transient `userError` values.

### Settings

- **S1.** `PartyChecks.Providers` (tenant, string, comma-separated) lists the providers a tenant uses; its declared default is **empty** until the terms are read (see [open questions](#10-open-questions)), then `vies,ares` if they allow it. An empty value, set or by default, switches all calls off, including the retry job's: nothing is queued.
- **S2.** `PartyChecks.Recheck.Enabled` (boolean, default `false`) and `PartyChecks.Recheck.Days` (integer, default 30).
- **S3.** The base address of each register is a setting of the deployment.

## 5. Lifecycles

A check is written once and not changed, except by the erasure of its company (R5). The state of a company with a provider is its last check.

## 6. Permissions

All permissions follow the [permission contract](../../spec/permissions.md).

| Permission | Allows |
|---|---|
| `PartyChecks.Checks.Read` | the results on a company and the list of checks |
| `PartyChecks.Checks.Run` | *Check now* |
| `PartyChecks.Jobs.Run` | running a job by hand |

## 7. Events

Subscribes: `parties.company.created`, `parties.company.updated`, `parties.company.erased`. Publishes: `party-checks.check.invalidated` with the check id, company id, provider and tenant; no name or address (a company of kind `naturalPerson` is a person's name).

## 8. Out of scope for v1

- Checking people.
- Warning or blocking in another module (invoicing).
- Copying the register's name or address into the Parties record.
- Registers other than VIES and ARES.

## 9. Decisions

From the integrations plan (IQ1 to IQ11, 2026-12-07) and the build plan of the samples:

- **IQ7:** an add-on of its own, an extension module of Parties, so Parties keeps no outside dependency.
- **IQ8:** never block; store `unavailable` and retry by job.
- **IQ10:** neither register calls back, so no incoming webhook is needed.
- Parties publishes events per entity, so the module subscribes to the **company** events (there is no `party` event).
- Kotlin: the checks are built after the Kotlin Parties add-on ([eolent-parties-kotlin](https://github.com/eolent/eolent-parties-kotlin)), with the same design: keyed by the company id and driven by the Parties events.

## 10. Open questions

1. **VIES terms and limits.** Read on 2026-12-08: `GET https://ec.europa.eu/taxation_customs/vies/rest-api/ms/{country}/vat/{number}` answers JSON with `isValid`, `name`, `address`, `requestDate` and `userError`. The usage terms and any rate limit **could not be read by a program** (their pages render only in a browser).
2. **ARES terms and limits.** `GET https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/{ico}` answers JSON (`ico`, `obchodniJmeno`, `dic`, `sidlo`); an unknown IČO is `404`. The terms could not be read for the same reason.
3. **Defaults until a person has read both.** Re-checks are off (S2). **A person reads both terms in a browser before the first release of the module**, as an item of that release's checklist, together with the list of VIES `userError` values and whether each is `invalid` or `unavailable` (N3); only when the terms allow lookups on create and change does that release set the declared default of `PartyChecks.Providers` to `vies,ares`.

## 11. Enforced by

Each test is tagged with the requirement it proves. Recorded answers (valid, invalid, unknown IČO `404`, VIES `MS_UNAVAILABLE`, a timeout) live in the repository's test resources; no test calls a register.

| Requirement | Check |
|---|---|
| W1, N2 | A test that saving a company succeeds while the provider fails, and that a check is queued |
| W2 | Tests of which provider applies to a country and number |
| W3, R2, R3 | Acceptance tests of the API; the screen in the browser tests |
| W4, W5, S2 | Job tests with a fake clock; Recheck does nothing while disabled |
| R1 | A test of each recorded answer |
| R4 | A `valid` then `invalid` recording publishes the event once |
| R5 | Tests with an erased and a deactivated company: no call, and the erased columns are empty |
| N1, N3 | Tests with a timeout, a `5xx`, a malformed body and `MS_UNAVAILABLE` stored as `unavailable`, and an unknown IČO `404` stored as `invalid` and not retried |
| S1, S3 | Tests of the empty setting (no call) and the base address |
