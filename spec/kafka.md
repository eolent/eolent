# Kafka

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines the optional `kafka` module: it writes chosen events of the application to Apache Kafka topics, and reads topics into events the modules handle. Modules publish and subscribe as before and do not see a broker. It builds on the [event envelope](events.md), the [tenancy contract](tenancy.md), [queued jobs](jobs.md) (section 9) and [secret settings](settings.md). The decision behind it is [ADR 0049](../docs/adr/0049-kafka.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

**Trust.** A topic is for systems that the operator of the application trusts. Whoever can read a topic the application writes to reads the events of **all tenants**; whoever can write to a topic it reads can act in every tenant that topic is for. A tenant's own systems are given [webhooks](events.md) (section 9), not a topic.

## 1. Configuration

The configuration is the deployment's, never a tenant's; no API operation reads or changes it.

| Value | Description |
|---|---|
| Brokers | The addresses to connect to |
| Security | TLS and SASL. `https`-like protection (TLS) is required outside development. The SASL password is a global secret setting, `Kafka.Sasl.Password` |
| Topic out | The one topic the application writes to |
| Event types | The types written: exact names, or a prefix ending `.*`. There is no default and no "everything" |
| Topics in | For each: its name, and either `trusted` (it speaks for any tenant) or one tenant that it speaks for |
| Consumer group | The name under which the application reads |

The application MUST start and serve requests when the brokers cannot be reached; what is to be sent waits, and reading starts when they can.

## 2. Events out

- **With the change.** A chosen event is stored for sending from the outbox and sent afterwards: an event of a change that is rolled back is never written, and a committed one is written **at least once**.
- **Events with a tenant only.** An event without `tenantid` is not written in 0.1.
- **The record.** The value is the event in the structured mode ([event envelope](events.md) section 6), the header `content-type` is `application/cloudevents+json`, and the key is `<tenantid>/<subject>`, or `<tenantid>` for an event without a subject. No order is promised, also not among records of one key.
- **What failed.** Each event to send is one entry of the queued job `Kafka.Messages.Send`, so attempts, giving up, the list of those that failed and running them again are those of [queued jobs](jobs.md). The permission to run them again is `Kafka.Messages.Retry`. An entry is run again with the same event `id`.
- **What is kept.** The module keeps the envelope of an event until it is written and then removes it; an entry that failed keeps it until the entry is removed.

## 3. Events in

A message is a CloudEvent in the structured mode. A deployment MAY turn other formats into one with code of its own, per topic; everything below applies to the result.

**Accepting.** A message is **refused** when:

- it is larger than the configured limit (default 256 KiB), is not a JSON object, or lacks `specversion` `1.0`, `id`, `source` or `type`;
- it has a `data` that is not a JSON object (a string, a number, a boolean or an array). A message without `data`, or with `null`, is accepted and its data is the empty object `{}`;
- it carries `data_base64`. A consumer MUST refuse it and MUST NOT take it for a message without data: the payload would be lost without a trace;
- its `source` begins with `urn:eolent:`, in any letter case and also once percent-encoded characters are decoded, or its `type` is one that a module of the application publishes: what the application says about itself cannot be said from outside;
- on a `trusted` topic it has no `tenantid`, or names a tenant that does not exist or is suspended;
- on a topic of one tenant it names another tenant. Without `tenantid` it is taken to be for the topic's tenant.

A refused message has no effect. The module logs the topic, partition, offset and the reason, never the content, counts it, and goes on. There is no second topic for refused messages in 0.1.

**Once.** `source` and `id` identify a message. A repeat within the configured window (default 7 days) has no effect; the window SHOULD be at least as long as the topic keeps its messages. The claim is made per topic and tenant.

**Handling.** An accepted message is stored as an entry of the queued job `Kafka.Messages.Handle` before the application records that it has read it, so a message that cannot be handled does not hold up the ones behind it: it is tried again, listed when it failed and run again with `Kafka.Messages.Retry` ([queued jobs](jobs.md)). The job hands the event to the modules that subscribe to its `type`, in the message's tenant, with `actortype` `system` and an `x-component` naming the topic in the audit actor. The actor attributes of the message are ignored. A type that no module subscribes to is ignored. The handler is not a host principal.

The stored message is removed when it was handled; a failed one is kept as long as its entry.

## 4. Personal data

What was written to a topic cannot be taken back by the application: it stays until the topic's retention removes it. The operator sets a retention on each topic, and MUST NOT compact the topic the application writes to, since compaction would keep the last record of each key for ever. The documentation of a deployment says so where it describes erasure.

## 5. Not included

Reading the database's changes, a schema registry, Avro or Protobuf, other brokers, a topic per tenant on the way out, ordering, and Kafka as the store of the application's records.

## 6. Conformance

A deployment that claims `kafkaOut` or `kafkaIn` gives the suite a command that writes to and reads from its topics ([conformance suite](conformance/README.md)). The suite checks that:

- out: a change that publishes a chosen event is followed by a record on the topic with the envelope, the `content-type` header, the key and the tenant of the change; a change that is refused writes none;
- in: a message has its effect in its tenant and in no other; the same message twice has one effect; a message without a tenant on a trusted topic, one for another tenant on a tenant's topic, one of a type the application publishes, one with a source of the application (also in another case or percent-encoded), one whose `data` is not an object and one with `data_base64` have none; a message without `data` is accepted. The last three are told apart by the runs of `Kafka.Messages.Handle`, so they are checked where the deployment also claims `jobs`; a message without a tenant on a tenant's topic has its effect in that tenant.

Sending and handling that fail, the start without a broker and the removal of stored messages are tested by each implementation.
