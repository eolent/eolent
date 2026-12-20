# Plan: coupled pull requests in CI

- **Status:** Proposed (reworked 2026-12-20 after the user chose pinned commits as the main design)
- **Date:** 2026-12-20
- **Decides:** how eolent-dotnet, eolent-react and eolent-kotlin consume each other in CI, so that a change that has to land in two of them gets a green check on both pull requests without a temporary pin commit and a revert pull request; and how CI survives a short Docker Hub outage.
- **Builds on:** the cross-repository checks of the three CI workflows as they are on `main` on 2026-12-20 (section 2).

## 1. Why

**The goal is parity.** eolent-kotlin consumes its siblings by pinned commit (`react-ref.txt`, `dotnet-ref.txt`, `hub-ref.txt`); eolent-dotnet and eolent-react consume each other by a live checkout of the other's default branch. The three repositories should work the same way: every cross-repository input of a CI run is a commit named in a file of this repository, changed in a pull request, and moved forward by an automated bump pull request when the sibling's `main` moves.

The problem this removes: a change that must land in two repositories fails the cross-repository check of each pull request until the other side is on `main`. The way out so far was a temporary commit that pins the sibling's branch, and a revert pull request afterwards, done for eolent-react#229 and #230 and again for the permission change (eolent-react#232 with eolent-dotnet#367 and eolent-kotlin#193). Separately, a transient Docker Hub 502 failed one Kotlin CI job on an image pull that nothing retries.

## 2. What the workflows do today

The file and line numbers below were checked on 2026-12-20 against `origin/main` of eolent-dotnet at `60cfec64`, eolent-react at `0151050` and eolent-kotlin at `5a4ff1bb`; a later commit can move them.

Read from `origin/main` of each repository on 2026-12-20.

### 2.1 eolent-dotnet and eolent-react: live checkouts of the other's default branch

| Repository | Job (line of `ci.yml`) | Checks out | Ref | Token |
| --- | --- | --- | --- | --- |
| eolent-dotnet | `web-template` (319) | `eolent/eolent-react` into `eolent-react` | none, so the default branch | `EOLENT_REACT_READ_TOKEN` |
| eolent-react | `web` (97) | `eolent/eolent-dotnet` into `eolent-dotnet` | none | `EOLENT_DOTNET_READ_TOKEN` |
| eolent-react | `e2e` (240) | `eolent/eolent-dotnet` | none | `EOLENT_DOTNET_READ_TOKEN` |
| eolent-react | `screenshots` (355) | `eolent/eolent-dotnet` | none | `EOLENT_DOTNET_READ_TOKEN` |

Each of these jobs first checks that the secret is set and runs every later step only then; without it (a fork, or no secret) the job passes without running and warns that it is not a gate. `gh repo view` reports all four repositories as public on 2026-12-20, so the tokens and the skip are not needed (decision 4).

What each direction takes from the other:

- **eolent-react reads from eolent-dotnet** (a source tree that is built and run):
  - `web`: builds eolent-dotnet (`dotnet build`, so its CLI and templates), starts its reference identity provider (`deploy/reference-idp/up.sh`, `bootstrap.sh`), runs `build/check-web-template.sh` and `build/check-compose.sh` against the kit packed from this repository.
  - `e2e` and `screenshots`: build and **run** the sample backend `samples/minimal/Eolent.Samples.Minimal` on PostgreSQL and drive it from Playwright. `e2e` also diffs `packages/api-client/openapi/v1.json` and `apps/sample/openapi/bench.v1.json` of this repository against eolent-dotnet's golden files `samples/minimal/openapi.v1.json` and `openapi.bench.v1.json` (lines 289 and 290). `platform.v1.json` is not compared here; it is generated from the description by `pnpm api:generate`.
