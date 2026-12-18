# Security Policy

## Supported versions

Eolent is in alpha (versions `0.x.0-alpha.N`, with a fix between two releases as `0.x.0-alpha.N.M`; the current release is in the release notes of the code repositories). Only the latest alpha is supported, and an alpha may break between versions; the same applies in the code repositories, whose own `SECURITY.md` files say so.

## What the framework checks

[The security model](docs/security-model.md) lists the framework's rules (tenant isolation, permissions, own records, audit, secret settings and others), the tests that check each one, and what is not covered.

## Reporting a vulnerability

Please do not report security problems in public issues or discussions.

Use GitHub's private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. Include a description, steps to reproduce and the affected component if known.

We acknowledge a report within 5 working days and keep you informed about the fix.
