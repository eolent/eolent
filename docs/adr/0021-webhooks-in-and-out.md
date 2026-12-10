---
id: ADR-0021
rules:
  - id: ADR-0021-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: An endpoint that receives calls from an outside service must verify the sender's signature or shared secret before it processes the request, and must answer 401 without processing when verification fails.
  - id: ADR-0021-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: An endpoint that receives calls from an outside service must take the tenant from the endpoint's configuration, never from the request body alone.
  - id: ADR-0021-R3
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: An outgoing request to an address that a tenant or an operator can set must be refused when the address resolves to a private, loopback, link-local or unspecified address, and the connection must use the address that passed the check, except that a client whose operator lists a private network for it ([ADR 0025](0025-private-networks-for-outgoing-calls.md)) may reach an address inside that network (never the webhooks module, whose subscriber addresses keep the strict check).
---

# ADR 0021: Webhooks in and out

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

An application built on Eolent often has to tell another system that something happened ("an invoice was confirmed") and to accept calls from outside services ("a payment arrived"). The [event envelope](../../spec/events.md) already records every event with the change that caused it and delivers it at least once to in-process subscribers, and it already requires that a webhook subscription of one tenant never receives another tenant's events (section 5). How events leave the application, how a receiver checks that a request came from the application, and how the application checks requests that come in is not specified.

A message broker stays an optional, separate module ([ADR 0005](0005-technology-choices-and-dependency-policy.md)). Webhooks need nothing but HTTP and are what most partner systems accept.

## Decision

1. **Webhooks out are a subscriber of the outbox.** A platform module `webhooks` keeps subscriptions: a target URL, the event types (exact names or a module's prefix), a signing secret and a state. Each event that matches an active subscription gets a delivery, which is retried with backoff and can be resent by a person. A subscription that keeps failing is paused and the module publishes `webhooks.subscription.paused`. A slow or failing receiver does not delay the deliveries to other subscriptions.

2. **Subscriptions are separated like the data.** A tenant's subscriptions are tenant-scoped and receive only that tenant's events. Host subscriptions are managed by host principals only and receive only events without a tenant. Tenant and host permissions are separate.

3. **CloudEvents structured mode, signed with Standard Webhooks.** The request body is the event in the JSON structured mode the envelope already defines. Each request is signed with the [Standard Webhooks](https://www.standardwebhooks.com/) scheme (`webhook-id` is the event `id`, `webhook-timestamp`, `webhook-signature` with HMAC-SHA256), so receivers verify it with existing libraries.

4. **The signing secret is generated and shown once.** Eolent generates the secret when a subscription is created or its secret is rotated, returns it in that response only, and stores it encrypted the same way as a secret setting ([ADR 0020](0020-secret-settings.md)), as a column of the subscription, not as a setting; later reads return only when it was set. Rotation keeps the old secret valid for an overlap period, during which requests carry both signatures.

5. **Outgoing addresses are checked.** Outside development, targets use `https`. A target that resolves to a private, loopback, link-local or unspecified address is refused when the subscription is created and again before each request, the connection uses the address that passed the check (so a second, different answer from DNS cannot redirect it), and redirects are not followed. The same check applies to every outgoing call to an address that a tenant or an operator can set. ([ADR 0025](0025-private-networks-for-outgoing-calls.md) amends this for clients whose operator lists a private network for them.)

6. **Incoming webhooks get a kernel helper.** A module that receives calls from an outside service marks its endpoint with the helper of its stack, which before the handler runs: caps the body size while it is read; sets the tenant from the endpoint's configuration, never from the body alone; verifies the sender's signature (Standard Webhooks, or an HMAC scheme configured by header name, algorithm and signed content) on the raw request body with the secret from a secret setting, and refuses a timestamp outside the tolerance; claims the sender's event id, keyed with the endpoint and that tenant, in the idempotency store, so a repeated notification has one effect; and runs the handler with the `system` actor naming the sender. The handler answers quickly and leaves long work to a job or an event handler.

## Consequences

- The [event envelope](../../spec/events.md) gains sections on webhooks out and incoming webhooks, with their conformance checks.
- Both implementations build the webhooks module (subscriptions, deliveries, signing, address checks, rotation) and the incoming helper. The example manifest `webhooks.module.json` shows the module's permissions, entities, event and operations.
- Receivers see each event at least once and must de-duplicate by `webhook-id`, as subscribers in the application already do by event `id`.
- The payload of a webhook is the event as published, so a module must not put into `data` what a subscriber of the same tenant must not see.
- A broker module, when one is written, uses the same subscriber shape.

## Alternatives considered

- **An Eolent signing scheme.** Rejected: receivers would need code written for Eolent; Standard Webhooks has libraries in many languages.
- **No signature, a secret URL.** Rejected: URLs leak into logs and proxies, and the receiver cannot tell a replay.
- **The CloudEvents binary mode.** Rejected as the default: the structured mode is the encoding the envelope already defines, and one body is easier to sign and to log.
- **Store the signing secret as a setting.** Rejected: a setting has one value per declared name, while each subscription has its own secret.
- **Only a convention for incoming webhooks, no helper.** Rejected: signature checks and replay protection are easy to get wrong, and the idempotency store and tenant rules already exist in the kernel.
