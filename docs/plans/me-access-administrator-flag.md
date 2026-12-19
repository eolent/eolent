# A flag for the tenant administrator in the access response

Status: Proposed

## 1. Why

[ADR 0037](../adr/0037-former-issuer-and-sign-in-reset.md) lets only a tenant administrator give a new e-mail address when resetting one person's sign-in. The users screen has to know whether to show that field. `GET /api/v1/me/access` lists permissions, but the tenant administrator holds every tenant permission, including ones an upgrade adds later, and a client cannot tell "holds all of them" from the list without knowing which permissions exist.

The users screen now guesses: it shows the field to a caller who holds both `Identity.Roles.Grant` and `Identity.Users.AssignRoles`, and the Kotlin backend uses "holds every tenant permission" as its stand-in for the role. A role made by hand can hold those two permissions without being the administrator, and the field then appears and the server refuses. The server is right in both cases; only the screen is wrong.

## 2. The change

One optional property in the response of `GET /api/v1/me/access` ([permission contract](../../spec/permissions.md) section 4):

| Property | Description |
|---|---|
| `tenantAdministrator` | Optional boolean. `true` when the caller is a user principal who holds the tenant administrator role in the resolved tenant (also through a group, [ADR 0016](../adr/0016-company-sign-in-and-permission-services.md)). `false` for everybody else, an agent acting for the administrator included. Omitted by an implementation that does not offer the role check. A client MUST NOT require it and MUST NOT treat it as authorisation |

It is a hint for the interface and not a security boundary, like the rest of the response. The server decides again on every operation. It does not change what any operation accepts.

## 3. Decisions to confirm

| # | Question | Proposal |
| --- | --- | --- |
| 1 | A flag, or a new permission such as `Identity.Users.ResetSignIn.NewAddress` that only the administrator role holds by default? | The flag. A permission could be given to any role, which ADR 0037 decided against: handing a person to whoever controls an address stays with the administrator |
| 2 | The name | `tenantAdministrator` |
| 3 | Does a host principal acting in a tenant get `true`? | No. The role is a tenant role; a host principal's `permissions` already shows what it holds |
| 4 | An agent acting for the administrator | `false`, as it cannot hold the role ([permission contract](../../spec/permissions.md) section 3) |

## 4. Steps

| Step | Where | Content |
| --- | --- | --- |
| A1 | hub | The property in `spec/permissions.md` section 4, the conformance check (the administrator gets `true`, a role with the same permissions made by hand gets `false`, an agent gets `false`) |
| A2 | eolent-dotnet | The property, tests, changelog; the committed description files |
| A3 | eolent-kotlin | The same; the "holds every tenant permission" stand-in in the reset check stays (it is the server's rule, not the screen's) or is replaced by the role check, whichever the code allows without changing what is accepted |
| A4 | eolent-react | The users screen uses the flag for the new-address field; the description refresh |

A2 and A3 run in parallel after A1. A4 needs the description of A2.

## 5. Out of scope

Other role flags (host administrator, for example), and any change to what the reset accepts.
