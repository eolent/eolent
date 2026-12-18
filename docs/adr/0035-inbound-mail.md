---
id: ADR-0035
rules:
  - id: ADR-0035-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.cs', 'modules/**/*.kt']
    text: The sender, recipients, subject, body, header values and attachments of an inbound message, and the Basic credential of an inbound endpoint, must never be written to a log, a trace, an event, an audit entry or an exception message; only the endpoint, the tenant, the sizes and the counts may be.
---

# ADR 0035: Inbound mail

- **Status:** Accepted
- **Date:** 2026-12-17
- **Builds on:** [ADR 0021](0021-webhooks-in-and-out.md) decision 6 (the incoming-webhook helper), [ADR 0032](0032-mail-copies-and-attachments.md) (copies and attachments), [ADR 0020](0020-secret-settings.md) (secret settings).

## Context

A CRM keeps the customer's history: what was sent, and what came back. Outgoing mail is in the kernel ([ADR 0027](0027-outgoing-email.md), [ADR 0032](0032-mail-copies-and-attachments.md)); mail that arrives is not. A module that wants to log replies against the people in them needs the message in a shape that does not depend on who delivered it, and a way to receive it that is as safe as any other incoming call.

## Decision

1. **Inbound mail arrives as an incoming webhook.** An outside service (the inbound-parse feature of a mail provider, or a small relay the operator runs) calls an endpoint of the module that handles mail. The endpoint uses the helper of ADR 0021 decision 6: body limit, tenant from the endpoint's configuration, verification of the sender on the raw bytes, the sender's event id claimed in the idempotency store, the handler run as the `system` actor. Apart from the verification mode of decision 4, nothing about mail changes how that helper behaves.
2. **One neutral message.** What the handler receives is the **neutral inbound message** of [spec/mail.md](../../spec/mail.md) section 7: message id, thread headers, sender, recipients, date, subject, text and HTML bodies, and the attachments. A **provider adapter** maps one provider's payload to it, in the stack's kernel or in a module; the handler never sees a provider's format. The neutral message travels as the `data` of a notification `{"type": "mail.received", "data": ...}`, so a relay that is not a mail provider can send it as is.
3. **The message id is the event id.** The helper claims it, so a provider that delivers the same message twice has one effect. A message without an id is refused.
4. **Shared secret as a third way to verify.** Some providers cannot sign a request, but can send an HTTP Basic credential (user and password in the address they are given, which their HTTP client sends as the `Authorization` header). The helper gains a third mode next to Standard Webhooks and a configured HMAC scheme: **Basic credentials**, compared in constant time with a secret setting ([ADR 0020](0020-secret-settings.md)) read in the tenant the endpoint sets. The credential is read **only from the `Authorization` header**: an endpoint never accepts it in the path or the query string, where access logs and traces would record it, and a provider that can only put it there is not supported by this mode. This mode carries no timestamp, so replay protection is the claimed message id only; the endpoint is served over TLS only, and the module that offers it says so in its documentation. ADR 0021 rule 1 already allows "a signature or a shared secret".
5. **Attachments that do not fit are kept as names.** The body limit is the helper's (ADR 0021): the endpoint configures it, 256 KiB by default, and an endpoint that receives mail sets it as high as it needs, up to 40 MiB; a request over the limit is `413`, as for any endpoint. Within the limit, an attachment above the limits of ADR 0032 (5 attachments, 10 MiB together) is accepted **without its content**: its name, content type and size stay in the message, and `contentBase64` is absent. A message is never refused because of the number or size of its attachments once it is within the body limit; one whose attachment lacks its name, type or size is refused like any malformed message.
6. **Nothing of a message is recorded outside the module that stores it.** Rule 1 of this ADR is the same rule as for outgoing mail ([ADR 0027](0027-outgoing-email.md) rule 2).
7. **Choosing a provider is not part of the contract.** The kernel documents the provider the first adapter supports in the stack's guide; operators bring the domain, its MX records and the provider account.

## Consequences

- `spec/mail.md` gains section 7. A new capability pair in the conformance suite, `inboundMail` (it needs `incomingWebhooks`) and `inboundMailBasic`, covers the neutral message and the Basic mode with a stub endpoint, six tests and four detected faults.
- The .NET and Kotlin kernels implement the Basic mode of the helper and an adapter in the steps R1b and R1c of the CRM plan. An application that does not receive mail is unchanged.
- A deployment that receives mail needs a provider with inbound parsing, an address on a domain the operator controls and its MX records, as an outgoing deployment needs SPF and DKIM.

## Alternatives considered

- **IMAP polling in the kernel.** Rejected: credentials and long-lived connections belong to a module that owns a mailbox (the CRM does, for its own users' mailboxes); forwarding to an endpoint needs only HTTP.
- **Defining the provider's format.** Rejected: handlers would depend on one provider and a second would break them.
- **Refusing a message with a large attachment.** Rejected: the sender would retry for ever, and the history would lose the message that matters most.
