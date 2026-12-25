# Plan: change the identity provider and keep the people

- **Status:** Accepted ([ADR 0037](../adr/0037-former-issuer-and-sign-in-reset.md))
- **Date:** 2026-12-15
- **Decides:** how a deployment moves from one token issuer to another so that the same people keep their user, roles and history, in the contract and in both implementations.
- **Builds on:** [ADR 0016](../adr/0016-company-sign-in-and-permission-services.md) (company sign-in), [ADR 0011](../adr/0011-grants-within-the-callers-permissions.md) (a grantor gives only what they hold), the [token contract](../../spec/tokens.md).

## 1. The problem

The identity module binds a person to the pair (issuer, subject) at the first sign-in. After a change of issuer the pair is unknown, and today this happens, the same in eolent-dotnet (`SignIn.cs`) and eolent-kotlin (`SignInResolver.kt`):

| The person | Result at the new issuer |
| --- | --- |
| Invited, never signed in | Accepts the invitation by verified e-mail address, as always |
| Signed in before, new token has the same verified address | **Refused**: the address belongs to somebody who is bound already |
| Signed in before, no verified address in the new token | Refused, or with auto-provisioning a **new user without roles** |

Roles, audit entries and records point at the principal's id and stay. Only the way in is lost, for everybody at once, the administrators included. Section 7 of the [company sign-in guide](../company-sign-in-and-permission-services.md) says to "rebind the users to the new issuer once", but no operation does that, and it says that people "sign in as somebody new", which is true only for the last row.

It happens when a company replaces its provider, when a proxy is replaced by a provider that issues JWTs itself, and when an application that started with a simple provider moves to the company's own.

## 2. Why not an operation that releases everybody

The obvious design is an administrator's operation that turns every bound user back into an invited one. It fails on order:

- **After the switch** nobody can sign in, so nobody can call it.
- **Before the switch** the tokens of the old issuer are still accepted. The next request of each released person accepts the invitation again and binds them to the old issuer.

It also changes every user in one step, and undoing it is another such step.

## 3. The design: a former issuer, for a limited time

The deployment's configuration names the issuer it comes from. Nothing is changed in advance; each person is moved by their own first sign-in at the new issuer.

| | .NET | Kotlin |
| --- | --- | --- |
| The issuer people are bound to now, the exact `iss` string | `Identity:FormerIssuer:Issuer` | `eolent.identity.sign-in.former-issuer.issuer` |
| Until when people may move, a UTC time | `Identity:FormerIssuer:Until` | `eolent.identity.sign-in.former-issuer.until` |
| Addresses of the administrators who may move | `Identity:FormerIssuer:Administrators` | `eolent.identity.sign-in.former-issuer.administrators[n]` |

**The rule.** It is a new case in the sign-in, between "the pair is known" and "refused because the address is taken". A user of the current tenant is **moved** to the token's issuer and subject when all of this holds:

1. no user of the tenant is bound to the token's issuer and subject;
2. the token has an address that its issuer marks as verified, and it is this user's address;
3. the user is active and bound to exactly the former issuer;
4. the time is before `Until`;
5. if the user holds the tenant administrator role, the address is in `Administrators`.

**How things are compared.** Addresses, also those in `Administrators`, the way an invitation compares them today: without surrounding spaces and in lower case, and otherwise exactly; no provider's own rules (dots, `+` tags) are applied. Issuer and subject exactly, character by character, a trailing slash included. A user without a stored address, for example one created at a sign-in whose token had none, cannot be compared and is not moved: they need the reset of section 4 with an address.

Otherwise the result is the one of today. In particular a disabled user stays disabled and bound to the former issuer. Enabled again before `Until`, they are moved at their next sign-in like everybody; enabled later, they need the reset of section 4. A user who was moved or reset and then disabled needs nothing more than being enabled. So the order of enabling and moving does not matter before `Until`, and somebody bound to a third issuer is refused.

