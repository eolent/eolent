# Mail contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how modules send e-mail and how the platform module `mail` delivers it. It builds on the [settings contract](settings.md) (secret settings), the [event envelope](events.md) (the outbox, section 5, and the address check of outgoing calls, section 9) and the [audit log contract](audit.md). The decision behind it is [ADR 0027](../docs/adr/0027-outgoing-email.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. The mail sender

Every implementation offers its modules one operation: **queue a message** under a key. It is a service for code, not an HTTP operation: no endpoint of the platform sends a message (ADR 0027 decision 11).

| Input | Rule |
|---|---|
| `key` | 1 to 255 visible ASCII characters (`0x21` to `0x7e`), chosen by the caller |
| `to` | 1 to 50 addresses |
| `cc` | optional list of addresses |
| `bcc` | optional list of addresses |
| `subject` | non-empty, at most 255 characters, no CR or LF |
| `text` | non-empty plain-text body |
| `html` | optional HTML body |
| `replyTo` | optional address |
| `attachments` | optional, at most 5, together at most 10 MiB before encoding; each has a `name` (1 to 255 characters; no path separator, no double quote, no control character or line break; a name that is not plain ASCII is encoded by the transport as RFC 2231 requires), a `contentType` (`type/subtype`) and its `content` as bytes |

- An address is a single `local@domain` mailbox: no display name, no comment, no group, no CR, LF or NUL. Beyond that the grammar is the implementation's (whether a domain without a dot is accepted, for example, is not specified); the conformance suite sends only addresses whose domain has a dot. A message that breaks a rule is refused at queuing with `400 Eolent.Validation` (the code throws the standard validation exception), and nothing is queued.
- `to`, `cc` and `bcc` hold **at most 50 addresses in all**; an address that is in two lists is sent once. `Cc` is written as a header. **A blind copy is written to no header** and is a recipient of the SMTP envelope only. An attachment that breaks a rule refuses the whole message, as an invalid address does ([ADR 0032](../docs/adr/0032-mail-copies-and-attachments.md)). There is no tracking in this version. The caller localizes the message: the sender does not choose a language.
- The **`From` address and name** come only from settings (section 2): a caller cannot name them. The implementation MAY refuse a header value that the caller can influence (for example the subject) if it contains a line break, which is covered above.

## 2. Settings

The module `mail` declares these settings ([settings contract](settings.md), section 1):

| Name | `valueType`, `scope` | Default | Meaning |
|---|---|---|---|
| `Mail.Smtp.Host` | `string`, `global` | empty | the relay; empty means mail is off |
| `Mail.Smtp.Port` | `integer`, `global` | `587` | |
| `Mail.Smtp.Security` | `string`, `global` | `starttls` | `starttls` or `none` |
| `Mail.Smtp.User` | `string`, `global` | empty | |
| `Mail.Smtp.Password` | `secret`, `global` | none | never returned, audited as redacted ([settings contract](settings.md), section 2) |
| `Mail.Sender.Address` | `string`, `tenant` | empty | the `From` address; a tenant value applies only under the rule below |
| `Mail.Sender.Name` | `string`, `tenant` | empty | the display name of `From` |
| `Mail.Sender.TenantDomains` | `string`, `global` | empty | comma-separated domains in which a tenant may set its own `Mail.Sender.Address` |

- **The relay is the operator's.** Host, port, security, user and password exist at the `global` level only. No tenant setting changes where a message goes.
- **The sender.** A tenant's `Mail.Sender.Address` is used only when its domain is in `Mail.Sender.TenantDomains` (compared case-insensitively); otherwise it is ignored, with a warning in the log that names the tenant and the setting (never the address), and the global value is used. A domain matches when it equals an entry of the list, compared case-insensitively; a subdomain does not match its parent. With no usable address the message is not sent: it ends as failed with the reason `not-configured` (section 4).
- **`Mail.Smtp.Security` `none`** is refused outside development: a host with any other environment MUST NOT send over an unencrypted connection, and the module reports the problem when a message is delivered and at start-up when it can.

