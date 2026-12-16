# Plan: what an agent needed to build a client of an outside service

- **Status:** Proposed
- **Date:** 2026-12-16
- **Decides:** the kernel, generator and documentation changes that the OCTO client runs asked for, so that the next run from an empty folder writes no infrastructure code by hand: mirror entities with a natural key, actions on an entity, jobs that are wired and testable, outgoing failures with one meaning, a development administrator for the host's own sign-in, and generated code that passes the format check.
- **Builds on:** [the outgoing-client-auth plan](outgoing-client-auth.md) (released in 0.2.0-alpha.11), [ADR 0019](../adr/0019-background-jobs-and-the-scheduler.md) (jobs), [ADR 0020](../adr/0020-secret-settings.md) (settings), the tool contract [`spec/tooling/tools.v1.json`](../../spec/tooling/tools.v1.json).

## Why now

An agent (Claude Code, headless) is building a client of a public booking API ([OCTO](https://docs.ventrata.com/)) on Eolent, from the documentation and Eolent's own tools, stage by stage ([eolent-octo-client-harness](https://github.com/eolent/eolent-octo-client-harness), the code in [eolent-dotnet-octo-client](https://github.com/eolent/eolent-dotnet-octo-client)). The stages pass their contract suites, but the agent's `FINDINGS.md` lists the places where it had to write by hand what the kernel or the generator should give. Every client of an outside service (a mirror of the other side's catalogue, actions that call it, a scheduled refresh) meets the same places. The numbers below are the findings' numbers in the application's `FINDINGS.md`.

## Decisions

1. **Mirror entities have a natural key, and fields can be the server's** (findings 10, 15, 20). `add_entity` / `eolent entity add` takes `--key <field>` and, for a child, `--key-within <parent field>`. The generator then writes a unique index on `(TenantId, [parent,] key)` instead of the plain index, and the entity's store gets `FindByKeyAsync` and `RemoveAsync` (the generated store has no remove today). An entity with a key and without native create and update is a mirror: the generated `AGENTS.md` of the module says that the sync writes it through the store, in one unit of work. A field marked `--server` (`server: true` in the tool) is written only by the module: it is left out of the create and update requests, their validators and the generated API tests' sample bodies, and it is in the answer (a booking's status, its supplier fields, its last error).
2. **Actions on an entity are generated** (findings 16, 21). A new command `eolent action add <Module> <Entity> <verb> [--request <Field:type,...>] [--response entity|<Record>]` and the tool `add_action` write `POST /api/v1/<plural>/{id}/actions/<verb>`: the endpoint, the request and response records, a permission `<Module>.<Plural>.<Verb>` (after its entity's permissions), the manifest operation, an application-service method that the developer fills in, and a test that calls it with and without the permission. The answer is the entity as it is after the action unless `--response` says otherwise.
3. **A job is wired when it is added** (findings 7, 17, 18). `add_job` adds what the host needs the first time (the jobs package, the module line, the usings, the licence row in `THIRD-PARTY.md`, which the template now creates) and its "next" names the `Idempotency-Key` header of the run endpoint and the endpoint that reads a run. The generated job is a loop over items that keeps going past a failure and records the run as failed (the documented pattern), and its generated test shows how a test builds a `JobContext`.
4. **An outgoing call fails in one of three ways** (finding 5). The kernel's typed client raises one exception type, `OutgoingCallException` (.NET) / `OutgoingCallFailure` (Kotlin), with a kind: `NotConfigured` (no base address or credential), `NoAnswer` (timeout, connection lost, circuit open: the other side may have done the work) and `Refused` (an answer that is not a success, with its status and body). The application maps kinds, not library types; the stack's Polly and HTTP exceptions stay inside the kernel. The caller's own cancellation stays a cancellation.
5. **A header from a setting may be optional, and a header may depend on a setting** (finding 4). `HeaderSettings` takes `Optional` (no value sends the header empty instead of stopping the call) and a fixed header may name a boolean setting that turns it on (`Octo-Env: test` while the test-mode setting is true). Both are read per request, as `HeaderSettings` already is.
6. **The host's own sign-in has a development administrator** (finding 6). The `--auth own` template reads `Accounts:Administrators` (a list of account ids that hold every permission, tenant administrator included), `appsettings.Development.json` lists the id that `--mint-token` uses, and the generated `AGENTS.md` says how to mint a token that can set settings. Production lists nobody.
7. **Generated code passes the format check** (finding 9). Every file the generator writes or edits (endpoints, stores, tests, the host's `Program.cs`) passes `dotnet format --verify-no-changes` (system usings first). The template's CI step already runs it; the CLI tests add a run after `module add`, `entity add`, `client add` and `job add`.
8. **The documents say what the agent had to dig out** (findings 11, 12, 14). The module guide shows the manifest's `errors` and `localization` blocks with an example (a 409 with an argument), lists the setting value types and the type each reads as, and recommends how to keep a local date-time with an offset as the other side sends it (text, ordered as written, with a `date` field beside it for filtering). `search_docs` indexes the manifest schema.

9. **A use case that calls the other side between two commits has a kernel helper, and the generated test fakes survive a growing store** (findings 22, 23). `ConflictRetry` (or its replacement) is usable from the Application layer through an interface the kernel registers, so a use case that commits "in flight", calls out with no transaction open and commits the result can repeat a lost version race. The generated `*ServiceTests` share one generated in-memory store per entity (in the test project, regenerated with the entity), so adding a query to a store interface breaks no test file.
10. **The module guide's size limit leaves room for the module's own rules** (finding 25): the generated part of a module's `AGENTS.md` is shorter, and the limit counts only what the developer wrote.

**Out of scope, named for later:** an unbounded text type (finding 10's 4000-character limit), a `localDateTime` field type, a batch endpoint for the refresh job.

## Steps

| Step | Repository | What | Done when |
| --- | --- | --- | --- |
| G0 | hub | This plan. | Merged. |
| G0b | hub | `spec/tooling/tools.v1.json`: `add_entity`'s `key`, `keyWithin` and the `server` flag of a field, the new `add_action`, `add_job`'s answer; merged together with G1, so the stacks' tool-list checks never disagree with the hub. | Merged with G1. |
| G1 | eolent-dotnet | Decisions 1, 2, 3, 6, 7, 9 (test fakes), 10 (generator, template, CLI, MCP). | The CLI tests and the template CI job pass; a module made with `--key`, an action and a job builds, formats and passes its tests. |
| G2 | eolent-dotnet | Decisions 4, 5 (`Eolent.Kernel.Http`), 9 (the conflict helper) and 8 (docs). | Kernel tests against a stub server: each kind, an optional header, a conditional header. |
| G3 | eolent-kotlin | The same: G1 and G2 on the Kotlin generator, `eolent-kernel-http` and docs (decision 7 is .NET only). | The same tests in Kotlin. |
| G4 | harness | The OCTO client stages rerun from an empty folder on the new commit; the findings that are left go to the next plan. | Recorded run. |
| G5 | all | Released with the next Eolent version (ADR 0024); the release is David's decision. | Published. |

## Risks

- **A mirror that the user may also write.** Decision 1 does not stop native create and update on an entity with a key; the unique index then refuses a duplicate key with the usual conflict.
- **Two ways to classify failures during the change.** Code that caught the HTTP library's exceptions keeps working for one release: `OutgoingCallException` wraps them as its inner exception.