**What moving does.** In one transaction: issuer and subject are replaced, the move is audited the way accepting an invitation is (the entries name the old and the new issuer and subject; an implementation may write more than one entry for the one move, all with the same trace id), and the new event `identity.user.moved` is published (the user's id only). The id, the status, the roles and the display name stay. Two first requests that arrive together are settled like two that accept one invitation: one wins, the other finds the person by the pair.

**Start-up checks.** The host refuses to start when `Issuer` or `Until` is missing while the other is set, when `Until` is more than 90 days ahead, when the former issuer is the configured one, or when the issuer of tokens is not verified at all (in Kotlin a key set without `issuer-uri`: without that check the rule could not tell the two issuers apart). When `Until` has passed, the host starts, the rule is off, and a warning says that the setting can go. With no administrator listed it starts with a warning that names the consequence.

**When no administrator gets in.** The way back is the configuration, which the operator of the deployment controls and nobody else: add the address to `Administrators` and restart. If the only administrator has another address at the new issuer, a `single` deployment names that address under the existing bootstrap setting for tenant administrators, and a `multi` deployment has a host operator invite it with the existing operation; that new administrator then resets the old user, or leaves it. Going back to the old issuer works at any time (section 8).

## 4. People the rule cannot move

Their address is different at the new issuer, or they never had a verified one, or they are an administrator who was not listed. For them, one operation per person:

`POST /api/v1/users/{userId}/actions/reset-sign-in`, with an optional new `email` (giving one needs the permission `Identity.Users.ResetSignIn.NewAddress`, held by the tenant administrator by default, see below).

The user loses issuer and subject, gets the new address if one is given, and is `invited` again with the same id and roles. The person accepts it by verified address, as any invitation. It is also the answer to a lost or replaced account without a change of issuer.

It can give somebody else's access away, so it is guarded like a grant:

- a permission of its own, `Identity.Users.ResetSignIn`;
- the caller holds every permission the user's roles give (ADR 0011), or the answer is `403 Eolent.PermissionNotHeld`; without this, whoever manages users could take over an administrator by writing their own address;
- **a new address hands over the person**, not only their permissions: whoever controls it signs in with that person's id and history. So giving one needs a permission of its own, `Identity.Users.ResetSignIn.NewAddress`, which the tenant administrator holds by default and which can be granted to another role on purpose (amended 2026-12-20, [plan](reset-new-address-permission.md), [ADR 0037](../adr/0037-former-issuer-and-sign-in-reset.md)); the audit entry holds who did it with the old and the new address, and the event says that the address changed, so that an application can tell the old address;
- not for oneself, and not for the last active administrator (`409`);
- not for a disabled user (`409`): enable it first;
- an address that another user has is refused (`409`), as when inviting;
- audited, with the event `identity.user.sign-in-reset`.

The event payload is `{userId, emailChanged}`; `identity.user.moved` carries `{userId}`. Event names are lowercase kebab-case, as the [module schema](../../spec/module.schema.json) requires. The refusals are `409` with the codes `Identity.Users.ResetSelf` (oneself) and `Identity.Users.ResetDisabled` (a disabled user), and the codes the two implementations' identity modules already declare for the last active administrator (`Identity.Roles.LastAdministrator`) and a taken address (`Identity.Users.EmailTaken`). `ResetSelf` and `ResetDisabled` are new, and each implementation declares them in its own identity manifest, as it does its other codes (the hub's example manifest is only an illustration and is not changed); a caller who gives a new address without `Identity.Users.ResetSignIn.NewAddress` gets `403 Eolent.PermissionNotHeld` naming `/email`.

Where roles are managed externally the operation stays available, because it changes no role; the caller still needs every permission the user holds there.

## 5. Host operators

A host operator has no e-mail address, only issuer and subject, and the bootstrap creates operators only while there is none. So the rule of section 3 does not apply to them. **Before** the switch a host administrator creates the operators of the new issuer with the existing `POST /api/v1/host/operators` and gives them their roles; after it, the old ones are disabled. If this was forgotten, the deployment goes back to the old issuer, where the old operators still work, and does it then. No code is needed, but the guide must say it first.

## 6. Groups

Roles from groups follow the token. A new provider usually has other group names or ids, so the mapping is changed together with the issuer. **The order is fixed:** first the sign-in finds or moves the user, then the groups of the same token are reconciled, as today, when reconciling needs the user that the sign-in found. Condition 5 therefore looks at the roles the user had before this token, and a person who is refused is not reconciled. After the move, the first token with a `groups` claim reconciles the person as always: a role that came from a group of the old provider and is not in the new mapping is taken away. An administrator who is one only through a group still needs to be listed in `Administrators`, because the role is still held when the condition is checked.

## 7. Seeing how far it is

While the rule is on, the user representation has `awaitingMove: true` for a user still bound to the former issuer, and the list can be filtered by it. The users screen of the web kit shows it and offers the reset of section 4. An operator can see who is left before `Until` passes and move the date if needed.

## 8. The steps of a move

1. Go through **all** active users and disable everybody who has left, not only those somebody remembers; the last sign-in time in the list helps to find them. The rule cannot know that a person has left, and their address may belong to somebody else now.
2. Check on a test deployment that the new issuer's tokens carry a verified address. A provider that does not say so cannot be used with this rule; every person would need section 4.
3. In a `multi` deployment, create the new host operators (section 5), and check that the new issuer writes `tenant_id`.
4. Change issuer, audience, the web project's sign-in settings, the group mapping and the former issuer together, and restart.
5. A listed administrator signs in first and looks at the users.
6. Reset those who cannot move. Remove the setting when nobody active is waiting; a disabled user who has left stays waiting for as long as the setting is on, and that is expected. The marker and the filter exist only while the rule is on, so take the list of disabled users now if you want one; after the setting is gone they stay bound to the former issuer, which no longer signs in, so they stay out, and one who is enabled later needs the reset (section 3).

