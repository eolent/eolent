# Contributing to Eolent

Thank you for your interest. Eolent is in alpha, so the most useful contributions right now are feedback on the specification, the documentation and the first packages.

## How to contribute

1. Open an issue or a discussion describing the problem or idea before large changes.
2. Keep pull requests small and focused on one topic.
3. For changes to `spec/`, explain the reasoning in the pull request. Significant decisions get an ADR in `docs/adr/`.
4. Run `npm ci && npm run validate` before opening a pull request. It checks that all example manifests validate against `spec/module.schema.json`, that JSON files parse and that relative Markdown links resolve. CI runs the same check.

## Conventions

- Documentation is written in Markdown, in plain, neutral English.
- The specification stays language-neutral.
- Do not include secrets, credentials or personal data in issues, commits or pull requests.

## Licensing and sign-off

By contributing, you agree that your contributions are licensed under the Apache License 2.0, the same as the project (see [LICENSE](LICENSE)).

Eolent uses the [Developer Certificate of Origin](https://developercertificate.org) instead of a CLA (see [ADR 0002](docs/adr/0002-developer-certificate-of-origin.md)). Sign off every commit:

```bash
git commit -s -m "Describe the change"
```

This adds a `Signed-off-by: Your Name <you@example.com>` line, which states that you have the right to submit the work under the project's licence. A CI check rejects pull requests that contain unsigned commits. To fix existing commits, run `git rebase --signoff main` and force-push your branch.

## Conduct

Be respectful and constructive. This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
