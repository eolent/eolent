# PRD: Rates

- **Module:** `rates`
- **Status:** Draft
- **ERD:** [Rates](../erd/rates.md)
- **Code:** `eolent-rates-dotnet`, `eolent-rates-kotlin` and `eolent-rates-react` (add-on repositories, [ADR 0013](../adr/0013-add-on-modules.md)); catalog entry in [modules/catalog.json](../../modules/catalog.json) when released
- **Date:** 2026-12-10
- **Depends on:** the kernel only: background jobs ([spec/jobs.md](../../spec/jobs.md)), settings ([spec/settings.md](../../spec/settings.md)) and the outgoing call convention ([ADR 0022](../adr/0022-calls-to-outside-services.md)).
- **Used by:** nothing yet. Sales invoicing in another currency is a later item.

## 1. Purpose

Business documents in a foreign currency need the exchange rate of a day from an official source. Rates keeps the published reference rates of the sources a tenant uses and answers "what is the rate of this currency on this date". It is also the first sample of the integration pattern: a scheduled job that calls an outside service, stores what it published and can be rerun at any time.

## 2. Users

| Who | What they do |
|---|---|
| Accounting staff | Look up the rate of a currency on a date, and see which source it is from |
| The tenant administrator | Chooses the sources the tenant uses and watches the load runs |
| Other modules | Look up a rate through the module's Contracts; never read its tables |

## 3. Concepts

- **Source.** A publisher of reference rates. Version 1 has two: `cnb` (the Czech National Bank's daily list, in CZK per `amount` units of the currency) and `ecb` (the European Central Bank's euro reference rates, units of the currency per 1 EUR).
- **Exchange rate.** One currency, one source, one publication date, with the **amount** (the number of units the rate is for) and the **rate**, both as published.
- **Publication date.** The date the published list carries, not the date it was fetched. The ČNB list names it in its first line, the ECB file in its `Cube time` attribute.

## 4. Requirements

### Loading

