# Plan: the fiscal-cz screens for React

- **Status:** Accepted
- **Date:** 2026-12-20
- **Decides:** what `eolent-fiscal-cz-react` (`@eolent/fiscal-cz`) contains, how it is built, what the sidecar must give it first, and in which order the pull requests come. The requirements are those of the [fiscal-cz PRD](../prd/fiscal-cz.md) (A1 to A4, C1 to C4, permissions of section 6); this plan adds none.

## Where it lives and how it is built

- A public repository, `eolent/eolent-fiscal-cz-react`, with one package `packages/fiscal-cz` (`@eolent/fiscal-cz`). Its layout is that of the other add-on screen repositories (`eolent-party-checks-react`, `eolent-rates-react`): pnpm workspace, vitest with jsdom, generated API types, a README whose `## API` section lists every export (checked by `tests/readme-coverage.test.ts`), a CHANGELOG with an `Unreleased` section, DCO, CI, `.reviewbot.yaml` and the release workflow with the trademark gate.
- It is released with the sidecar at the same version ([ADR 0024](../adr/0024-one-version-for-all-of-eolent.md)). The kit packages (`@eolent/api-client`, `core`, `shell`, `ui`) are peer dependencies of one minor.
- The screens draw only with the `@eolent/ui` contract and the shell's `ListPage`, `DataGrid`, `RecordSection`, `ProblemAlert` and `useChange`. No runtime dependency is added.
- The package exports `fiscalCzModule()` (routes and menu, with the permissions of the sidecar manifest), `createFiscalCzClient`, `FiscalCzClientProvider`, `useClient`, `MissingClientError`, `fiscalCzMessages` (English and Czech, every key starting `fiscal-cz.`), the pages and the response types.
- A test of a PRD requirement is tagged for the hub's requirements check (`scripts/requirements-check.mjs`), which recognises only a call with the two literals as arguments, such as `tag("requirement", "A1")` (its `findTags`); a requirement id in a test title is not a tag. The package therefore has a no-op `tag(name, value)` helper in its tests, and the first pull request of the repository runs the check against a sample test with `--module fiscal-cz` before any screen is written, so the form is proved, not assumed. The check runs in CI with `--fail-on-missing` once the screens it covers exist.
- **The environment rule (PRD T9) holds on every screen that shows a POK.** A sale acknowledged by the playground carries a POK ending in `-ff` and is never shown as a valid code: its POK is not shown as a code at all, and the sale is marked _Playground_ (a badge in the grid and on the detail, a notice on the registration form's answer). A sale that production acknowledged is shown normally. The grid has an environment column or badge, and the detail's _environment_ row says which of the two it is. The tests of the list, the detail and the registration form each check a playground sale: no POK text, the marker present.

## What the sidecar must give first

The React types are generated from a golden OpenAPI description, `openapi/fiscal-cz.v1.json`, kept in the .NET repository. The sidecar has none yet, so the first change is there:

1. A test host that serves the module's description, a golden file CI keeps equal to it, and, where the description is thin, `Accepts<T>` and `Produces<T>` on the endpoints so the generated types are real. The webhook route stays out of the description.
2. Non-secret properties the screens need. Checked against the sidecar: the sale already carries the `late`, `overdue` and `playground` marks, its warnings and, on the detail, its attempts (A1); the taxpayer carries `certificateIsSet`, `certificateSetAt` and `certificateNotAfter` (C1, C4). There is no property for whether the certificate's common name matches the taxpayer's EIČ: setting a certificate does not compare it, and enabling is refused with `certificate.commonName`, which the screen shows. The certificate file and its password are never among the properties (C3), and the sidecar's test checks that on the golden file.

## Screens

| Route | Menu | Permission | Content |
|---|---|---|---|
| `/fiscal-cz/sales` | to be set when the module is registered in an application | `FiscalCz.Sales.Read` | Grid of sales: number, time, amounts, taxpayer, state, the `late` and overdue marks, the environment badge, and the POK under the environment rule (T9) above: no POK for a playground sale. Filters in the address: taxpayer, state, date range. Load more by cursor (A1). |
| `/fiscal-cz/sales/:id` | none | `FiscalCz.Sales.Read` | A `RecordSection`: the six values, the POK under the environment rule (T9) above, the environment, warnings, error code and text, and the attempts as a related part (time, uuid, outcome, warnings). _Resend_ is offered only for a `rejected` sale to a caller with `FiscalCz.Sales.Resend`, sends one request however often it is pressed, and explains a refusal (A2). |
| `/fiscal-cz/sales/new` | create menu | `FiscalCz.Sales.Register` | A form for a direct registration. One `Idempotency-Key` per intention, kept for a retry and renewed after a success. For a production acknowledgement it shows the POK; for a playground acknowledgement it shows the _Playground_ notice and no POK (T9); otherwise it shows "accepted, being sent" (A3). |
| `/fiscal-cz/taxpayers`, `/fiscal-cz/taxpayers/:id` | administration | `FiscalCz.Settings.Manage` | Taxpayers and their detail: EIČ, environment, enabled flag, authorising taxpayer, response-time limit. Units and points of sale are related parts; a unit number that breaks the authority's soft rule shows its warning and is never refused. Enabling is refused until a connection test has passed, and the screen says why (C1, C2, A4). |
| certificate part of the taxpayer | | `FiscalCz.Settings.Manage` | **Write-only** (C3): it shows whether a certificate is installed, until when it is valid, never the file or the password. The upload dialog has a password field (`autocomplete="new-password"`) that starts empty each time and lives only in the open dialog; _Remove_ asks first. The tests type a marker and check that no text, attribute, field value, address or storage holds it after the save, as the kit's settings screens do. |
| test button of the taxpayer | | `FiscalCz.Settings.Manage` | Calls `POST /taxpayers/{id}/test` and shows "works" or the reason. The label says that nothing is registered (A4). |

A control or route whose permission the caller does not hold is not shown.

## Not in this plan

- A POK badge on payment and invoice screens: it needs an extension slot in the kit (open point of the PRD, section 13).
- Printing the POK on a receipt (out of scope in the PRD).
- A status banner for sales stuck unsent or a certificate near expiry: today they are events only. A banner needs an operation that reports them, which is a separate PRD change.
- A browser test against a running host: it needs a host application with the Jobs module, a persistent key ring and migrations. Until then the screens are tested with a fake client.

## Order of the pull requests

1. `eolent-fiscal-cz-dotnet`: the golden description and any missing non-secret properties.
2. `eolent-fiscal-cz-react`: the repository from the party-checks layout: client, provider, messages, module, empty pages, the sample test that proves the tag form, CI green. It needs `openapi/fiscal-cz.v1.json` of step 1 to exist, because the API types are generated from it (`pnpm api:refresh`, then `pnpm api:generate`); without it the generated-types check of CI cannot pass, so step 1 is merged first.
3. Sales list and detail with _Resend_.
4. Taxpayers, units, points of sale, the certificate part and the test button.
5. The direct registration form.
6. When released, the catalog entry of the package.

Each is a small pull request, merged when CI is green and ReviewBot has no finding.
