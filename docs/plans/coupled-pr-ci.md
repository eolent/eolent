# Plan: coupled pull requests in CI

- **Status:** Proposed
- **Date:** 2026-12-20
- **Decides:** how a change that has to land in two sibling repositories (eolent-dotnet and eolent-react, and eolent-kotlin against eolent-react) gets a green check on both pull requests before either is merged, without a temporary pin commit and a revert pull request; and how CI survives a short Docker Hub outage.
- **Builds on:** the cross-repository checks of the three CI workflows as they are on `main` on 2026-12-20 (section 2).

## 1. Why

A change that needs both repositories fails the cross-repository check of each pull request until the other side is on `main`, because each repository's CI checks out the other repository's default branch. The way out so far was a temporary commit that pins the sibling's branch, and a revert pull request after the merge. That was done for eolent-react#229 and #230, and again for the permission change (eolent-react#232 with eolent-dotnet#367 and eolent-kotlin#193). Separately, a transient Docker Hub 502 failed one Kotlin CI job on an image pull that nothing retries.

## 2. What the workflows do today

Read from `.github/workflows/ci.yml` of each repository at `origin/main` on 2026-12-20.

**Checkouts of a sibling by branch (the problem):**

| Repository | Job (line of `ci.yml`) | Checks out | Ref | Token |
| --- | --- | --- | --- | --- |
| eolent-dotnet | `web-template` (319) | `eolent/eolent-react` into `eolent-react` | none, so the default branch | `EOLENT_REACT_READ_TOKEN` |
| eolent-react | `web` (97) | `eolent/eolent-dotnet` into `eolent-dotnet` | none, so the default branch | `EOLENT_DOTNET_READ_TOKEN` |
| eolent-react | `e2e` (238) | `eolent/eolent-dotnet` into `eolent-dotnet` | none, so the default branch | `EOLENT_DOTNET_READ_TOKEN` |
| eolent-react | `screenshots` (351) | `eolent/eolent-dotnet` into `eolent-dotnet` | none, so the default branch | `EOLENT_DOTNET_READ_TOKEN` |

Each of these jobs first has a step "is the read token available?" and runs every later step only when it is, so on a run without the secret (a fork, or a missing secret) the job passes without running and warns that it is not a gate. The two directions use two different secrets; there is no single token for both.

**Siblings by pinned commit (not the problem, but relevant):**

- eolent-kotlin holds `react-ref.txt` and `dotnet-ref.txt`, each one 40-character commit. It fetches that commit with `git fetch --depth 1 https://github.com/eolent/eolent-react.git "$ref"` (jobs at lines 395, 684, 753, 790) and, for the comparison of the platform operations, `curl`s `platform.v1.json` from `raw.githubusercontent.com/eolent/eolent-react/$ref/...` (line 927). It uses no token in these steps. Kotlin therefore never follows a branch: a coupled change there is a deliberate edit of `react-ref.txt`.
- All three repositories pin the hub the same way (`hub-ref.txt` in kotlin; `build/hub-ref.txt` and `HUB_REF` at line 496 in dotnet). Pinning the hub stays as it is.

**Docker pulls (section 5):** only eolent-kotlin has a retry helper, `tools/cli/retry.sh`, used for the web image build (`ci.yml` line 519) and the deployment kit check (`tools/cli/check-deployment-kit.sh` line 80).

## 3. The change: same branch name wins

### 3.1 The rule

A step resolves, for the sibling repository, the ref the job checks out:

1. If the event is a `pull_request`, **and** the head repository is this repository (`github.event.pull_request.head.repo.full_name == github.repository`), **and** `github.head_ref` matches `^coupled/[A-Za-z0-9._/-]+$`, ask the sibling for a branch of exactly that name (`git ls-remote --heads <url> refs/heads/<name>`).
2. If it exists, check out the **commit** the lookup returned (not the branch name), so that the jobs of one run all see the same sibling commit even if the sibling branch moves during the run.
3. Otherwise check out the default branch, as today. A `push` to `main`, a `workflow_dispatch` and a `schedule` never match (they have no head ref), so they always use the default branch.

