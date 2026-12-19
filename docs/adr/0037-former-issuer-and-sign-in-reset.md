# ADR 0037: A former issuer and the reset of one person's sign-in

- **Status:** Accepted
- **Date:** 2026-12-19
- **Builds on:** [ADR 0016](0016-company-sign-in-and-permission-services.md) (company sign-in), [ADR 0011](0011-grants-within-the-callers-permissions.md) (a grantor gives only what they hold).
- **Plan:** [change-of-issuer](../plans/change-of-issuer.md), which holds the full design and the tests.

## Context

The identity module binds a person to the pair (issuer, subject). After a deployment changes its token issuer, nobody is bound to the new pair, so everybody is refused at once, the administrators included. The guide told people to "rebind the users", but no operation does that. An operation that releases everybody fails on order: after the switch nobody can call it, and before the switch the next request of each released person binds them to the old issuer again.

## Decision

1. **A rule at sign-in, not an operation on everybody.** The deployment's configuration names a former issuer. A user of the tenant is moved to the token's issuer and subject at their own first sign-in when all five conditions of the [token contract](../../spec/tokens.md) section 5b hold: the pair is new, the address is verified and is the user's, the user is active and bound to exactly the former issuer, the time is before the end date, and, for a tenant administrator, the address is listed (decision 2).
2. **Only administrators need a listing.** A user who holds the tenant administrator role moves only if their address is in the deployment's list of administrators. Other roles move by the verified address alone; ADR 0011 limits what they can do afterwards. This is accepted.
3. **The rule ends.** The end date is at most 90 days ahead, and a deployment with an end date further ahead does not start. A standing rule would be forgotten.
4. **The rule is configuration only.** It is never set through the API or a tenant's settings, so no caller of the application can switch it on.
5. **Same subject is not matched.** A deployment that replaces a proxy and keeps its subjects keeps the issuer string, as the guide says.
6. **One person can be reset.** `POST /api/v1/users/{userId}/actions/reset-sign-in` takes the person's issuer and subject away and invites them again, with the same id, keeping their roles and naming none in the invitation. It has its own permission `Identity.Users.ResetSignIn`, and it is guarded like a grant: the caller holds every permission the user's roles give; only a tenant administrator may give a new address, because a new address hands over the person; not for oneself, not for the last active administrator, not for a disabled user; an address that another user has is refused. It is audited and publishes an event.
7. **Two events.** `identity.user.moved`, with the user's id only, and `identity.user.sign-in-reset`, with the user's id and whether the address changed (`emailChanged`).
8. **Host operators are not moved.** They have no e-mail address. The guide says to create the new operators before the switch.

## Consequences

- A change of provider keeps ids, roles and history. People who cannot be moved (another address, no verified address, an unlisted administrator) are reset one at a time.
- The rule trusts the new issuer's statement that an address is verified, as accepting an invitation does. Its end date, the exact former issuer and the list for administrators limit what a wrong statement can do; the guide's first step, to disable everybody who has left, covers a reused address.
- Both implementations get one more sign-in case, one operation and two events. The conformance suite runs against one issuer and does not cover this; a category can follow when the suite's token category exists.
- Moving to Microsoft Entra needs its verified-address claim confirmed first.