- **L1.** A job loads the rates of each source the tenant uses (`Rates.Cnb.Load`, `Rates.Ecb.Load`, both `perTenant`). Each tenant has its own copy of the rates ([INTEGRATIONS-PLAN decision IQ11](#9-decisions)).
- **L2.** `Rates.Cnb.Load` runs on Czech working days after the publication (14:30 Prague time) and `Rates.Ecb.Load` on TARGET business days after the publication (about 16:00 CET).
- **L3.** The natural key of a rate is (date, source, currency). A load **upserts by that key**, so running it again for the same day changes no row and writes no audit entry of an update.
- **L4.** The scheduled runs skip a day on which the source does not publish (the calendar of L2). A run **started by hand** on such a day is a **successful run with no new rows**: the source answers with the list of the previous working day, which is not an error.
- **L5.** A list that is not yet published on a working day (the answer carries an earlier date although the day is a working day of the source) **fails the attempt**, and the job retries so that a list published late is still loaded the same day. Both load jobs declare `maxAttempts` 8 and `backoff` `PT15M`: with the doubling wait capped at one hour ([spec/jobs.md](../../spec/jobs.md)) that is 15 + 30 + 5 × 60 = 345 minutes of waiting, at least two hours as required.
- **L6.** A currency published for 100 or 1000 units keeps its `amount`; the module never divides it away.
- **L7.** Once the list of a source and date is published, it is **fetched once** and shared by all tenants' runs, through a cache that holds only the published files; the source is not called once per tenant. While it is not yet published (L5), an attempt may call again.
- **L8.** A malformed answer, a timeout or a server error fails the attempt without changing any rate. An outage never blocks anything else.

### Sources and settings

- **S1.** The setting `Rates.Sources` (tenant, string: a comma-separated list of source ids, default `cnb`) says which sources a tenant uses. A source that is not listed loads nothing for the tenant; an unknown id is refused.
- **S2.** The base address of each source is a setting of the deployment, so a test or a staging system can point it elsewhere without a code change.

### Reading

- **Q1.** A user can list rates with filters on `date`, `source` and `currency`, sorted by date, newest first.
- **Q2.** "The rate on a date" answers the **last rate published on or before** that date for a currency and a source, with its publication date; when there is none, the answer says so (not found), never a guess.
- **Q3.** Other modules ask the same question through the module's Contracts.

### Screen

- **U1.** A screen lists the rates with the filters and has a "rate on a date" box.
- **U2.** Every list and answer **names the source and its attribution** ("Source: the CNB", "Source: European Central Bank; rates are for information, not for transactions"), and the publication date.
- **U3.** A person who may run the jobs finds the link to the jobs screen from the page; running a load by hand is the jobs screen's *Run now*.

## 5. Lifecycles

A rate has none: it is created by a load and replaced only by a later publication for the same key. Rates are not deleted by the module.

## 6. Permissions

All permissions follow the [permission contract](../../spec/permissions.md).

| Permission | Allows |
|---|---|
| `Rates.Rates.Read` | the list, the "rate on a date" operation, the screen |
| `Rates.Jobs.Run` | running a load by hand (the job's run permission, together with the jobs module's permissions) |

## 7. Events

None in version 1.

## 8. Out of scope for v1

- Rates entered by hand, or corrections of a published rate.
- Conversion of amounts, rounding rules and cross rates (the consumer's job).
- Other sources, historical backfill (a load reads the day's list only).
- Invoicing in another currency (a later item).

## 9. Decisions

From the integrations plan (the maintainer's decisions IQ1 to IQ11 of 2026-12-07):

- **IQ1:** the jobs are run by Eolent's own scheduler ([ADR 0019](../adr/0019-background-jobs-and-the-scheduler.md)).
- **IQ2:** `workingDays:CZ` is a calendar of the kernel; the TARGET closing days are an **application calendar** that the module registers, named `targetDays` (1 January, Good Friday, Easter Monday, 1 May, 25 and 26 December, and the weekends).
- **IQ7:** the module is an add-on in repositories of its own.
- **IQ9:** built after the kernel pieces are released.
- **IQ11:** the rates are tenant-scoped, one copy per tenant; the cache of fetched files is not tenant data.

## 10. Open questions

1. **ČNB file.** Read on 2026-12-08: `GET https://www.cnb.cz/en/financial-markets/foreign-exchange-market/central-bank-exchange-rate-fixing/central-bank-exchange-rate-fixing/daily.txt?date=DD.MM.YYYY`, plain text, first line `08 Dec 2026 #235`, second line `Country|Currency|Amount|Code|Rate`, then one row per currency with a decimal point. For a date that is not a working day the answer is the previous list. Reuse is allowed with the attribution "Source: the CNB" (U2). The address is a setting (S2), so a change of address needs no release.
2. **ECB file.** `GET https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml`, `Cube time='YYYY-MM-DD'`, entries `Cube currency rate`, around 16:00 CET on TARGET business days. The ECB asks to be cited and says the rates are for information, not for transactions (U2).

## 11. Enforced by

Each test is tagged with the requirement it proves. Recorded files of the sources (with the date of recording) live in the module repository's test resources; no test calls a real service. A manual `--live` check exists for a maintainer and never runs in CI.

| Requirement | Check |
|---|---|
| L1, L2 | The module manifest (jobs, tenancy, schedule, calendar), validated by `npm run validate` and by the manifest checks; a test that a load writes the current tenant's rows only |
| L3 | A test that loading the same recorded file twice changes no row; a database unique index on (tenant, date, source, currency) |
| L4, L5 | Tests with recorded files of a holiday and of a working day that answers an earlier list; the manifest declares the retry settings of L5 |
| L6 | A parser test on a currency with an amount other than 1 |
| L7 | A test that two tenants' runs of a published day cause one call, and that two concurrent first fetches do not fail |
| L8 | Tests with a malformed body, a timeout and a `5xx` |
| S1, S2 | Tests of the setting's values and of the base address |
| Q1, Q2, Q3 | Acceptance tests of the API and the Contracts |
| U1, U2, U3 | The browser tests of the React package |
