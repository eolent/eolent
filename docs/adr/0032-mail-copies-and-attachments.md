---
id: ADR-0032
rules:
  - id: ADR-0032-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: The name, content type, size or content of an attachment, and the address of a copy or blind copy, must never be written to a log, a trace, an event, an audit entry or an exception message, as for any other part of a message (ADR 0027 rule 2).
  - id: ADR-0032-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A blind-copy address must never be written into a header of the message that is sent; it is a recipient of the SMTP envelope only.
---

# ADR 0032: Copies and attachments in outgoing mail

- **Status:** Accepted
- **Date:** 2026-12-17
- **Amends:** [ADR 0027](0027-outgoing-email.md), decision 3 (the message): it said "no attachments, no cc or bcc". Everything else in ADR 0027 stays in force.

## Context

The first mail contract ([ADR 0027](0027-outgoing-email.md)) was written for notifications: one message to some people, text, optional HTML. A CRM add-on (plan `CRM-PLAN.md`, steps R1 and R2) has to send a message from a person to a customer and keep it in the customer's history. That needs copies to colleagues and files such as a quote. (Mail that arrives is a separate decision, made in its own ADR.) The Approvals add-on and e-mail sign-in need none of this, so nothing here changes what they use.

ADR 0027 deliberately kept the first version small and named these as later additions. This decision is that addition. It stays behind the same mail sender, the same unit of work and the same rules about what is never recorded.

## Decision

1. **Copies.** A message may have `cc` and `bcc` lists next to `to`. The three lists hold **at most 50 addresses in all** (the limit of ADR 0027 was 50 recipients; it now counts all three lists), every address follows the same rules as before, and `to` still has at least one. `Cc` is written as a header; **a blind copy is written to no header at all** and is a recipient of the SMTP envelope only, so no receiver learns of it. The same address in two lists is sent once.
2. **Attachments.** A message may have up to **5 attachments**, together at most **10 MiB** before encoding. An attachment has a **name** (1 to 255 characters, no path separator, no double quote, no control character, no line break; a name that is not plain ASCII is encoded by the transport as RFC 2231 requires), a **content type** (`type/subtype`) and its **content as bytes**. The sender chooses nothing else: the transport encodes it and sets `Content-Disposition: attachment`. An attachment that breaks a rule refuses the whole message with `400 Eolent.Validation`, as a bad address does. A file already stored in the files module is read by the caller and passed as bytes; the mail sender does not know the files module.
3. **Stored with the message, erased with it.** Attachments are written with the message in the caller's unit of work and are erased with the recipients and the body when the message ends as sent or failed ([spec/mail.md](../../spec/mail.md) section 4). A name, a content type, a size and the content are never recorded anywhere else (rule 1 above); events and logs may carry only the **number** of attachments.
4. **No tracking, still.** A pixel, a link rewrite or a read receipt is not part of this contract. They belong to a commercial add-on ([ADR 0031](0031-crm-add-on-free-and-commercial-parts.md)) that must bring its own transport behind the same interface.

## Consequences

- [spec/mail.md](../../spec/mail.md) gains the copy and attachment fields (section 1) and the erasure of attachments (section 4). A new capability, `mailRich`, in the conformance suite covers them, on the same test-only operation as `mail`.
- The .NET and Kotlin kernels implement it in their `mail` module as steps R1b and R1c of the CRM plan. An application that does not use copies or attachments is unchanged.
- Each outgoing recipient counts against the 50, so a message that used to be accepted with 50 `to` addresses is still accepted.
- A message with attachments is larger in the outbox. The 10 MiB cap and the erasure at the end of delivery bound it; an operator who sends many attachments watches the outbox's storage.

## Alternatives considered

- **Attachments as references to stored files.** Rejected: the mail sender would depend on the files module, which a deployment may not have, and a file could change between queuing and delivery. The caller reads the file and passes the bytes.
- **A separate "rich" message type.** Rejected: two senders to keep in step, and every module would choose between them.
- **Let a caller set the `Bcc` header.** Rejected: a header is visible to receivers; the envelope is the only place a blind copy belongs.
