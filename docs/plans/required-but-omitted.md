# Plan: properties declared required but left out when empty

- **Status:** Proposed
- **Date:** 2026-12-13
- **Decides:** how the OpenAPI description and the servers agree about a response property that is absent when it has no value (settings `value` and `updatedAt`, job run times, and the rest listed below), and what the conformance suite checks so the two cannot drift again.

## Problem

The description of the platform API (`/openapi/v1.json`, and the copy the React kit is generated from, `packages/api-client/openapi/platform.v1.json`) lists these response properties under `required`. The servers do not always write them:

- **.NET** marks 23 response properties (24 record fields: `lastSeenAt` is in two records) `JsonIgnore(WhenWritingNull)`: the key is left out when the value is null. The description generated from the same C# records still lists them as required, because the record parameters have no default.
- **Kotlin** writes some of them as explicit `null` (the whole jobs and webhooks responses) and leaves others out (`@JsonInclude(NON_NULL)` on settings, group mapping, tenants). `@ApiRequired` on the settings `value` even declares it required and not null, although a secret setting never has it and a setting with no value and no default has none.

So one description says "always there" while the stacks differ on the wire, and a client that trusts the description (a generated TypeScript type `startedAt: string | null`, a strict validator, a Kotlin or Java client generated from it) is wrong or rejects a valid answer. [spec/api-conventions.md](../../spec/api-conventions.md) section 4 already says what is right: in a response an absent optional value is omitted or `null`, and clients MUST treat both the same. [spec/settings.md](../../spec/settings.md) and [spec/permissions.md](../../spec/permissions.md) already say "absent" for settings `updatedAt` and the group-mapping properties, and [spec/jobs.md](../../spec/jobs.md) for a run's `tenantId`. The jobs contract does not yet say it for the other run, job and webhook properties (`startedAt`, `finishedAt`, `nextAttemptAt`, `error`, `traceparent`, `displayName`, ...): the hub PR extends it, and the description is what is wrong in every case.

## Options

| | A. Always write the key, `null` when empty, keep `required` and mark `nullable` | B. The key may be absent: not `required`, still nullable |
|---|---|---|
| Wire change | .NET starts writing `null` for 22 properties. A secret setting would carry `"value": null`, which contradicts "never `value`" in the settings contract | None. Both stacks keep what they write today |
| Released alpha.8 consumers | A client that checks `"value" in body` or `=== undefined` for a secret changes behaviour | The wire is the same. Generated types widen from `T \| null` to `T \| null \| undefined`: honest, but a place that read the field as `null`-only must handle `undefined`, which it already receives at run time |
| Fits the specification | Needs the contract changed in four places (they say "absent") | Already what the contract says |
| Secret `value` | Weaker: a key with null suggests a value exists in principle | Stronger: the key is never there |
| Cost | Two stacks changed, many tests, a spec change | One rule, description and a check |

## Decision (recommended)

**Option B.** A response property that the contract calls absent when empty is **optional** in the description (not in `required`) and keeps `null` in its type, because the kotlin jobs and webhooks answers write `null` and the contract lets a server do either. A property the contract says is always present (`id`, `createdAt`, `isSet`, ...) stays required, and a server MUST write it even when its value is null. Section 5 of api-conventions says today that `nextCursor` is `null` or absent on the last page; both stacks always write it, so the hub PR tightens it to "always written, `null` on the last page" and it stays required.

The source of truth for "always written" is the contract text: each property the contract calls absent when empty is listed by name in the fixtures' `optionalProperties` (by operation id and pointer), which the conformance check reads; an implementation cannot decide it alone.

Rules this adds to the specification (api-conventions section 4):

1. A response property is in `required` of its schema only when the server always writes the key.
2. A property that is absent when it has no value is not in `required`. Its type MAY include `null`, because a server may write `null` instead of leaving it out; a client MUST NOT tell the two apart (already said).
3. A property of secret data that must never be shown (the `value` of a secret setting) is not written at all, never as `null`.

No behaviour of a released server changes, so alpha.8 consumers are not broken on the wire; the generated TypeScript types of `@eolent/api-client` become optional for these properties, which is a type-level change. It is breaking at compile time for kit consumers that read these properties without a guard, and the release notes of the next alpha say so (pre-release, so a minor-version bump is not needed).

## What is affected

Hub: `spec/api-conventions.md` (rules above), `spec/settings.md` and `spec/jobs.md` (name the absent properties), conformance suite (new check), `spec/conformance/README.md`.

.NET (`eolent-dotnet`): the description generator in `src/Eolent.Kernel.AspNetCore/OpenApi.cs` leaves a property out of `required` when its record parameter carries `JsonIgnore(WhenWritingNull)`, so the annotation and the description cannot differ. Properties: Settings `value`, `updatedAt`; Jobs `tenantId`, `startedBy`, `startedAt`, `finishedAt`, `nextAttemptAt`, `error`, `traceparent`, job `displayName`, `description`, `schedule`, `nextOccurrenceAt`, schedule `calendar`; Webhooks `lastAttemptAt`, `nextAttemptAt`, `lastStatus`, `lastError`; Identity group mapping `tenantsWithoutRole`, `lastSeenAt` (two records), `lastAllowedAt`, `externalGrants`; Tenants `administrator`; list `totalCount` (already optional).

Kotlin (`eolent-kotlin`): `@ApiRequired` on the settings `value` becomes `@ApiNotNull`; `KotlinRequiredProperties` makes a property with `@JsonInclude(NON_NULL)` optional; the same properties as above where Kotlin leaves them out. The jobs and webhooks answers keep writing `null`, and their properties are optional and nullable in the description, as in .NET. The hub's conformance, run against the sample hosts of both stacks, keeps the two the same description.

React (`eolent-react`): `platform.v1.json` is regenerated from the .NET description; the generated types change as above; the kit's code that reads these properties handles `undefined` (checked by the type check). Its comparison in `eolent-kotlin` (`tools/platform-openapi`) keeps passing.

## Conformance

A new test, `conformance/tests/described-responses.test.mjs`, fetches `/openapi/v1.json` and, for every `GET` operation that the fixtures name, collections and by-id reads alike (a path parameter comes from the fixtures, for example a secret setting's name, so the secret check always runs) (settings, host settings, jobs, job runs, webhooks, group mapping, tenants when the deployment is `multi`). Properties named in `optionalProperties` may be absent; every other `required` property must be present, validates the answer against the response schema with Ajv. A property absent from a body but listed under `required`, or present with a type the description does not allow, fails the test with its pointer. A secret setting's answer must not have the key `value` at all. The suite's self-test gets a stub answer that omits a required property.

## Order of work

1. This plan (docs PR), ReviewBot, merge.
2. Hub: rules in the spec, conformance test and its self-test.
3. .NET: description generator, regenerated manifests and samples, tests.
4. Kotlin: the same, with the hub ref moved.
5. React: regenerated `platform.v1.json` and types.

No tag, release or publication is part of this plan; the next alpha carries it.