The name goes into the script through an `env:` variable, never into the script text, and is checked against the pattern before it is used.

The prefix `coupled/` is the author's explicit opt-in: an ordinary branch name that happens to exist in both repositories (for example `docs/update-readme`) never changes what CI tests.

The step writes a line to the job summary: `eolent-dotnet: branch coupled/x at <sha>` or `eolent-dotnet: main at <sha>`, so a reviewer can see which sibling a green check ran against.

### 3.2 Forks and fork pull requests

A pull request from a fork gets no secrets, so the "is the read token available?" step of every affected job already says `available=false` and skips the job. The new step runs after that check and only when the token is available, so nothing changes for forks: they stay on the skip-and-warn path, and nobody can make a fork's branch name steer which sibling commit a token-holding job reads. The head-repository condition in 3.1 repeats this as a second guard: a branch `coupled/x` in a fork never matches a sibling branch of the same name.

### 3.3 Where the step lives

| Option | For | Against |
| --- | --- | --- |
| **A. One copy per repository** (a script `.github/scripts/sibling-ref.sh`, about 25 lines, called from the jobs) | No cross-repository dependency in CI; each workflow reads the same way as the rest of it; a repository can change its copy at once | Two copies to keep equal (dotnet and react; kotlin needs none, section 4); a fix lands twice |
| **B. One composite action in the hub** (`eolent/eolent/.github/actions/sibling-ref`) | One place to fix | Every CI run in a sibling would depend on the hub at some ref: pinning it to a commit means a bump in two repositories per change anyway (the same cost as copies), following `main` means a hub change can break the CI of both siblings at once; the hub is public, but the lookup needs each repository's own token, which the action would only receive as an input |

Recommendation: **A**. There are two users, the script is short, and the repositories already keep deliberate copies of hub files with a check that they stay equal (`hub-copies` in eolent-dotnet). If the plan later grows a third user, move it to the hub then. See open question 1.

### 3.4 Tokens

The lookup uses the token the job's own sibling checkout already uses (`EOLENT_REACT_READ_TOKEN` in eolent-dotnet, `EOLENT_DOTNET_READ_TOKEN` in eolent-react), passed as `https://x-access-token:$TOKEN@github.com/<repository>.git` to `git ls-remote` in the same step that has the token in its environment. The token must read the contents of the sibling; `ls-remote` needs nothing more than the checkout does. The token is not printed (the step does not `set -x`) and the checkout keeps `persist-credentials: false` as today. No new secret is introduced.

### 3.5 Resolve once per run

Several jobs of one run check out the same sibling (three in eolent-react). To keep them on one commit, and to do the lookup once instead of four times, a small first job `siblings` resolves the ref and publishes it as a job output (`needs: siblings`); the jobs that check out the sibling use `ref: ${{ needs.siblings.outputs.dotnet-sha }}`. The job is skipped without the token like the others (its output is then empty and the dependent jobs skip on the same condition they have today). If this makes the diff too large for one pull request, step C2 below is split per job.

## 4. Merge order and what the first merge does

With both pull requests on branches of the same `coupled/` name, each pull request's check passes on its own: dotnet's check builds react's branch, react's check builds dotnet's branch.

**The first merged pull request, and its `main` CI.** A push to `main` has no head ref, so it uses the sibling's **default branch**. If the sibling's change is not merged yet, that run is a run of the new code against the old sibling, and it can fail. The window is from the first merge to the second. It does not block the second pull request, but a red `main` is what this plan should not leave behind, so:

- the pair is merged **in the order that keeps the first side compatible with the old sibling where that is possible** (a change that only adds is safe in either order; a change that removes or renames something the other side uses needs the user of it to go first); the order is stated in the description of both pull requests;
- both are merged within minutes (the plan assumes one person merges both in one sitting);
- if the first `main` run still fails, it is re-run after the second merge (a re-run of the failed jobs; no new commit).

**The second merged pull request.** Its sibling branch was deleted when the first pull request merged (auto-delete of head branches is on), so a re-run of its CI falls back to the sibling's `main`, which has the change: green. A run that was already going when the branch was deleted keeps its pinned commit (section 3.5). If the sibling branch was not deleted, a re-run still follows it and is also green.

