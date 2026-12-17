# Plan: actions on a collection, and failure kinds that a use case can see

- **Status:** Proposed
- **Date:** 2026-12-17
- **Decides:** two kernel gaps that the OCTO client's run from an empty folder (stage OC6) hit: an action that acts on a whole collection
  (`POST /api/v1/products/actions/sync`) has no generator support, and the outgoing-call failure kinds live where the Application layer
  cannot see them.
- **Builds on:** [the client-of-an-outside-service plan](client-of-an-outside-service.md) (decisions 2 and 4, built in G1 to G3),
  [the API conventions](../../spec/api-conventions.md) section 3, the tool contract [`spec/tooling/tools.v1.json`](../../spec/tooling/tools.v1.json).

## Why now

Stage OC6 of the [OCTO client harness](https://github.com/eolent/eolent-octo-client-harness) rebuilt the whole client from an empty
folder on the merged kernel, with no human help, and passed its contract suite, its web checks and the live suite against the
supplier's sandbox. Its `FINDINGS.md` (run `oc6-20261216T194344Z`) lists 18 places where the agent wrote code by hand. Two of them are
gaps in what the kernel offers, not in documentation or generated tests. A client of any outside service meets both of them:

- **Finding 4:** `add_action` makes row actions only. The agent wrote the endpoint of `POST /api/v1/products/actions/sync` and its
  permission `Octo.Products.Sync` by hand, then regenerated the manifest's operations. (~8 min)
- **Finding 18:** `OutgoingCallException` (.NET) and `OutgoingCallFailure` (Kotlin) live in the HTTP package, which only Infrastructure
  and Api reference. A use case that must tell "no answer" (the other side may have done the work) from "refused" (it did not) cannot
  switch on the kernel's kind. The agent mapped the kinds to an exception of its own in the client. (~5 min)

The other 16 findings (generated tests, screens, dev scripts, a login for `--auth own`) go to a later plan.

The failure kinds have **not been released yet**: they are in the `Unreleased` section of both stacks' CHANGELOG (decision 4 of the
earlier plan). Moving the kind and its exception now changes no released type's home, so it breaks no published code; moving them
after 0.2.0-alpha.12 would be a breaking change of its own. The ban of decision 6 is different: it breaks a released use case that
catches one of the two alpha.11 subclasses or uses the HTTP package, whenever it lands; the Risks section names those cases.

## Decisions

1. **A collection action is a literal path on the collection.** `POST /api/v1/<plural>/actions/<verb>`, for example
   `POST /api/v1/products/actions/sync`. It follows the rules of a row action (API conventions section 3): its own `operationId`
   (`<module><Resource><Verb>`, the same rule), its own `x-eolent-permission`, `200` or `202`, a lowercase hyphenated verb. Its answer
   is a record that the action declares (a sync answers its counts), never the list. The generator writes a synchronous action that
   answers `200`; a `202` (the work goes on after the answer) is written by hand until the plan for actions as jobs. The path cannot clash with a row's
   (`/<plural>/{id}` has two segments after the version, a collection action three, a row action four), and the literal segment
   `actions` is reserved: no nested resource may be called `actions`. A collection action is on a top-level entity only; a child's
   collection (`/<parent>/{parentId}/<children>`) gets none in this plan. One verb is either a row action or a collection action of
   an entity, never both, so the `operationId` rule gives no duplicate; the generator refuses the second. The API conventions get the
   row in their table, and the conformance check "every custom action is a literal path" covers both kinds.
2. **`add_action` takes `collection`.** `eolent action add <Module> <Entity> <verb> --collection [--request ...] --response <Record>`
   and the tool's `collection: true` write the endpoint, the request and response records, the permission `<Module>.<Plural>.<Verb>`,
   the manifest operation, an application-service method that the developer fills in, and a test that calls it with and without the
   permission. `--response entity` is refused for a collection action (there is no one row to answer with), so `--response <Record>`
   is required. Without `--collection`, nothing changes.
3. **The screens can run a collection action.** The kit's list page gets a collection action button (the counterpart of
   `RecordAction`): it calls the action, shows a refusal as a toast, and reloads the list when it succeeds. `useListPage`'s `actions`
   receive the page controls (`reload`), as `detail` and `dialogs` already do (OC6 finding 12, which the button needs); the
   controls come as an added argument, so existing `actions` keep working. `--ui` adds the
   button for a collection action, labelled from the module's messages.
4. **The failure kinds move to the core kernel.** The kind (`OutgoingCallFailureKind`: `NotConfigured`, `CircuitOpen`, `NoAnswer`,
   `Refused`) and the exception that carries it move out of the HTTP package. In .NET, `OutgoingCallException` moves to `Eolent.Kernel`
   (namespace `Eolent.Kernel.Outgoing`). In Kotlin, `OutgoingCallFailure` and its kind `OutgoingCallFailureKind` move to
   `eolent-kernel` (package `com.eolentislabs.eolent.kernel.outgoing`). The HTTP package keeps throwing them and keeps its helpers (`OutgoingResponses`,
   `EnsureSuccessOrThrowAsync` and their Kotlin counterparts). The types keep their names, members and meaning; only their home
   changes. The released subclasses `OutgoingCredentialMissingException` and `OutgoingAddressRefusedException` (.NET, 0.2.0-alpha.11)
   stay in `Eolent.Kernel.Http` and now extend the moved type, so their catch sites in Infrastructure and Api keep working. Both have
   the kind `NotConfigured`; a use case does not name them, it catches `OutgoingCallException` and checks `Kind` (decision 6).