## 3. Queuing and idempotency

- The message is written **in the caller's unit of work**, in the same transaction as the caller's change ([event envelope](events.md), section 5): if the unit of work is rolled back, nothing is queued and nothing is sent. Delivery starts after the commit, from the same store as events, with the same retry rules.
- **A key belongs to a tenant** (or to the host when the call has no tenant) and is kept at least 7 days. Queuing a message with a key already used in that tenant queues nothing and is not an error; the first message stays as it was, whatever the second says. Two tenants may use the same key.
- Delivery to the relay is **at least once**. The message carries a `Message-Id` header derived from the tenant and the key by a one-way hash (the key itself never reaches a header), so a repeat is the same message to a receiver. A key MUST NOT contain personal data.
- Queued messages do not reach webhook subscriptions or the audit log as such: they are not events (section 5 lists what is).

## 4. Delivery

- The message is sent by SMTP. With `Mail.Smtp.Security` `starttls` the connection is encrypted with STARTTLS before authentication, the server's certificate is validated against `Mail.Smtp.Host`, and a server that does not offer STARTTLS is refused. Authentication is used when `Mail.Smtp.User` is set.
- **The relay is an outgoing client named `mail`** ([event envelope](events.md), section 9, N1 to N5): the host is resolved, a private, loopback, link-local, unspecified or shared address is refused unless the resolved address lies in the operator's `AllowedNetworks` for the client `mail` ([ADR 0025](../docs/adr/0025-private-networks-for-outgoing-calls.md)), the floor of ADR 0025 is never lowered, the connection goes to the address that passed, and the certificate is checked against the original host name.
- A temporary failure (connection, timeout, a 4xx reply) is retried with the outbox's backoff and attempt limit. A permanent failure (a 5xx reply, a missing sender or relay, or the limit reached) ends the message as failed and is not retried.
- A message that ends as failed or sent keeps its key, status and reason for the retention period (at least 7 days, so the key still blocks a repeat); its recipients (`to`, `cc` and `bcc`), subject, bodies, reply-to and attachments are erased when it ends.

## 5. Events and what is never recorded

The module publishes:

| Event | When | `data` |
|---|---|---|
| `mail.message.sent` | the relay accepted the message | `messageId`, `key`, `recipientCount` |
| `mail.message.failed` | the message ended as failed | `messageId`, `key`, `recipientCount`, `reason` (a code from a closed list: `relay-unavailable`, `rejected`, `not-configured`, `refused-address`, `tls-required`) |

For a message queued with no tenant the events are `mail.host-message.sent` and `mail.host-message.failed`, without `tenantid`, as for the webhooks module ([example manifest](examples/mail.module.json)).

- **Never recorded.** A recipient address (of any list), a subject, a body, a reply-to or sender address, and the name, type, size or content of an attachment MUST NOT appear in logs, traces, events, audit entries, error responses or exception messages. A delivery's log line names the message id, the key and the outcome. A key is chosen by the caller and MUST NOT contain personal data; the contract says so, and the implementation cannot check it.
- A change of a mail setting is audited as any setting change; the password with `redacted` `true` and no values.

## 6. Conformance

