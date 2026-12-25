---
id: ADR-0027
rules:
  - id: ADR-0027-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A module other than the mail module must send e-mail only by queuing it with the kernel's mail sender inside its unit of work, never by opening an SMTP connection or calling a mail provider itself, so that a rolled-back change sends nothing. The transport of the mail module is the one place that opens the SMTP connection.
  - id: ADR-0027-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A recipient address, a subject or the body of a message must never be written to a log, a trace, an event, an audit entry or an exception message; only the message id, the key and the number of recipients may be.
  - id: ADR-0027-R3
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: The SMTP connection must go through the outgoing-address check of the outgoing client named mail (the address that passed is the one connected to, private networks only from the deployment's AllowedNetworks), and outside development it must be encrypted with STARTTLS and the server's certificate checked.
---

# ADR 0027: Outgoing e-mail

- **Status:** Accepted
- **Date:** 2026-12-11
- **Amended:** 2026-12-17 by [ADR 0032](0032-mail-copies-and-attachments.md): decision 3 now allows `cc`, `bcc` and attachments.

## Context

Applications built on Eolent need to tell people things: a request waits for their decision, a deadline passed, an invitation. Neither kernel can send e-mail today, and the specification says nothing about it. The first add-on that needs it is `approvals` (plan [APPROVALS-PLAN.md](https://github.com/eolent/strategy/blob/main/APPROVALS-PLAN.md), decision APQ4), but e-mail sign-in and password reset need it as well, so it is a kernel capability and not a part of one add-on.

An e-mail is a call to an outside service at an address that an operator sets ([ADR 0021](0021-webhooks-in-and-out.md) decision 5, [ADR 0025](0025-private-networks-for-outgoing-calls.md)), carries a credential ([ADR 0020](0020-secret-settings.md)) and is an effect that must not happen when the change that caused it is rolled back (the outbox, [spec/events.md](../../spec/events.md) section 5).

## Decision

1. **One interface, queued in the unit of work.** The kernel has a mail sender with one operation: queue a message for one or more recipients under a **key**. The message is written in the caller's unit of work, in the same transaction as the caller's change, and is delivered after the commit by the host's background delivery, with the retry rules of the outbox (a doubling backoff, a bounded number of attempts). A rolled-back unit of work sends nothing. Nothing in a request or an event handler opens an SMTP connection itself.
2. **Idempotent by key.** The key is 1 to 255 visible ASCII characters, chosen by the caller (for example `approvals:reminder:<request>:<step>:2`), and belongs to the tenant of the call (or to the host, when there is none). Queuing a second message with a key already used is not an error and queues nothing: the first message stays as it was, whatever the second one says. A key is kept at least 7 days. Delivery to the SMTP server is at least once; the message carries a `Message-Id` derived from the tenant and the key by a one-way hash, so the key itself never reaches a header and a receiving system can still see a repeat. SMTP offers nothing stronger. A key is chosen by the caller and **must not contain personal data** (a request id is fine, an address is not), because it is stored, logged and hashed into a header.
3. **The message.** One to 50 recipient addresses, a subject, a plain-text body, an optional HTML body and an optional reply-to address. No attachments, no cc or bcc, and no tracking pixels or link rewriting in this version. *(Amended by [ADR 0032](0032-mail-copies-and-attachments.md): copies, blind copies and attachments are now allowed; tracking is still not.)* The sender writes the message already localized; the mail sender does not choose a language. An address, subject or header value with a line break, or an address that is not valid, is refused with `400 Eolent.Validation` when queuing. The `From` address is never the caller's choice: it comes from the settings of decision 4.
4. **Settings.** A platform module `mail` declares them, and the transport belongs to it, so the kernel project itself carries no mail library:

   | Setting | Type and scope | Meaning |
   |---|---|---|
   | `Mail.Smtp.Host`, `Mail.Smtp.Port` (default 587), `Mail.Smtp.User` | string, integer, string; `global` | the relay; an empty host means mail is off: a message queued meanwhile is still accepted (queuing never depends on the operator's setup), and when delivery reaches it, it ends at once as failed with the reason `not-configured`, with no retries; the reason is a code from a closed list and names no setting or address, so the failure event is how an operator notices |
   | `Mail.Smtp.Password` | `secret`, `global` ([ADR 0020](0020-secret-settings.md)) | the relay password |
   | `Mail.Smtp.Security` | string, `global`, `starttls` (default) or `none` | `none` is refused outside development |
   | `Mail.Sender.Address`, `Mail.Sender.Name` | string, `tenant` (the most specific value applies, so a global value is the default) | the `From` of the messages |
   | `Mail.Sender.TenantDomains` | string, `global`, comma-separated, empty by default | the domains a **tenant** may use in its own `Mail.Sender.Address`; empty means no tenant may set its own sender, and a tenant value outside the list is ignored, with a warning in the log that names the tenant and the setting, never the address; a domain matches when it equals one in the list, compared case-insensitively, and a subdomain does not match its parent |

   The relay is the operator's and **no tenant setting can change it**: the host, port, user and password are global only. A tenant that is allowed its own sender still sends through the operator's relay.
5. **SMTP with STARTTLS.** The connection is encrypted with STARTTLS and the server's certificate is checked against the host name. A server that does not offer STARTTLS is refused, unless `Mail.Smtp.Security` is `none` in a development host. Implicit TLS (port 465) and a provider API such as Microsoft Graph `sendMail` are not in this version; either is a later transport behind the same interface.
6. **The relay is an outgoing address the operator sets.** It is an outgoing client named `mail`: the address check of [ADR 0021](0021-webhooks-in-and-out.md) decision 5 applies, the connection goes to the address that passed, and a relay on a private network is reached only through the operator's `AllowedNetworks` list for the client `mail` ([ADR 0025](0025-private-networks-for-outgoing-calls.md)), never through a setting. The floor of ADR 0025 decision 2 stays.
7. **Failures.** A temporary failure (connection, timeout, a 4xx answer) is retried with the outbox's backoff and limit. A permanent one (a 5xx answer to a recipient or to the message, or the limit used up) ends the message as failed, and the module publishes `mail.message.failed` with the message id, the key and the number of recipients, **never the addresses, subject or body**. A message that was delivered to the relay publishes `mail.message.sent` with the same data. Neither event reaches a webhook subscription's payload with more than that.
8. **Never recorded.** Addresses, subjects and bodies are personal data: they do not appear in logs, traces, events, audit entries or exception messages. The log line of a delivery names the message id, the key and the outcome. Changing a mail setting is audited as any setting change (the password redacted, [ADR 0020](0020-secret-settings.md) decision 4).
9. **Development.** The generated compose stack of each stack has a mail catcher, [Mailpit](https://github.com/axllent/mailpit) (MIT), in a development profile only: it receives every message on its SMTP port and shows them on a local web page, so nothing leaves the machine. In that profile the application and Mailpit both run on the compose network, which has a fixed subnet in the generated file, and the application reaches Mailpit by its service name, which resolves to a private address on that subnet. The development configuration points `Mail.Smtp.Host` at it with `Mail.Smtp.Security` `none` and lists that subnet under `AllowedNetworks` for the client `mail`. A Mailpit reached through a published port on `127.0.0.1` is not a supported setup: the loopback floor of ADR 0025 decision 2 refuses it whatever the list says. The catcher is a tool of the generated stack, not a dependency of any Eolent package ([ADR 0005](0005-technology-choices-and-dependency-policy.md) rule 1 is about runtime dependencies of packages), and a production deployment does not start it. *(Amended 2026-12-25: a generated .NET application runs its host on the machine and only the database in a container, so there is no compose network to put the catcher on. The .NET mail package therefore also accepts a development relay, `Mail:DevRelay:Host` and `Mail:DevRelay:Port` in the configuration, read in the Development environment only and only while `Mail.Smtp.Host` is empty: it sends unencrypted to that host and port and exempts exactly that address from the outgoing address check, which is the one case where an address on the loopback interface is reached (through the exemption for named addresses that ADR 0025 decision 6 and `spec/events.md` section 9 allow a test deployment, which stays refused in Production: the relay is limited to Development by its own configuration gate, not by a development allowance in those documents). It is a convenience of the stack, not part of the contract of `spec/mail.md`: a deployment that does not set it behaves as the specification says, and no conformance check depends on it. eolent-dotnet#395, for eolent-dotnet#319.)*
10. **Libraries.** .NET uses MailKit (MIT) in the package of the `mail` module, behind the module's own transport interface, so no MailKit type is public. The Kotlin library is chosen when the Kotlin stack implements this ADR, with its licence check in the table of [ADR 0014](0014-kotlin-spring-implementation.md) (the Jakarta Mail line of libraries is EPL-2.0 and GPL-2.0 with the Classpath Exception, so it needs a decision there, as the Jakarta API jars did).
11. **No send operation on the HTTP API.** The kernel offers e-mail to code, not to callers: no package maps an endpoint that sends a message. A module that wants a person to be able to trigger one offers its own operation and its own permission. The conformance suite needs a way to cause a send, so a **conformance host** (the sample projects of the stacks, which are never published) maps a test-only endpoint itself, outside `/api/`: it needs a signed-in tenant principal, takes no sender (the `From` is the settings' and cannot be changed or bypassed), queues through the same mail sender as any module, and the host refuses to start with it when its environment is Production. `spec/mail.md` section 6 describes it.

## Consequences

- A hub specification, [spec/mail.md](../../spec/mail.md), states the contract of decisions 1 to 8 and the conformance checks (a message queued once per key, nothing sent on rollback, nothing for a refused address, no secret or address in the log), with a mail catcher for the suite that the deployment sends to.
- [ADR 0005](0005-technology-choices-and-dependency-policy.md) gains the choices row and the licence row for MailKit (its dependencies are in the row).
- Both implementations add the `mail` module, the transport, the address check for the client `mail`, the settings and the compose development profile. .NET goes first; Kotlin follows later and passes the same conformance category.
- A deployment that sends e-mail needs an operator who sets a relay, a sending domain and its SPF and DKIM records. Deliverability is the operator's work; the documentation says so.
- Add-ons that notify people (approvals first) depend on the mail module as a required or an optional dependency ([ADR 0023](0023-optional-module-dependencies.md)), and an application without it simply sends nothing.

## Alternatives considered

- **Mail inside the approvals add-on.** Rejected: e-mail sign-in, password reset and every later notification need it, and each add-on would repeat the credential, address check and logging rules.
- **A provider API first (Microsoft Graph, SendGrid, SES).** Rejected for now: SMTP is accepted by every provider and by on-premises relays, and needs one library. An API transport can be added behind the same interface.
- **Send inside the request.** Rejected: a rollback would still have sent the message, and a slow relay would hold the request.
- **Let a tenant set its own relay.** Rejected: a tenant-set host is the address a tenant controls, the case ADR 0021 decision 5 exists for, and a tenant credential per relay is a separate feature.
- **Allow any `From` that the caller names.** Rejected: any module (or an agent) could then impersonate any sender of the operator's domain.