- **eolent-dotnet reads from eolent-react** (the kit as packages): `web-template` runs `pnpm check:packages` in eolent-react, which packs the `@eolent/*` tarballs, and `build/check-web-template.sh` generates an application whose web project is type-checked, tested and built against them. **It also compares descriptions:** the script (lines 106 to 129) extracts `package/openapi/platform.v1.json` from the packed `api-client` tarball (the kit's description of the platform operations), takes the platform operations of the generated host's `web/openapi/v1.json` (paths of the identity, tenants and audit modules and the `Problem` schema), sorts both with `jq -S` and runs `diff -u kit host`; any difference fails the job ("the platform operations of the host are not the ones the kit's screens were written for"). So **a change to the text or shape of a platform operation in eolent-dotnet fails `web-template` until eolent-react's committed `platform.v1.json` has the same change**, and eolent-react's `e2e` fails until its copies equal eolent-dotnet's golden files: each side compares against a copy that lives in the other (this was the cause on eolent-dotnet#367, where the removed lines were the old text of `identityUsersResetSignIn` and the added lines the host's new text).

### 2.2 eolent-kotlin: pinned commits

- `react-ref.txt`, `dotnet-ref.txt`, `hub-ref.txt` at the root: one 40-character commit each (a trailing newline). Every use first strips whitespace and refuses anything that is not 40 hexadecimal characters.
- The fetch is `git init -q react; git -C react fetch -q --depth 1 https://github.com/eolent/eolent-react.git "$ref"; git -C react checkout -q FETCH_HEAD` (the `git fetch` lines of `ci.yml`: 400 and 689 for react, 758 and 795 for dotnet): by commit, over https, with no token.
- What is read: eolent-react's packed kit and sources for the web project jobs, its own browser tests for the `web sample` job, `packages/api-client/openapi/platform.v1.json` (by `curl` from `raw.githubusercontent.com` at the commit, line 927) for `tools/platform-openapi/compare.mjs`, and eolent-dotnet's `deploy/reference-idp` for the reference identity provider jobs.
- The pins move by hand in a pull request, mostly to release commits (`git log` of `react-ref.txt`: "Pin eolent-react at the alpha.13 release commit") or to a fix that Kotlin needs (the commit that fixes the generated owned-record test).
- eolent-dotnet pins only the hub: `build/hub-ref.txt` and `HUB_REF` at line 496 of its `ci.yml`.

### 2.3 Merge settings