The category **mail** runs when the deployment claims `mail` ([conformance README](conformance/README.md)). The deployment is configured with the suite's mail catcher ([`conformance/mail-catcher`](../conformance/mail-catcher)) as its relay (`Mail.Smtp.Security` `none`, in a deployment that runs in development mode, and the catcher's address allowed for the client `mail`) and with a known sender address, and offers one **test-only operation** (the fixtures' `mail.path`) that queues a message through the mail sender in a unit of work: it commits the unit of work, or abandons it when the body has `"rollback": true`, and answers `202`; a message that breaks section 1 gets `400 Eolent.Validation`. No package maps it: a **conformance host** (the stack's sample project, which is never published) maps it itself, outside `/api/`. It needs a signed-in tenant principal, takes no sender (the `From` is the settings' and cannot be changed or bypassed), queues through the same mail sender as every module, and the host MUST refuse to start with it when its environment is Production.

The suite checks that:

- a queued message arrives once, with the envelope sender and `From` header of the configured sender, the recipients, a `Message-Id` and the subject;
- a second message with the same key in the same tenant queues nothing and the first message is not replaced, and the same key in another tenant is another message;
- a unit of work that is abandoned sends nothing;
- a subject with a line break and an invalid address are refused with `400 Eolent.Validation` and nothing arrives.

A deployment that claims **`mailRich`** as well (it also claims `mail`) accepts `cc`, `bcc` and `attachments` on the same operation, and the suite checks that a copy reaches its recipient and is shown in the `Cc` header; that a blind copy reaches its recipient and its address appears in no header; that an attachment arrives with its name and content; that more than 50 recipients in all, an invalid copy address, an attachment name with a path, a double quote, a line break or 256 characters, attachments of more than 10 MiB together; that an address in two lists is sent once; and a sixth attachment are refused with `400 Eolent.Validation` and nothing arrives.

That STARTTLS is required and the certificate checked, that the relay goes through the address check, that the password is never returned or logged, that a tenant sender outside `Mail.Sender.TenantDomains` is ignored, and that no address or body appears in a log, are tested in each implementation's own tests.

## 7. Inbound mail

Mail that arrives is received by an incoming webhook ([events contract](events.md), section 10; [ADR 0035](../docs/adr/0035-inbound-mail.md)). The endpoint is the module's own, outside the user API's authentication, and the helper does everything section 10 lists before the handler runs. This section adds what is specific to mail.

**The neutral inbound message** is the `data` of a notification `{"type": "mail.received", "data": ...}`:

| Field | Meaning |
|---|---|
| `messageId` | the message's own id (its `Message-ID`), required; the helper claims it as the event id |
| `inReplyTo` | optional, the id of the message this one answers |
| `references` | optional list of message ids of the thread |
| `from` | `{ "address", "name"? }`, required |
| `to`, `cc` | lists of `{ "address", "name"? }`; `to` has at least one |
| `subject` | text, may be empty |
| `text`, `html` | the bodies, each optional |
| `receivedAt` | when the mail system received it, an ISO 8601 instant, required |
| `attachments` | required, may be empty; each has `name`, `contentType`, `size` (bytes) and `contentBase64`, which is **absent** for an attachment that was not kept (ADR 0035 decision 5) |

A **provider adapter** maps one provider's payload to this message; a handler registers for the tenant's inbound mail and receives only the neutral message. A message that is not valid (missing id, no sender address, no recipient, an unreadable date, an attachment without name, type or size) is refused with `400 Eolent.Validation` and has no effect.

**Verifying the sender** is one of three modes of the helper: Standard Webhooks, a configured HMAC scheme, or **Basic credentials**. In the Basic mode the credential is compared in constant time with a secret setting read in the tenant set by the endpoint; a wrong, missing or malformed credential, or a wrong user, is `401`; the event id is the message's `messageId`; the credential is read only from the `Authorization` header, never from the path or query string; and the endpoint is served over TLS only (each implementation's own tests check this, as section 6 says of STARTTLS, since the suite cannot). The credential and every part of the message are never recorded ([ADR 0035](../docs/adr/0035-inbound-mail.md) rule 1).

**Conformance.** A deployment that claims **`inboundMail`** (it also claims `incomingWebhooks`) provides the endpoint named in the fixtures, and the suite checks that a verified message is handled once and the same message id again, under a new delivery id, has no second effect (the message id is the event id in every verification mode; the claim is per endpoint, as the helper keys every event by endpoint, tenant and event id); that a wrong signature is `401` and changes nothing; that a message that is not a neutral inbound message is `400` and changes nothing; and that a message with an attachment whose content is left out is accepted. A deployment that also claims **`inboundMailBasic`** provides a second endpoint verified by an HTTP Basic credential, and the suite checks that the right credential is handled once by message id, and that a wrong password, no credential and a wrong user are `401` and change nothing.

