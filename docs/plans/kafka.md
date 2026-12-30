# Plan: Kafka module

The contract is [spec/kafka.md](../../spec/kafka.md), the decision [ADR 0049](../adr/0049-kafka.md). It needs [queued jobs](work-queue.md) in the same stack first. Each step is one pull request.

| Step | Repository | What | Done when |
|---|---|---|---|
| K0 | hub | The contract, the example manifest, the conformance categories *Kafka out* and *Kafka in*, the stub and the self-test | Merged |
| K0 (decision) | hub | The maintainer decides on the licences of the .NET client's native part; ADR 0005 is amended | Decided 2026-12-30: accepted for `Eolent.Kafka` only |
| K1 (.NET, 1) | eolent-dotnet | Package `Eolent.Kafka`: configuration, connection, the secret setting, licence check and third-party notice. Nothing is sent yet | The application starts with and without a broker |
| K1 (.NET, 2) | eolent-dotnet | Out: subscriber, stored message, job `Kafka.Messages.Send` | *Kafka out* passes against a real broker |
| K2 (.NET) | eolent-dotnet | In: consumer, the rules of section 3, the claim of `source` and `id`, job `Kafka.Messages.Handle` | *Kafka in* passes; the refusal of another tenant has its own test |
| K3 (.NET) | eolent-dotnet | `eolent add kafka`, a broker in the development compose file, documentation with the trust and erasure notes | A new application publishes its first event |
| K1 to K3 (Kotlin) | eolent-kotlin | The same steps with Spring for Apache Kafka, on PostgreSQL and MySQL | The same checks |
| R | eolent-react | Nothing: failed messages are in the screens of queued jobs | |