`gh repo view` on 2026-12-20, all four repositories (eolent, eolent-dotnet, eolent-react, eolent-kotlin): merge commit, squash and rebase are all allowed, and **delete branch on merge is on**. The latest merged pull requests of every repository (for example eolent-dotnet #361 to #366, eolent-react #226 to #231, eolent-kotlin #187 to #192) have a merge commit whose id differs from the head commit, and the first-parent history of eolent-dotnet and eolent-react shows "Merge pull request" commits; the older history of eolent-dotnet also has commits that look squashed (for example #293 and #280). What this means for a pinned commit: after a **merge commit** the pull request's head commit is an ancestor of `main` and stays reachable when the branch is deleted; after a **squash or rebase merge** it is not on `main` any more (GitHub keeps `refs/pull/N/head` for a while, which is not something to rely on). So a pin to a pull request's head is only good if that pull request is merged with a merge commit; otherwise the pin has to move to the merged commit (section 4).

## 3. The change: pinned commits everywhere

### 3.1 The ref files

- eolent-react gets `dotnet-ref.txt` at its root; eolent-dotnet gets `build/react-ref.txt` next to its `build/hub-ref.txt` (the names follow each repository's existing layout; open question 2). Same format as Kotlin's: one 40-character commit.
- Every checkout of a sibling in section 2.1 becomes Kotlin's step: read the file, check the 40 hexadecimal characters, `git fetch --depth 1 https://github.com/eolent/<sibling>.git "$ref"`, `checkout FETCH_HEAD`, into the same `path:` as today, so the later steps do not change. The token steps ("is the read token available?") go away, the "passes without being a gate" path goes with them (decision 4). The secrets `EOLENT_DOTNET_READ_TOKEN` and `EOLENT_REACT_READ_TOKEN` are **not** deleted in the same pull requests: the maintainer deletes them as a separate, last step (C8), only after the new checkouts have been green on `main` of each repository for at least two weeks, because a deleted repository secret cannot be recovered. **For fork pull requests:** until now a fork pull request got no secrets, so these jobs skipped and passed without testing anything; now they check out the public sibling by commit with no credentials (`git fetch` over https needs no token for a public repository) and run as real gates. The pull request's own code is what runs, as in every other job; no secret is read, and the workflow's `permissions:` stay read-only.
- **Size of the step:** reading the file, checking the 40 hexadecimal characters, fetching by commit, checking out and keeping the `path:` is about 12 lines of shell per job, not 5, and it is needed in about nine jobs across the two repositories (the table in section 2.1). To keep the copies identical it is one script per repository (`build/checkout-sibling.sh` in eolent-dotnet, `scripts/checkout-sibling.sh` in eolent-react) that each job calls with the sibling's name, the ref file and the target path; Kotlin's inline step stays as it is. A script in the repository is not a shared cross-repository action, so there is still no new dependency between repositories.
- **Public siblings only:** the pins and the credential-less `git fetch` need the sibling repositories to be public. They are today. If one becomes private, the checkouts fail (loudly, with a fetch error, not silently) and a read token has to come back for that sibling; this is also why the rollback keeps the old checkout lines (section 11).
- Release workflows keep their own pinning and are not touched.

### 3.2 The cycle, and why pins alone cannot settle a mutual change

eolent-dotnet and eolent-react each consume the other. For a change in which **each pull request needs the other's new code to be green**, eolent-dotnet's `build/react-ref.txt` would have to name eolent-react's head commit and eolent-react's `dotnet-ref.txt` would have to name eolent-dotnet's head commit. Each head commit contains the other's pin, so the two hashes would have to depend on each other: that cannot be written down. Pins settle a change in which one side needs the other (the normal case, section 4.1) and cannot settle a mutual one.

**This is not a rare case.** Every change to a platform operation's description (a new text, a response, a parameter) is mutual in exactly this way: eolent-dotnet's `web-template` needs eolent-react's refreshed `platform.v1.json`, and eolent-react's refresh (`pnpm api:generate` from the golden file) and its `e2e` diff need eolent-dotnet's new golden file. That is why eolent-react#229/#230 and #232 needed the pin dance. The plan therefore has to give such a change a green path, not only name it a limitation.

Ways out that stay inside pinned commits:

| | Way | What it takes | Verdict |
| --- | --- | --- | --- |
| a | **One direction consumes a released artifact or a committed copy instead of an in-flight commit** | The golden files already exist as committed copies in eolent-react (`v1.json`, `bench.v1.json`), so a description-only dependence could be a diff of the copy against the file at the pin. But eolent-react's `e2e`, `screenshots` and `web` jobs **build and run** eolent-dotnet's sample backend, CLI, templates and reference identity provider. The release workflow of eolent-dotnet publishes the NuGet packages (and the CLI tool, per its job names); I found no step that publishes a sample backend image. A release is by definition not the in-flight change, so for a coupled change it is the same as pinning the last release | Does not settle an in-flight change, and costs eolent-react the test of eolent-dotnet's unreleased code (open question 1) |
| b | **A fixed order with a pin bump after each merge** (section 4.1 and 4.4) | Nothing new; every step is a normal pull request | Settles every change in which **one side needs the other**, and a mutual change that can be split |
| d | **A pending list in eolent-dotnet's description comparison**, as eolent-kotlin has (`tools/platform-openapi/pending.txt`, read by `compare.mjs`: operations listed there are not compared, and each pull request that builds one removes it) | `build/check-web-template.sh` reads a file (for example `build/platform-pending.txt`) of operation ids and leaves those operations out of the `diff` (both sides). eolent-dotnet pull request D adds the operation id and is green with the old kit pin; eolent-react pull request R pins D's head and refreshes its copies; a later eolent-dotnet pull request D2 bumps `build/react-ref.txt` to R's merged commit and removes the id, and the full comparison is back. The list must be empty on a release (a check in the release gate) so that nothing ships with a skipped comparison | Settles the description case with pins only, three pull requests, each green alone; the price is one entry in a file that the next pull request removes, and a window in which one operation is not compared |
| c | A bump workflow that proposes the pins (section 6) | Already part of the plan | Keeps the pins fresh; does not make a mutual change green |

**Recommendation (proposal): d plus b.** Description changes use the pending list (way d, procedure in section 4.4); other mutual changes are split additively (way b). **What still cannot be done:** a change that is mutual and neither description-only nor splittable additively (for example a kit change that breaks every generated application until the CLI templates change, and the templates cannot work with the old kit) cannot be green on both pull requests before either merges with pinned commits, because the pins would have to name each other's head commit. The plan does not reintroduce branch-name matching for it (section 7); for that case someone merges the first pull request with its check red, which the plan does not provide for (open question 1).

## 4. How a coupled change flows

### 4.1 One side needs the other (the normal case)

Example: a behaviour change in eolent-dotnet's sample backend that eolent-react's browser tests exercise, with the new test in eolent-react. A change to a platform operation's description (what #229/#364 did) is mutual and follows section 4.4.

1. eolent-dotnet pull request **D**: green alone (it consumes eolent-react at its own `build/react-ref.txt`).
2. eolent-react pull request **R**: changes `dotnet-ref.txt` to D's **head commit** and adds its tests. The pin is fetchable by commit while D's branch exists (and after D merges with a merge commit). R is green alone.
3. Merge D first, then R. A job `pin-on-main` in R (proposal, section 6) warns (annotation, exit 0) while the pinned commit is not an ancestor of eolent-dotnet's `main`, so "D is not merged yet" is visible on R without turning its CI red; it is not a required check, a person decides.
4. After D merged with a merge commit, R's pin is a commit on `main`'s history and nothing has to be reverted. The bump workflow (section 6) later moves the pin to the merged commit or beyond with its own pull request. If D was **squash-merged**, the pin to D's head is no longer on `main`: R must change the pin to the merged commit before merging (a second commit in R; the `pin-on-main` job says so).

`main` CI of the first merged pull request: D's `main` run uses eolent-react's pin, which is unchanged, so it is green whatever the merge order. R's `main` run uses the pin it carries, which exists, so it is green. **The window of a red `main` that the live checkout had is gone.** What remains is a pin that is behind a sibling's `main`, which the bump workflow closes.

ReviewBot's "skipped because CI failed" does not occur, since each pull request's CI is green alone.

### 4.2 eolent-kotlin

Unchanged: `react-ref.txt` to the head commit of the react pull request (for example the permission change: eolent-kotlin#193 against eolent-react#232), then the merged or release commit with the next bump.

### 4.3 What is lost

- A pull request no longer sees a sibling's `main` for free: when the sibling moves, this repository does not know until a bump. The bump workflow and its pull requests are the price. Between bumps the check tests against the older sibling, which is also what makes `main` stable.
- A change that must be proved against the sibling's latest `main` now fails in the bump pull request, not in an unrelated pull request.

### 4.4 Procedure for a mutual change

**A change to a platform operation's description** (the common case), with the pending list of way d (step C3 builds it):

1. eolent-dotnet pull request D makes the change and adds the operation ids it changes to `build/platform-pending.txt`. Its `web-template` check skips those operations and is green with the current `build/react-ref.txt`. Its golden files change. Merge with a merge commit.
2. eolent-react pull request R sets `dotnet-ref.txt` to D's head (or merged) commit and refreshes `packages/api-client/openapi/*` and the generated types from the golden file (`pnpm api:generate`). Its `e2e` diff against the pinned golden files is green. Merge.
3. eolent-dotnet pull request D2 bumps `build/react-ref.txt` to R's merged commit and removes the ids from the pending list. The full comparison runs and is green. Merge. (The bump workflow can open the bump; removing the ids is by hand.)

**Any other mutual change:** split it so that the first pull request, in the repository whose code the other needs, is additive (the old form stays), is green with the other repository's current pin, and is merged with a merge commit; the second pull request bumps its pin to that merged commit and adapts; a third removes the old form after a further bump. A mutual change that cannot be split additively has no green path before merge under pins (section 3.2, open question 1).

### 4.5 The release gate for the pending list

**What an entry on `main` does:** while an operation is in `build/platform-pending.txt`, `web-template` does not compare that operation's description at all. An entry that stays on `main` therefore silently switches the comparison off for that operation until it is removed, and the bump pull request that should remove it is the only reminder. Reviewers look at the list in every pull request that touches it, and the release gate below is what stops it from reaching a tag.

The list must not ship non-empty. In eolent-dotnet (step C3):

- **The script:** `build/check-platform-pending.sh` exits non-zero when `build/platform-pending.txt` holds any line other than blank lines and `#` comments, and prints the ids it found. It has a `--self-test` mode over a small table of cases, like `build/check-release-version.sh`.
- **Where it runs on every pull request:** the `build` job of `.github/workflows/ci.yml` already has a step "The release gate refuses what it should, and the release workflow calls it" (line 36) that runs `build/check-release-version.sh --self-test` and checks, with `awk`, that `release.yml` calls the trademark gate in the `pack` job before the pack step and that the `pack` job has no `if:`, `continue-on-error:`, `defaults:`, `shell:` or `working-directory:`. C3 extends that step to run `build/check-platform-pending.sh --self-test` and to require, the same way, that `release.yml` calls `build/check-platform-pending.sh` in the `pack` job before `dotnet pack`.
- **Where it blocks a release:** `release.yml`, job `pack` ("pack and check", runs on every `v*` tag and on `workflow_dispatch`): a new step "The pending list is empty" with `run: build/check-platform-pending.sh`, directly after "The trademark gate" and before `dotnet restore`. The publish job needs `pack`, so a non-empty list stops the packing and the publication. The check is not conditional and has no `continue-on-error:`.

A pending list that is non-empty on `main` is allowed, because it is how a description change gets its green path; only a tag cannot be released from it.

## 5. Docker Hub pull retries

A `docker pull` that exits non-zero is tried up to 3 times, with 10 s and 30 s before the second and third attempt, and each failed attempt is printed. The wrapper does not tell a 502 from a missing tag, so a pull that can never succeed costs about 40 s more before it fails, and then fails as before.

eolent-kotlin already has `tools/cli/retry.sh` (`retry <command>`, 3 attempts, `EOLENT_RETRY_DELAY` default 60 s then three times that), written for Maven Central's 429. The new wrapper reuses it: a function `pull_image <image>` in the same file that runs `EOLENT_RETRY_DELAY=10 retry docker pull "$image"`, and the callers pull first, then `docker run` finds the image locally. The calls that do not name an image are covered one by one: before `docker compose up` the caller runs `docker compose config --images` and calls `pull_image` for each image in that list (`ci.yml` lines 147 and 343, `check-compose.sh` line 127, `check-backup-restore.sh` line 73); before `docker build` or `docker buildx build` it calls `pull_image` for each `FROM` image of the Dockerfile (`check-deployment-image.sh` line 68, `docker-gradle-cache.sh` lines 32 and 48), reading them with `sed -n 's/^FROM \([^ ]*\).*/\1/p'` and skipping stages that name an earlier stage of the same file. An image that a script pulls this way is then found locally by `up` and `build`. This is a list the C5 and C6 pull requests must walk through; a call it does not list is not covered. eolent-dotnet and eolent-react have no such file; each gets a copy (`build/retry.sh` in dotnet, `scripts/retry.sh` in react).

**Places that pull on first use (from `origin/main`, 2026-12-20):**

| Repository | Place |
| --- | --- |
| eolent-kotlin | `tools/cli/check-conformance.sh` lines 43 and 46 (`postgres:18`, `mysql:9.7`); `tools/cli/check-web-browser.sh` line 51; `tools/reference-idp/check.sh` line 74; `ci.yml` lines 700, 847 and 851 (`docker run` of the database image); `ci.yml` lines 147 and 343 (`docker compose up -d`); `tools/cli/docker-gradle-cache.sh` lines 32 and 48 (`docker buildx build`, which pulls the base image) |
| eolent-dotnet | `build/check-deployment-image.sh` (68 build, 73 and 120 `docker run`); `build/check-reference-idp-e2e.sh` line 62; `build/check-security-probes.sh` line 73; `build/web-browser/run.sh` line 51; `build/check-compose.sh` line 127 and `build/check-backup-restore.sh` line 73 (`compose up -d --build`); the scripts of `deploy/reference-idp` (`lib.sh` line 142, `check.sh` line 98) |
| eolent-react | `scripts/e2e-screenshots.sh` line 14 (`docker run` of the Playwright image) |

**Not covered by a wrapper:** the `services:` containers of a job (`postgres:17-alpine` in eolent-dotnet at line 500 and in eolent-react at lines 209 and 324) are pulled by the Actions runner before the first step, where no script of ours runs. A failure there stays a failure of the job; re-running the job is the answer until it is decided otherwise (open question 4).

## 6. The bump workflow

Proposal, per repository (`.github/workflows/bump-refs.yml`):

- **Triggers (only these):** `schedule` and `workflow_dispatch`, and both run the workflow file of the **default branch**. The workflow has no `pull_request`, `pull_request_target`, `push` or any other event, and none that a fork can cause. A fork pull request therefore cannot start it, and it cannot read the App key: the key is a repository secret, repository secrets are not passed to workflows started by a fork pull request, and a scheduled or dispatched run is not controlled by a fork's code. The workflow runs no code from a pull request and the bump pull requests it opens are checked by the normal CI like any other.
- **What it does:** for each sibling ref file of the repository (react: `dotnet-ref.txt`; dotnet: `build/react-ref.txt`; kotlin: `react-ref.txt` and `dotnet-ref.txt`), reads the sibling's default-branch head with `git ls-remote https://github.com/eolent/<sibling>.git refs/heads/main`. If it differs from the file, it commits the new commit to a branch `bump/<sibling>-ref` (a new commit on top when the branch exists, never a force push) and opens or updates one pull request titled "Bump the eolent-<sibling> pin to <short sha>", listing the sibling's commits since the old pin (`git log old..new` from a fetch of the sibling).
- **Cadence:** on a schedule, once a weekday morning, and `workflow_dispatch`. A push-triggered bump from the sibling's `main` would need a token in the sibling that can call this repository (open question 3), so it is not in the first version.
- **Token (decided):** a pull request made with the default `GITHUB_TOKEN` does not start the CI workflows, so the pull request would sit without checks. The workflow uses a **GitHub App** that the user creates. Permissions: **Contents: read and write** and **Pull requests: read and write** (Metadata: read, which is automatic), nothing else, installed only on the repositories that bump (eolent-react, eolent-dotnet, eolent-kotlin). Where it lives: each of those repositories holds an Actions **variable** `BUMP_APP_ID` and an Actions **secret** `BUMP_APP_PRIVATE_KEY`; the workflow's first step creates an installation token with the `actions/create-github-app-token` action and uses it to push the branch and open the pull request. No value appears in the repository, the plan or any log. The bump reads the sibling over public https and needs no token for that.
- **What CI runs on a bump pull request:** the normal CI, unchanged; the only change in the pull request is the ref file, so a green run is the proof that this repository works with the new sibling commit. The `pin-on-main` job passes trivially (the commit is on `main`).
- **Who reviews:** the same review as any pull request (ReviewBot's normal run; the owner merges). No automatic merge in the first version (open question 3): a pin that moves without a person looking would make the pins as live as the checkout they replace.
- **If a bump fails:** the pull request stays open and red. That is the signal that the sibling's `main` broke something here (or that this repository has to adapt to it). The fix is a pull request that changes this repository, and the bump pull request is merged after it (or is updated by the workflow, which adds a newer pin on top). If the sibling's change is wrong, the fix is in the sibling and the next scheduled run bumps to it. The workflow never closes or force-pushes a bump pull request by itself.
- **The `pin-on-main` job (all three repositories, in ci.yml):** for each ref file changed by a pull request, checks that the pinned commit is an ancestor of the sibling's default branch (`git fetch` of the sibling's `main` without depth, `git merge-base --is-ancestor`). It never turns the run red: it reports a warning annotation and exits 0, and the warning means "the pinned sibling pull request is not merged yet" or "was squashed away". It is not a required check and a person decides. So a coupled change's pull request is green alone, as section 4.1 says; the merge order (sibling first) is what the warning reminds of.

## 7. Considered and rejected: same branch name wins

A step would resolve a sibling's ref to a branch of the same name (prefix `coupled/`) in the sibling. Rejected on 2026-12-20: the user chose pinned commits for parity with eolent-kotlin, which cannot follow branch names, and a second way of naming the sibling would leave two rules where one is wanted.

## 8. Steps

Each step is one small pull request.

| Step | Where | Content |
| --- | --- | --- |
| C1 | hub | This plan (docs only) |
| C2 | eolent-react | `dotnet-ref.txt` and the three checkouts of eolent-dotnet by commit (the token steps and the "not a gate" path go away); the pin starts at the current head of eolent-dotnet's `main`; the golden-file diff of `e2e` runs against that commit |
| C3 | eolent-dotnet | `build/react-ref.txt` and the checkout in `web-template` by commit; `build/platform-pending.txt` read by `build/check-web-template.sh`, and the release gate that keeps it empty (section 4.5) |
| C4 | eolent-react, eolent-dotnet, eolent-kotlin | `pin-on-main` job and `bump-refs.yml` (the App, its variable and secret first); one pull request per repository |
| C5 | eolent-dotnet, eolent-react | `retry.sh` and `pull_image` in the scripts of section 5 (one pull request per repository) |
| C6 | eolent-kotlin | `pull_image` in `tools/cli/retry.sh` and its callers |
| C7 | all | A section in each repository's `CONTRIBUTING.md` or `AGENTS.md`: how a coupled change flows (section 4), the merge order, merge commit rather than squash for a pull request whose head is pinned |
| C8 | eolent-react, eolent-dotnet (settings, not code) | The maintainer deletes the repository secrets `EOLENT_DOTNET_READ_TOKEN` (eolent-react) and `EOLENT_REACT_READ_TOKEN` (eolent-dotnet), only after C2 and C3 have been green on `main` for two weeks. Nothing is deleted by a pull request. Rollback after this step is in section 11. |

Order: C1 first. C2, C3, C5 and C6 are independent of each other. C4 follows C2 and C3 (a repository needs its ref files before it can bump them; Kotlin's can go any time). C7 last.

## 9. Test of the mechanism

- **C2 and C3:** the pull request that introduces the ref file is itself the test: its checks run against the pinned commit. Before merging, a deliberate wrong pin (a commit that does not exist, a value that is not 40 hexadecimal characters) is pushed once to see the failure message, then removed.
- **A coupled change under the new rules:** the first real one is followed through section 4.1 and the result recorded in the learning log. A throwaway pair is not needed, since a pin to a pull request's head is the same step as any pin.
- **The bump workflow:** a `workflow_dispatch` run on a repository whose pin is one commit behind produces one pull request whose CI runs; a second run with nothing new makes no change.

## 10. Risks

| Risk | What happens | Answer |
| --- | --- | --- |
| A pin to a pull request's head, and the pull request is squash- or rebase-merged | The pinned commit is off `main` | `pin-on-main` warns before merge; move the pin to the merged commit; merge commits for such pull requests (section 4.1) |
| A pin to a commit that was force-pushed away | Fetch of the commit fails | A clear error from the fetch step; the pin is changed in the pull request; no force pushes on the sibling's branch while it is pinned |
| A pin that is stale for a long time | This repository tests against an old sibling | The scheduled bump pull request is the reminder; its age is visible |
| The App key leaks | Someone can push branches and open pull requests | Contents and pull-request write only, installed on three repositories; rotated by the user; branch protection and review still gate `main`. **A fork cannot read the key, but anyone who can push a branch to one of the three repositories can add a workflow on that branch that declares `BUMP_APP_PRIVATE_KEY` and prints or uses it, and one key reaches all three repositories.** So the rule is: `bump-refs.yml` on the default branch is the only workflow that declares the key, a review of every pull request that touches `.github/workflows` checks this, and the key is stored as an environment secret of an environment `bump` that only the default branch may deploy to (deployment branch rule), which also stops a pushed branch from reading it |
| A mutual change | Pins cannot name both heads (section 3.2) | Split it (additive first), section 4.4; a change that cannot be split has no green path before merge (open question 1) |
| The bump pull requests become noise | Daily pull requests | One open pull request per ref file, updated in place; weekly cadence if it is too much |
| The checks run for fork pull requests now | Builds run without a token | They read only public repositories; no secret is used (decision 4) |

## 11. Rollback

Per repository: put the live checkouts back (the `repository:` and `token:` lines of today, without `ref:`), delete the ref files, `bump-refs.yml` and `pin-on-main`. While the two read secrets still exist (they are deleted only in the last step C8, after two weeks green), that is all a rollback needs. **After C8** a rollback also needs a new fine-grained read token for each sibling repository and the two secrets recreated, which the maintainer does; so C8 is not done until the plan has been in use for two weeks without a rollback. The retries are removed by deleting the `pull_image` calls.

## 12. Decisions

| # | Question | Answer |
| --- | --- | --- |
| 1 | How do the three repositories consume each other? | By a pinned commit in a file of the repository (the way eolent-kotlin does); proposed, parity with Kotlin |
| 2 | What do the pins point to? | **Decided 2026-12-20:** the sibling's `main` head; the bump pull requests follow `main`, not releases only. **Resting state versus coupled change:** a pin rests on a `main` head. During a coupled change (sections 3.2, 4.1 and 4.4) a pull request's pin may name the sibling pull request's head commit, for as long as that branch exists; that is the one permitted exception. Once the sibling has merged, the bump workflow (or a follow-up commit in the pull request) moves the pin back to a `main` head, which is also the answer when a squash merge leaves the pinned commit off `main` (section 10) |
| 3 | The bump token | **Decided 2026-12-20:** a GitHub App with contents and pull-request write on the repositories it bumps; the user creates it (section 6) |
| 4 | The read tokens `EOLENT_DOTNET_READ_TOKEN` and `EOLENT_REACT_READ_TOKEN` and the skip-when-empty steps | **Decided 2026-12-20:** removed; all four repositories are public, so the cross-repository checks run as gates, also for fork pull requests (section 3.1) |
| 5 | A change that needs both sides at once | **Decided 2026-12-20:** the manual split of section 4.4: an additive first pull request (merge commit), a second that bumps its pin and adapts, an optional third that removes the old form. Branch-name matching is rejected (section 7) |
| 6 | Who moves a pin | A bump pull request from a scheduled workflow, reviewed and merged by a person (proposed) |
| 7 | Merge style of a pull request whose head is pinned | Merge commit (proposed) |
| 8 | Docker pulls | `pull_image`: 3 attempts, 10 s and 30 s before the second and third (proposed) |
| 9 | A change to a platform operation's description | **Proposal, awaiting the user's confirmation (open question 1):** a pending list in eolent-dotnet's description comparison, section 4.4 |

## 13. Open questions

1. **Description changes (proposal, section 3.2 and 4.4).** Every change to a platform operation's description is mutual (eolent-dotnet's `web-template` diffs the host against the kit's `platform.v1.json`; eolent-react's `e2e` diffs its copies against eolent-dotnet's golden files), so the manual split of decision 5 cannot be additive for it. The proposal is a pending list, `build/platform-pending.txt`, read by `build/check-web-template.sh` as eolent-kotlin reads `tools/platform-openapi/pending.txt`: the pull request that changes the description lists the operation ids and is green; eolent-react pins it and refreshes; a third eolent-dotnet pull request bumps `build/react-ref.txt` and removes the ids; a release-gate check requires the list to be empty. Is that acceptable for description-only changes? And for a mutual change that is neither a description change nor splittable additively: is a first merge with a red check acceptable? Default: no. (An alternative, that eolent-react consumes a released sample backend and CLI, would need a published image of `samples/minimal`, which I did not find eolent-dotnet publishing, and would not remove the comparison in eolent-dotnet.)
2. Names and places of the new ref files: `dotnet-ref.txt` at the root of eolent-react and `build/react-ref.txt` in eolent-dotnet?
3. Cadence of the bump workflow: daily on weekdays (proposed), or also triggered by a push to the sibling's `main` (the App would need access to the sibling to start it)? Auto-merge of green bumps is not proposed.
4. The `services: postgres` containers of a job (`postgres:17-alpine`, eolent-dotnet line 500, eolent-react lines 209 and 324) are pulled by the runner before our scripts run, so a wrapper cannot retry them: accept a job re-run, or replace them by a step that pulls with `pull_image` and starts the container?

## 14. Out of scope

ReviewBot configuration; the release workflows (they pin the hub commit on purpose); anything that changes what is released; the contents of the conformance suite; the hub pin (`hub-ref.txt`), which the bump workflow does not touch in its first version.