**ReviewBot.** ReviewBot's "skipped because CI failed" happens when a pull request's CI check fails. With the sibling branch followed, the pull request's check is green, so the skip is avoided. This is about the pull request's check only; a red `main` run after the first merge does not skip a review of the second.

**eolent-kotlin** does not follow branches, and this plan does not change that. A Kotlin change that needs a react change bumps `react-ref.txt` to the commit of react's pull request head. That commit stays fetchable after react's merge only if it is in react's history, which holds for a merge commit and not for a squash; to be checked for each repository before relying on it (open question 3). When the bump is a deliberate step forward, no revert is needed: the pin stays at the new commit until the next change.

## 5. Docker Hub pull retries

A `docker pull` that exits non-zero is tried up to 3 times, with 10 s and 30 s before the second and third attempt, and each failed attempt is printed. The wrapper does not tell a 502 from a missing tag, so a pull that can never succeed costs about 40 s more before it fails, and then fails as before.

eolent-kotlin already has `tools/cli/retry.sh` (`retry <command>`, 3 attempts, `EOLENT_RETRY_DELAY` default 60 s then three times that), written for Maven Central's 429. The new wrapper reuses it: a function `pull_image <image>` in the same file that runs `EOLENT_RETRY_DELAY=10 retry docker pull "$image"`, and the callers pull first, then `docker run` finds the image locally. eolent-dotnet and eolent-react have no such file; each gets a copy (`build/retry.sh` in dotnet, `scripts/retry.sh` in react).

**Places that pull on first use (from `origin/main`, 2026-12-20):**

| Repository | Place |
| --- | --- |
| eolent-kotlin | `tools/cli/check-conformance.sh` lines 43 and 46 (`postgres:18`, `mysql:9.7`); `tools/cli/check-web-browser.sh` line 51; `tools/reference-idp/check.sh` line 74; `ci.yml` lines 700, 847 and 851 (`docker run` of the database image); `ci.yml` lines 147 and 343 (`docker compose up -d`); `tools/cli/docker-gradle-cache.sh` lines 32 and 48 (`docker buildx build`, which pulls the base image) |
| eolent-dotnet | `build/check-deployment-image.sh` (68 build, 73 and 120 `docker run`); `build/check-reference-idp-e2e.sh` line 62; `build/check-security-probes.sh` line 73; `build/web-browser/run.sh` line 51; `build/check-compose.sh` line 127 and `build/check-backup-restore.sh` line 73 (`compose up -d --build`); the scripts of `deploy/reference-idp` (`lib.sh` line 142, `check.sh` line 98) |
| eolent-react | `scripts/e2e-screenshots.sh` line 14 (`docker run` of the Playwright image) |

**Not covered by a wrapper:** the `services:` containers of a job (`postgres:17-alpine` in eolent-dotnet at line 500 and in eolent-react at lines 207 and 320) are pulled by the Actions runner before the first step, where no script of ours runs. A failure there stays a failure of the job; re-running the job is the answer until it is decided otherwise (open question 4).

## 6. Decisions

| # | Question | Proposed answer |
| --- | --- | --- |
| 1 | What marks a coupled pair? | A branch of exactly the same name in both repositories, starting with `coupled/` |
| 2 | Is it the sibling's branch or commit that is checked out? | The commit the lookup returned, resolved once per run |
| 3 | Forks | No change: no token, the jobs skip; a fork's branch never matches |
| 4 | Where does the step live? | One copy in each of dotnet and react (A in 3.3), pending open question 1 |
| 5 | Kotlin | No branch lookup; `react-ref.txt` stays the way to say "this react commit" |
| 6 | Docker pulls | `pull_image` with 3 attempts, 10 s and 30 s backoff, in the scripts listed in section 5 |

## 7. Steps

Each step is one small pull request.

