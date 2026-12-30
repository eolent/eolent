# Event envelope

> **Status:** draft `0.1`. Everything here can change until the first release.

This profile defines the envelope of an Eolent event: the attributes every event carries, how tenant and trace context travel with it, and the delivery rules consumers can rely on. It is a profile of [CloudEvents 1.0](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md). It does not define a transport or a message broker; those are implementation choices ([ADR 0005](../docs/adr/0005-technology-choices-and-dependency-policy.md)). It builds on the [module manifest](module.schema.json) (`events`), the [tenancy contract](tenancy.md) and the [audit log contract](audit.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Event types

The `type` of an event is the event `name` declared in the publishing module's manifest, for example `identity.user.created`. Rules:

- the name is lowercase, dot-separated, as the manifest schema requires. By convention it is the module's manifest name, then the entity in lowercase, then a past-tense verb: `identity.user.created`, `billing.invoices.invoice.paid`
- only the module that declares an event as `publishes` may publish it, with one exception: the platform publishes the audit events of the [audit log](audit.md), `audit.entry.recorded` and `audit.host-entry.recorded`, on behalf of whichever module made a change, within that module's unit of work. The audit module owns these types and declares them, so their `source` is `urn:eolent:module:audit`, and their names begin with `audit.`. For every other event the name begins with the manifest name of the publishing module followed by a dot (`user-admin.user.created`, `billing.invoices.invoice.paid`)
- an event type is stable. Adding optional properties to `data` is compatible. Any other change to `data` is breaking and is published as a new type that ends in a version segment, for example `identity.user.created.v2`. Each type, including every `.vN` type, has its own `events` entry in the manifest. Both types are published during a deprecation period set by the module and stated in the module's documentation; 0.1 has no manifest field for it

## 2. Attributes

Events use the CloudEvents attributes below. "Required" is stricter than CloudEvents where noted.

| Attribute | Type | Required | Description |
|---|---|---|---|
| `specversion` | string | yes | `1.0` |
| `id` | string | yes | A UUID, unique per event. With `source` it identifies the event; a redelivery carries the same `id` |
| `source` | URI reference | yes | `urn:eolent:module:` followed by the module's manifest name, for example `urn:eolent:module:identity` |
| `type` | string | yes | The event type (section 1) |
| `time` | timestamp | yes (CloudEvents: optional) | When the change that caused the event was committed, or, for an event with no change (a denied attempt, a read or a tenant switch in the audit log), when the action happened, [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339) in UTC |
| `datacontenttype` | string | yes | `application/json` |
| `dataschema` | URI | no | The schema of `data`, from the `dataSchema` of the manifest event. It MUST be an absolute URI: a relative manifest path is resolved against a schema base URI that the deployment configures, and a deployment where any module uses a relative `dataSchema` MUST configure one |
| `subject` | string | no | The identifier of the entity the event is about, when there is one |
| `data` | object | yes (CloudEvents: optional; an event with no facts carries `{}`) | The payload. A JSON object, valid against the declared `dataSchema` |

An event carries only the attributes in this document (including the optional `tracestate`, listed in section 3) and, in addition, extension attributes that a module defines for its own events. The names of module-defined attributes begin with the module's manifest name with dots and hyphens removed, for example `identityscope`; a module-defined name MUST NOT equal any attribute name defined by CloudEvents or by this document (for example `tenantid`), and modules whose names reduce to the same prefix MUST NOT define attributes with the same name. Attribute names follow CloudEvents: lowercase letters and digits only. Consumers MUST ignore attributes they do not know.

## 3. Context extensions

These extension attributes carry the context of the request or job that caused the event. They have the same meaning as the corresponding fields of the [audit log](audit.md), under names that CloudEvents requires to be lowercase letters and digits:

| Event attribute | Audit field |
|---|---|
| `tenantid` | `tenantId` |
| `actortype`, `actorid` | `actor.type`, `actor.id` |
| `onbehalfof` | `onBehalfOf.id` (the `type` is always `user`) |
| `traceparent` | `traceId`: the audit `traceId` equals the trace id inside `traceparent`; the other `traceparent` fields (parent id, flags) have no audit counterpart |

The attributes are:

| Attribute | Type | Required | Description |
|---|---|---|---|
| `tenantid` | string (UUID) | yes, except for events about data that is not tenant-scoped | The tenant the event concerns ([tenancy contract](tenancy.md)). Absent only for events about data that is not tenant-scoped, such as host administration |
| `traceparent` | string | yes | The [W3C trace context](https://www.w3.org/TR/trace-context/) of the causing request or job. It follows the CloudEvents distributed tracing extension. `tracestate` MAY accompany it |
| `tracestate` | string | no | The W3C `tracestate` that accompanies `traceparent` |
| `actortype` | string | yes | `user`, `agent` or `system`, as for the audit `actor` |
| `actorid` | string (UUID) | for `user` and `agent` | The principal that caused the event |
| `onbehalfof` | string (UUID) | when `actortype` is `agent` | The id of the user the agent acted for. Absent otherwise |

An event is about data that is not tenant-scoped when its manifest `events` entry names an `entity` of the module whose `tenancy` is `none`. Every published event declares an `entity`, and an entity the module does not declare is a manifest error that the validation and the conformance suite reject. The manifest decides the classification, and an event whose entity is declared with `tenancy` `none` has no `tenantid`. Only when an implementation meets an event with an undeclared entity at run time, which is not a conforming state, does it treat it as tenant-scoped, so that a mistake never drops `tenantid` from tenant-scoped data. An event about host-level data names an entity whose `tenancy` is `none`. An entity whose `tenancy` is `boundTenant` is tenant-scoped data: its events carry its bound tenant as `tenantid` ([tenancy contract](tenancy.md) section 4). `tenantid` is thus present on every event except those about data that is not tenant-scoped, and a conformance check covers both cases (section 8).

## 4. Data

- `data` is a JSON object described by the `dataSchema` of the manifest event. An event without a `dataSchema` is not conformant in 0.1 if it carries data other than an empty object
- `data` SHOULD carry the facts a consumer needs, not a copy of the whole entity. This is a rule for event payloads, separate from the change-set redaction in the [audit log](audit.md). It MUST NOT contain a property that the audit log redacts: any property whose name ends with `password`, `secret`, `token`, `apikey` or `privatekey` (compared without case), and any property the entity lists in `sensitiveProperties` in the manifest. An implementation MAY exclude more
- property names are `camelCase`, timestamps are RFC 3339 in UTC, and identifiers are strings, as in the [API conventions](api-conventions.md)

`data` can contain personal data, such as the email address in the example below. It is subject to the same tenant isolation as any tenant-scoped data, and the deployment decides which fields are published.

Example:

```json
{
  "specversion": "1.0",
  "id": "a1b2c3d4-0000-4000-8000-000000000001",
  "source": "urn:eolent:module:identity",
  "type": "identity.user.created",
  "time": "2026-11-19T09:30:12Z",
  "datacontenttype": "application/json",
  "subject": "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  "tenantid": "6b1f0f7e-3b0e-4b8c-8f6f-1a2d6f7c9e10",
  "traceparent": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
  "actortype": "user",
  "actorid": "2c4e6a80-1f3b-4d5c-8e7a-9b0c1d2e3f40",
  "data": { "email": "jana@example.com", "displayName": "Jana Novakova" }
}
```

## 5. Delivery

- **A load publishes none.** A [load](load.md) of old data publishes no event of a module for what it writes; its audit events are not delivered to webhooks.
- **Atomic with the change.** An event caused by a change is recorded in the same unit of work as the change (a transactional outbox or an equivalent): either both are committed or neither is. An event whose data depends on a value the save computes (a document number from a gap-free series) is built after that value exists and before the commit, still in the same transaction. A change that is rolled back publishes nothing, and a committed change that declares the event always publishes it
- **At least once.** An event can be delivered more than once. Consumers MUST be idempotent and can detect a repeat by `source` and `id`
- **No ordering guarantee.** 0.1 gives no ordering across events. Consumers that need an order use `time` and `subject` and tolerate gaps
- **Tenant context.** A consumer that handles an event with `tenantid` MUST set the tenant context to that tenant before touching tenant-scoped data, and, as the [tenancy contract](tenancy.md) requires, has no ambient tenant otherwise. An event handler that needs a tenant and receives an event without `tenantid` fails and does not guess one
- **Isolation.** An event with a `tenantid` MUST NOT be delivered to a subscriber configured for another tenant, including webhook subscriptions or tenant-specific queues

## 6. Encoding

Events are exchanged as CloudEvents in the JSON structured mode: media type `application/cloudevents+json`, with the attributes above as top-level members and `data` as a JSON object. Transports MAY use the CloudEvents binary mode where they define one (for example the HTTP binding), with the same attributes. How events reach consumers in-process or through a broker is not part of this profile; webhooks are defined in section 9, and the optional Kafka module in [kafka.md](kafka.md).

## 7. AsyncAPI

The manifest remains the source of truth for what a module publishes and subscribes to. A module MAY also publish an [AsyncAPI](https://www.asyncapi.com/docs/reference/specification/v3.0.0) 3.0 document generated from its manifest, with one message per event, for tools that read AsyncAPI. It is informational in 0.1: the conformance suite does not check it, and where it differs from the manifest the manifest wins.

## 8. Conformance

The conformance suite will observe published events through a means the implementation provides for conformance runs. That mechanism is not defined yet; it is defined with the conformance runner (planned), and until then these checks cannot be run. Once it exists, the suite checks that:

- every observed event has the required attributes, `specversion` `1.0`, a `source` that matches its module, a `type` that the manifest declares as published, and `data` valid against the declared `dataSchema`
- after de-duplicating by `source` and `id`, a change that declares an event produces exactly one such event, with the `tenantid`, `actortype`, `actorid` (for `user` and `agent` actors) and `traceparent` of the request, and, when a request caused the event, the `traceparent` trace id equals that of the request's own `traceparent` header
- an agent acting for a user produces events with `actortype` `agent` and `onbehalfof` set to the user
- a change that is rolled back publishes no event
- events about tenant-scoped data carry `tenantid`, events about data that is not tenant-scoped have none, and an event for tenant A is never delivered to a subscriber of tenant B
- a redelivered event keeps the same `id`
- the published event types are exactly those the manifest declares, and every `entity` named by a manifest event is declared in that module's `entities` (the validation of the manifests in this repository checks the same)

## 9. Webhooks out

The platform module `webhooks` ([example manifest](examples/webhooks.module.json), [ADR 0021](../docs/adr/0021-webhooks-in-and-out.md)) delivers events to HTTP receivers outside the application.

**Subscriptions.**

| Property | Description |
|---|---|
| `url` | The target. `https` outside development |
| `eventTypes` | Event types to deliver: exact `type` names, or a prefix ending in `.*` (`billing.*`) |
| `active` | `false` when paused by a person or after repeated failures |
| `secretSetAt` | When the signing secret was last generated. The secret itself is never returned after the response that generated it |

- `WebhookSubscription` is tenant-scoped: it receives only events whose `tenantid` is its tenant, managed with the tenant permission `Webhooks.Subscriptions.Manage`. `HostWebhookSubscription` is not tenant-scoped: it receives only events without `tenantid`, managed with the host permission `Webhooks.HostSubscriptions.Manage`. A tenant principal never sees a host subscription.
- **The signing secret** is generated by the server: at least 24 random bytes, in the Standard Webhooks form `whsec_<base64>`. It is returned only in the response of the operation that creates the subscription or rotates its secret, and is stored encrypted the same way as a secret setting ([settings contract](settings.md), section 2), but as a column of the subscription, not as a setting. A rotation keeps the previous secret valid for an overlap that the deployment configures (default 24 hours).
- **Addresses.** The host of `url` is resolved when the subscription is created and before each request; a private, loopback, link-local or unspecified address (IPv4 and IPv6, including IPv4-mapped IPv6) is refused with `400 Eolent.Validation` at creation and fails the delivery later. The connection MUST use the address that passed the check (the resolved address is pinned for the connection, with the original host name in the `Host` header and for TLS), so a name that resolves differently a second time (DNS rebinding) cannot reach an internal address. Redirects are not followed, so a redirect is never a way to reach another address. A test deployment MAY exempt named addresses (host and port) from this check, for example the conformance suite's webhook receiver; the exemption is empty unless the deployment configures it, and a production deployment MUST NOT configure one.
- **Allowed private networks.** An outgoing client MAY list the private networks it can reach ([ADR 0025](../docs/adr/0025-private-networks-for-outgoing-calls.md)), and the webhooks module does not use the list. (N1) Loopback, link-local (including `169.254.169.254` and `fe80::/10`), unspecified and multicast addresses are refused whatever the list says, and so are the cloud metadata addresses `169.254.169.254`, `fd00:ec2::254`, `100.100.100.200` and `192.0.0.192` even where they fall inside a private class; a list entry that overlaps loopback, link-local, unspecified or multicast addresses, or that is not wholly inside a private class (RFC 1918, `fc00::/7`, `100.64.0.0/10`), MUST stop the host at start-up, while an entry that merely contains a metadata address inside a private class (`fc00::/7`, `100.64.0.0/10`) is accepted and the metadata address is refused at request time. (N2) A call is allowed into a private address only when the **resolved** address lies in the client's list; an IPv4-mapped IPv6 address (`::ffff:a.b.c.d`) is converted to its IPv4 address before it is judged, both against the floor and against the list, and a list entry is always written as plain IPv4 or IPv6 CIDR; a name with several addresses is allowed only when every address is public or allowed, and the connection is pinned to the first allowed address, never to a refused one. (N3) Pinning and `https` outside development are unchanged. (N4) The list MUST come from the deployment's configuration only; no setting, entity, manifest, request or subscription can add to it. (N5) A deployment logs each client that has a list. The exemption above is unchanged: for tests, never in Production.

**Requests.**

- `POST` to `url` with the event in the structured mode of section 6 (`Content-Type: application/cloudevents+json`).
- Signed with [Standard Webhooks](https://www.standardwebhooks.com/): `webhook-id` is the event `id`, `webhook-timestamp` the time of the attempt in Unix seconds, and `webhook-signature` the HMAC-SHA256 signature `v1,<base64>` of `<webhook-id>.<webhook-timestamp>.<body>`. During a rotation overlap the header carries a signature with each valid secret, separated by spaces.
- A `2xx` answer within the timeout (default 15 seconds) is a success. Anything else, a timeout or a refused address is a failure.

**Deliveries.** Each event that matches an active subscription gets one delivery with its own status and attempts. Each failed delivery is retried with exponential backoff for at least 24 hours, counted from its own first attempt; every retry carries the same `webhook-id`, and receivers de-duplicate by it. A subscription is set inactive when all its delivery attempts have failed for a period the deployment configures (default 3 days), counted from the first failed attempt after the subscription's last successful delivery (or after its creation or reactivation, when none succeeded); a success resets the period. When it is set inactive, the module publishes `webhooks.subscription.paused` (tenant subscriptions) or `webhooks.host-subscription.paused` (host subscriptions). A person with the subscription's permission can list deliveries and resend one; a resend carries the same `webhook-id`. Deliveries of one subscription do not delay those of another.

**Conformance.** A subscription of tenant A receives A's matching events and never B's, nor events without `tenantid`; a host subscription receives no event with `tenantid`; the signature verifies with the secret returned at creation; a redelivery carries the same `webhook-id`; a subscription whose `url` resolves to a loopback or private address is refused; the secret is absent from every read of the subscription.

## 10. Incoming webhooks

When an outside service calls the application (a payment gateway, a bank, a carrier), the module that owns the effect receives the call on its own endpoint, outside the user API's authentication, with the incoming-webhook helper of its implementation ([ADR 0021](../docs/adr/0021-webhooks-in-and-out.md), decision 6). Before the handler runs, the helper:

- **limits the body** to a size the endpoint configures (default 256 KiB) while it is read, before anything is buffered for verification: a request whose declared length is over the limit, or whose body grows past it, is answered `413` without reading the rest;
- **sets the tenant** from the endpoint's configuration: a tenant segment in the URL bound to that tenant's registration with the sender, or the module's bound tenant. The registration is kept by the module that owns the endpoint, as a tenant-scoped record (for example the tenant's account with the sender, with its secret in a secret setting) or in the deployment's configuration; a URL segment that matches no registration is answered with the same `401` problem details as a failed verification and not processed, so an unsigned request cannot tell registered segments from unregistered ones. A tenant named only in the body is never used;
- **verifies the sender** on the raw request bytes, never on re-serialised JSON: with Standard Webhooks, or with an HMAC scheme configured by its header name, algorithm and the content that is signed. The secret comes from a secret setting ([settings contract](settings.md), section 2), read in the tenant set by the previous step. When the scheme has a timestamp, a request older or newer than the tolerance (default 5 minutes) is refused. A request that fails verification is answered `401` with no body beyond the problem details and is not processed;
- **claims the sender's event id** (from a configured header or body field, read only after verification) in the store the implementation uses for `Idempotency-Key` ([API conventions](api-conventions.md), section 7). The key is the endpoint, the tenant and the sender's event id, so ids of different senders or tenants never collide. The first request with a key is processed and its response kept; a repeated key returns that response and has no second effect, also while the first is still being processed (then `409` until it ends). Unlike `Idempotency-Key`, the body is not compared: the verified event id alone identifies the notification, so a repeat with a different body also returns the kept response and is logged. Keys are kept at least as long as the sender retries, and at least 7 days;
- **runs the handler** with `actortype` `system` and an `x-component` naming the sender in the audit actor, under the permissions the module grants to that sender's handler, not as a host principal.

The handler verifies, stores and answers `2xx` quickly, and leaves longer work to a job ([jobs contract](jobs.md)) or an event handler, so the sender's timeout never decides the outcome.

**Conformance.** A request with a wrong signature or an expired timestamp is `401` and changes nothing; the same event id twice has one effect; an endpoint bound to tenant A never writes data of tenant B, whatever the body says.