5. **A use case may catch the kind; the kernel says so.** The Application layer references only the core kernel, so it can catch
   `OutgoingCallException` (Kotlin: `OutgoingCallFailure`) and switch on its kind without a reference to the HTTP package.
   `docs/integrations.md`, the generated client's interface comment and the module guide show the pattern: the client in
   Infrastructure lets the kernel's exception through, and the use case decides (retry later, mark the booking "unknown, check with
   the supplier", or report the refusal).
6. **The Application layer may not use the HTTP package.** With the kinds in the core kernel, a use case has no reason to reach
   `Eolent.Kernel.Http` (Kotlin: `eolent-kernel-http`): outgoing calls go through a client interface that Infrastructure implements.
   The templates never gave Application that reference, but nothing refused it. Now the checks do: in .NET, the Application layer's
   banned symbols list `Eolent.Kernel.Http` and the architecture checks refuse the project reference; in Kotlin, which has no layer
   checks yet, the generated application gets a Gradle check, run by `check`, that fails when an `-application` project depends on
   `eolent-kernel-http`. The ban lands in the same release as the move on purpose: an application that must change a use case then
   has the new home of the kind to change to, and it meets one upgrade, not two. The `Unreleased` CHANGELOG entry of each stack is
   the migration note: import the kind from its new home; in a use case, catch `OutgoingCallException` with `Kind == NotConfigured`
   instead of a released subclass; move any use of the HTTP package behind a client interface in Infrastructure.

**Out of scope:** the other OC6 findings; a collection action that runs as a job (`202` plus a run; a later plan, with ADR 0019).

## Order and the release

Decision 4 changes types that are not released yet, so it is cheap only **before** 0.2.0-alpha.12. Recommendation: build decisions 4
to 6 (steps F1 and F2 below, small) before the release, and decisions 1 to 3 after it, as additions that break nothing. David decides
the release, as always.

## Steps

| Step | Repository | What | Done when |
| --- | --- | --- | --- |
| F0 | hub | This plan. | Merged. |
| F1 | eolent-dotnet | Decisions 4 to 6: the move, the subclasses, the ban, the docs, the CHANGELOG's `Unreleased` entry updated (the move is part of the same unreleased change). | Kernel and architecture tests pass; a test project that references only `Eolent.Kernel` catches the kind; an Application project that references `Eolent.Kernel.Http` fails the checks; the CHANGELOG's `Unreleased` entry carries the migration note of decision 6. |
| F2 | eolent-kotlin | The same in Kotlin, and decision 6's Gradle check in the generated application. | The same tests in Kotlin; the generated application's `check` fails when an `-application` project depends on `eolent-kernel-http` (a CI step that adds the dependency on purpose); the migration note of decision 6 in the CHANGELOG. |
| F3 | hub | Decision 1 in the API conventions and the conformance suite; `add_action`'s `collection` in `spec/tooling/tools.v1.json` and its description in `spec/tooling/README.md` (today "an action on one row"), merged together with F4 so the stacks' tool-list checks never disagree with the hub. | Merged with F4. |
| F4 | eolent-dotnet | Decision 2 (CLI, MCP tool, templates, tests) and decision 3's `--ui` part. | A module with a collection action builds, formats and passes its generated tests; the CLI tests cover `--collection` and the refusal of `--response entity`. |
| F5 | eolent-kotlin | Decision 2 and decision 3's `--ui` part in Kotlin. | The same in Kotlin. |
| F6 | eolent-react | Decision 3: the collection action button, `actions` with the page controls. | Kit tests: the button calls the action, reloads on success, shows a refusal. |
| F7 | eolent-claude-plugin | The `add-action` skill names `--collection` and when to use it. | Merged. |
| F8 | harness | Stage OC6 again on the new commit; findings 4 and 18 should not come back. | Recorded run. |
| F9 | all | F1 and F2 ship in 0.2.0-alpha.12; F3 to F7 in 0.2.0-alpha.13, the next kernel release after it (ADR 0024: one version for all of Eolent, the next prerelease number, no `.N` fix version since these are features). A breaking change in an alpha is allowed for a `0.x` draft contract and goes in the CHANGELOG (as for ADR 0011), so alpha.12 is the right number for decision 6's ban. When to release is David's decision. | Published. |

## Risks

- **Code written against the unreleased kinds.** Applications built from source since the earlier plan's G2 and G3 (the OCTO client)
  import the kinds from the HTTP package. They change one `using` / `import`; a use case that caught a released subclass, or used the
  HTTP package at all, changes as the next two risks say. The CHANGELOG entry lists all three.
- **A use case that caught a released subclass** (`OutgoingCredentialMissingException`, `OutgoingAddressRefusedException`, .NET
  0.2.0-alpha.11) names a type in the banned namespace, so it fails the checks after the upgrade. It catches `OutgoingCallException`
  with `Kind == NotConfigured` instead; the migration note of decision 6 says so. Infrastructure and Api code that catches the
  subclasses is unaffected.
- **An application whose use case uses the HTTP package** (decision 6) fails its checks after the upgrade. The CHANGELOG entry
  names the fix: move the call behind a client interface. The OCTO client already keeps the HTTP package in Infrastructure and Api.
- **A collection action that grows into a long job.** A sync of a large catalogue may outgrow one request. Decision 1 allows `202`,
  but the generator writes a synchronous `200` action (decision 1); the plan for actions as jobs is named above.
