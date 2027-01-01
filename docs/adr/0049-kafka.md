# ADR 0049: Kafka, as an optional module

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Companies that run Apache Kafka expect an application to publish what happens in it to a topic and to react to what other systems publish. The platform already has events in the CloudEvents envelope, written through an outbox, and subscribers in the modules. [ADR 0005](0005-technology-choices-and-dependency-policy.md) left broker integration to an optional module.

## Decision

1. **An optional module on every backend**, free, in packages of its own. No module of an application changes and no core package depends on a Kafka client.
2. **Out first, then in.** The contract is [spec/kafka.md](../../spec/kafka.md).
3. **One topic out, for all tenants**, keyed by tenant and subject, only for systems the operator trusts with all data. Tenants' own systems get webhooks.
4. **A topic in is trusted as a whole, or speaks for one tenant.** A message that names another tenant is refused. Who may write to a topic is the broker's access control.
5. **A message from outside cannot pose as the application**: the application's own event types and `urn:eolent:` sources are refused.
6. **Sending and handling are [queued jobs](0048-queued-jobs.md)**: attempts, the failed list and running again are not built again. What failed is seen and run again in the screens of queued jobs, not in those of webhooks, whose screen is about subscriptions.
7. **No ordering promise, no dead-letter topic, no schema registry** in the first version.
8. **Configuration belongs to the operator**, with the password as a secret setting.

## Libraries

| Stack | Library | Licence | On the allowed list of ADR 0005 |
|---|---|---|---|
| .NET | `Confluent.Kafka` 2.16.0 | Apache-2.0 | Yes |
| .NET, brought by it | `librdkafka.redist` 2.16.0: librdkafka (BSD-2-Clause), with code under MIT, BSD, Zlib, ISC, Apache-2.0 and public domain | Several | No: Zlib and ISC are not on the list; accepted for `Eolent.Kafka` only |
| .NET, native code of that package | OpenSSL 3.6 (Apache-2.0), zlib 1.3.2 (Zlib), zstd 1.5.7 (BSD-3-Clause), libcurl 8.x (curl licence); on Windows the Microsoft Visual C++ runtime files | Several | No: Zlib, curl and the Microsoft terms are not on the list; accepted for `Eolent.Kafka` only |
| .NET, installed in the developer's image | Cyrus SASL (`libsasl` of Alpine), CMU licence, BSD style with an acknowledgement | Own licence | No: accepted for Kafka only; not shipped by Eolent |
| Kotlin | `org.apache.kafka:kafka-clients` 4.4.0 | Apache-2.0 | Yes |
| Kotlin, brought by them | `at.yawk.lz4:lz4-java` 1.11.2, `org.xerial.snappy:snappy-java` 1.1.10.7, `io.micrometer:micrometer-observation` 1.18.0 | Apache-2.0 | Yes |
| Kotlin, native code in `snappy-java` | Snappy, Bitshuffle, and parts of `libstdc++` and `libgcc` of GCC (GPL-3.0 with the GCC Runtime Library Exception 3.1) | Several | No: GPL-3.0 with the exception is not on the list; accepted for `eolent-kafka` only |
| Kotlin, brought by them | `com.github.luben:zstd-jni` 1.5.7-17 (BSD-2-Clause), `org.slf4j:slf4j-api` 2.0.20 (MIT) | BSD, MIT | Yes |
| Tests only | `Testcontainers.Kafka` 4.17.0 and `org.testcontainers:testcontainers-kafka` 2.0.5 (MIT); image `apache/kafka` (Apache-2.0) | | Yes |

Read on 2026-12-30 from the package metadata of NuGet and Maven Central, the version list of Spring Boot 4.2.0, and, for librdkafka, its `LICENSES.txt`, build modules and `vcpkg.json` at tag `v2.16.0`. Which of these parts each native binary really holds must be read from the binaries in the step that adds the package. **The JVM module uses `kafka-clients` without `spring-kafka`.** This record first named both. The module needs one producer and one consumer that records an offset only after the message is stored or refused; the plain client does that, and `spring-kafka` would add a second dependency, its listener containers and error handlers, for nothing the module uses. **The .NET client is `Confluent.Kafka` with `librdkafka.redist`.** On 2026-12-30 the maintainer accepted it and the licences inside it (Zlib, ISC, the curl licence, and Microsoft's Visual C++ runtime on Windows) as a named exception for the optional package `Eolent.Kafka` only, as SkiaSharp got for the PDF; it is written in [ADR 0005](0005-technology-choices-and-dependency-policy.md). No other package may use them. The same day the maintainer accepted the licence of Cyrus SASL for Kafka only: `eolent add kafka` may install `libsasl` in the developer's image, because the Alpine image cannot load the client without it. Eolent does not ship it itself, and the notices of `Eolent.Kafka` give its licence and the credit to Carnegie Mellon University. A client without native code exists (`Dekaf` 1.36.1, MIT); it is young (first releases in 2026) and was not chosen.

**The codec for snappy stays in the JVM package.** The licence metadata of `snappy-java` says Apache-2.0, but its native libraries that are built with GCC hold parts of the GCC runtime libraries. On 2026-12-30 the maintainer accepted GPL-3.0 with the GCC Runtime Library Exception for these parts, for the optional package `eolent-kafka` only, so that a topic compressed with snappy can be read. The package's `THIRD-PARTY-NOTICES.md` says what is inside, and the licence scan of eolent-kotlin names the exception for exactly this package at its accepted version. No other package may use it.

## Consequences

- An application that uses the module needs the jobs module and a broker that the operator runs.
- Erasure does not reach records already on a topic; retention of the topic does.
- A new conformance category, run with a command that writes and reads topics, so the suite needs no Kafka library.

## Alternatives considered

- **Wolverine** (.NET). Rejected for this module: the platform already has the outbox, subscribers and retries that it would bring a second time.
- **A broker abstraction for RabbitMQ and cloud queues.** Rejected until someone needs one.
- **A topic per tenant.** Rejected for the first version: topics would have to be created as tenants are.
- **Change data capture.** Rejected: it publishes tables, not what happened.
