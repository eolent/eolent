# ADR 0052: Warnings that a person may confirm

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Some rules should stop a person once and then let them decide, such as a second person with the same name. A flag in the request, such as `confirmDistinct` of Parties, says yes to any namesake, also one that appeared after the person looked. It is written by hand, and a delete has no body for a flag.

## Decision

The contract is [spec/warnings.md](../../spec/warnings.md).

1. **A warning is a refusal**, `400 Eolent.Validation`. Its item carries `confirm`, an opaque key.
2. **The key is made from the rule and the facts it looked at.** The client sends it back in the header `Eolent-Confirm`. The server runs the rules again inside the transaction.
3. **The manifest declares the warning** on the error code (`warning`, and optionally the `permission` to confirm).
4. **The audit entry says what was confirmed.**
5. **No confirmation in bulk**: in an import, a load, a request on many records and a job a warning is an error.
6. `confirmDistinct` stays as released, beside the general way, until a major version.
7. **It is free.** It is a foundation of the kernel and is not on the [list of planned commercial add-ons](../free-and-commercial.md#planned-commercial-add-ons).

## Consequences

- A confirmation counts only for what the person saw.
- A client that knows nothing of warnings stays correct: the request is refused.
- A rule must state the facts of its key, and a careless choice asks too often or too seldom.
- An agent or an integration can confirm; only its description and its permissions stop it.

## Alternatives considered

- **A flag in the request body.** Rejected: it confirms what nobody saw, and a delete has no body.
- **A status of its own, such as 409.** Rejected: a client that does not know it would treat it otherwise than a refusal.
- **A signed or stored token.** Rejected: the rules run again anyway, and the key grants nothing.
- **A second person who approves.** Not this: that is the Approvals add-on.