| Step | Where | Content |
| --- | --- | --- |
| C1 | hub | This plan (docs only) |
| C2 | eolent-dotnet | `.github/scripts/sibling-ref.sh` and its use in `web-template` (needs eolent-react's branch lookup); a test of the script (a bash test with a stub `git`, run in CI) for: a `coupled/` name found, not found, a name without the prefix, a name with characters outside the pattern, a fork head repository |
| C3 | eolent-react | The same script and the `siblings` job for `web`, `e2e` and `screenshots`; the same test |
| C4 | eolent-dotnet, eolent-react | `retry.sh` and `pull_image` in the scripts of section 5 (one pull request per repository) |
| C5 | eolent-kotlin | `pull_image` in `tools/cli/retry.sh` and its callers; a line in `CONTRIBUTING.md` on pinning `react-ref.txt` to a commit of a coupled pull request |
| C6 | all | A line in each repository's `CONTRIBUTING.md` (or `AGENTS.md`) saying how to name the branches of a coupled pair and in which order to merge them |

Order: C1 first. C2 and C3 are independent of each other, and each works alone (a repository with the step and a sibling without it simply follows the sibling's `main`); the first coupled pair that uses the mechanism needs both merged. C4 and C5 are independent of C2 and C3 and of each other, and can run in parallel with them. C6 last.

## 8. Test of the mechanism

1. **Script test (C2, C3):** the bash test above, with a stub for `git ls-remote`, runs in the repository's CI for every change of the script.
2. **A throwaway pair of pull requests, before the first real use.** Two draft pull requests from branches named `coupled/ci-check` in eolent-dotnet and eolent-react, each with a change that makes the other side's check depend on the other: for example a change of a sample file in react that dotnet's `web-template` check reads, plus a deliberate break on `main` that only the paired branch fixes. Expected: both checks green with the pair; the job summary shows `branch coupled/ci-check`; renaming one branch makes that side's check red (it falls back to `main`). Then close both pull requests unmerged and delete the branches.
3. **A negative case:** a pull request from a branch named `x/ci-check` with a same-named sibling branch uses `main` (the prefix is required).

## 9. Risks

| Risk | What happens | Answer |
| --- | --- | --- |
| A stale branch with the same `coupled/` name | A new pull request follows an old sibling branch | The name is chosen by the author for the pair; the summary line shows which branch and commit was used; branches are auto-deleted on merge, and a stale one is deleted by hand |
| The sibling branch is deleted between runs (after the sibling merged) | The re-run falls back to the sibling's `main` | Correct when the sibling merged; if it was deleted unmerged the check goes red and says so in the summary |
| The sibling branch is force-pushed or moves during a run | A run could mix two commits | One lookup per run, commit pinned (section 3.5); a later push starts a new run that supersedes this one (`cancel-in-progress`) |
| The window after the first merge (section 4) | The first `main` run can fail | Stated merge order, both within minutes, re-run after the second merge |
| The two sides disagree on what the shared change is | Both green, merged, still incompatible | Not solved by this plan; the pair's checks test each side against the other's branch, which is what they test today against `main` |
| A branch name with shell characters | Injection into the script | Name passed through `env:`, checked against the pattern, never interpolated into the script text |

## 10. Rollback

Remove the lookup step and the `siblings` job and give the checkouts back their lack of a `ref:`: every job is then back on the sibling's default branch, which is today's behaviour. Nothing is stored anywhere else, so nothing else has to be undone. The retries are removed by deleting the `pull_image` calls; a script that no longer calls them is unchanged otherwise.

## 11. Open questions

1. Copies in dotnet and react (this plan's recommendation) or one composite action in the hub?
2. Is `coupled/` the prefix you want, and may the step also accept a `coupled-` form?
3. Do eolent-react and eolent-dotnet merge with a merge commit (so that a pinned head commit stays reachable)? The plan assumes so for eolent-kotlin's pin and has not checked each repository's merge settings.
4. Should the `services:` postgres containers be replaced by a step that pulls with `pull_image` and starts the container (losing the Actions health check and port handling), or is a re-run of the job enough?
5. Do eolent-kotlin's `git fetch` and `curl` of the siblings work without a token only because those repositories are readable, or should they use a token like the other two? The workflows of eolent-dotnet and eolent-react still describe eolent-dotnet and eolent-react as private.

## 12. Out of scope

ReviewBot configuration; the release workflows (they pin the hub commit on purpose); anything that changes what is released; the contents of the conformance suite.
