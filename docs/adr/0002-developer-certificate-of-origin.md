# ADR 0002: Developer Certificate of Origin for contributions

- **Status:** Accepted
- **Date:** 2026-11-18
- **Amended:** 2026-12-01, Decision and Consequences: commits authored by Dependabot on a pull request that Dependabot opened are exempt from the sign-off

## Context

Eolent is licensed under the Apache License 2.0 and accepts outside contributions. The project needs a lightweight way to know that contributors have the right to submit their work under that licence. Two common mechanisms are a Contributor License Agreement (CLA) and the Developer Certificate of Origin (DCO).

A CLA gives the project the ability to relicense contributions later, but it adds friction: contributors must sign a legal document, and some will decline. The DCO is a short statement, [developercertificate.org](https://developercertificate.org), that a contributor affirms by adding a `Signed-off-by` line to each commit.

## Decision

Use the DCO. Every commit in a pull request must carry a `Signed-off-by: Name <email>` trailer, added with `git commit -s`. A GitHub Actions check (`.github/workflows/dco.yml`) fails a pull request that contains a commit without one. Merge commits are exempt.

Commits authored by Dependabot (`49699333+dependabot[bot]@users.noreply.github.com`) on a pull request opened by `dependabot[bot]` are also exempt (amended 2026-12-01). Dependabot cannot add a sign-off, and its commits only change dependency versions chosen by a tool: they are not a contribution of authorship. The maintainer who approves and merges such a pull request is responsible for it, as for a merge commit, and the update still passes every other check, including the licence scan of [ADR 0005](0005-technology-choices-and-dependency-policy.md). The check takes the pull request author from the pull request itself, which a contributor cannot set, so a commit that only claims Dependabot's address is not exempt. Any other commit on a Dependabot pull request, for example a maintainer's fix, still needs a sign-off.

Contributions remain under the Apache License 2.0. There is no CLA and no copyright assignment.

## Consequences

- Contributing is easy: no document to sign, and the sign-off is a single flag.
- Contributions cannot later be relicensed by the project without asking contributors, which is consistent with the commitment to keep the core permissively licensed.
- Commits made by automation or AI coding agents on behalf of a person need that person's sign-off, so the person remains responsible for the contribution. Dependabot's own dependency updates are the one exception (see Decision); a person who adds a commit to such a pull request signs it off.
- Existing commits can be fixed with `git rebase --signoff`.