**Going back.** Set the old issuer again and name the new one as the former. Who has not moved signs in as before; who has moved, moves back by the same rule. A person who was reset is the exception: a reset is not undone by a token of the old issuer, so an administrator resets them once more.

## 9. Security

- **What the rule trusts.** The new issuer's statement that an address is verified: the same trust that accepting an invitation needs, including the first administrator of a `single` deployment. The operator who names the former issuer can already decide who signs in.
- **What is new** is that the addresses belong to people who have access already. If the new issuer marks an address as verified that the person does not control, somebody else takes over a user with roles. Hence the end date, the exact former issuer, the list for administrators, and step 1 above.
- **Accepted: only the tenant administrator role needs a listing.** A user with another role, also one that manages users or roles, moves by the address alone. The damage is limited to what that role allows: ADR 0011 stops such a user from giving themselves or others a permission they do not hold, so no other role can grow into the administrator's. A deployment that wants more care for a person disables them before the switch and enables them afterwards, when they have been asked. This is part of decision 2.
- **Reused addresses.** An address given to a new colleague moves the old user to them. Only step 1 protects from this, and the remaining risk is accepted: Eolent cannot know when an address changed hands, so a check against the last sign-in would only guess. The last sign-in is shown to the person who does step 1 instead.
- **No new way for an ordinary caller.** The rule is set by configuration only, never through the API or a tenant's settings.

## 10. Decisions to confirm

| # | Question | Proposal |
| --- | --- | --- |
| 1 | A rule at sign-in, or an operation that releases everybody? | The rule (section 2) |
| 2 | Must administrators be listed by address, and only they? | Yes to both. It is little work for few people whose loss is worst; for other roles the risk is limited and accepted (section 9) |
| 3 | An end date, at most 90 days ahead? | Yes. A standing rule would be forgotten |
| 4 | Match by the same subject too, for a proxy that is replaced and keeps its subjects? | Not now. A deployment can keep the issuer string in that case, as the guide says |
| 5 | Is the reset of one person (section 4) part of this plan? | Yes. Without it, some people always stay out |

## 11. Steps

| Step | Where | Content |
| --- | --- | --- |
| C1 | hub | ADR with the decisions of section 10. `spec/tokens.md`: what an implementation MAY do for a former issuer and the five conditions as MUST. `spec/permissions.md`: the reset is guarded like a grant. Correct the wrong sentence in section 7 of the guide now |
| C2 | eolent-dotnet | The rule, start-up checks, `awaitingMove`, the reset operation, its permission and both events declared in the module manifest; tests as in section 12 |
| C3 | eolent-kotlin | The same |
| C4 | eolent-react | The users screen: who is waiting, the reset with its confirmation |
| C5 | hub | Guide section 7 rewritten with the steps of section 8, when C2 and C3 are released |
| C6 | eolent-dotnet | A rehearsal: a generated application moves from the reference provider to a second, separate one, with an administrator, a user with a role, one with another address, and one disabled; recorded in the repository |

C2 and C3 run in parallel after C1. C4 needs the API of C2.

## 12. Tests that prove it

In both implementations, on their real databases where a race or an index is involved:

- the same person, the new issuer, a verified address: the same id, the same roles, the move audited (one or more entries, one trace id), one event;
- each of the five conditions broken alone: refused, and nothing written; among them an unverified address, a third issuer, one second after `Until`, an administrator who is not listed, a disabled user;
- the same address in other letter case or with spaces moves; a former issuer that differs only in a trailing slash does not;
- a disabled user enabled before `Until` moves, after `Until` is refused until the reset;
- two first requests at once: one move, both answered as the same person;
- the same address in two tenants: only the user of the token's tenant moves;
- an invitation and auto-provisioning work as before while the rule is on;
- groups: an administrator only through a group, not listed, with a token whose groups no longer give the role: refused, and the role is still there; listed: moved, then the role is taken away by the same token;
- going back: a moved and an unmoved user both sign in; a reset person is let in by the old issuer's token only if it carries the verified address the reset left (they accept the invitation like anybody), and otherwise refused;
- each start-up check;
- nobody gets in because no administrator is listed: listing one and restarting is enough; a bootstrap administrator can reset the old one;
- the reset: a caller without `Identity.Users.ResetSignIn.NewAddress` who gives a new address, a caller without one permission of the user, oneself, the last active administrator, a taken address, a disabled user; then the person accepts by the new address and has the old roles; the token they had before no longer gets in, unless it carries the verified address the reset left.

The conformance suite runs against one issuer, so it does not cover this. A category for it can follow when the suite's token category exists.

## 13. Out of scope

Two issuers accepted at the same time; linking several accounts to one user; importing a list of old and new subjects; moving people between tenants.
