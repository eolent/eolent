# ADR 0055: MongoDB beside the relational data

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

[Architecture](../architecture.md) said: no document or NoSQL stores initially; they change the repository and query model and are a separate decision. This is that decision.

Some applications keep content or large documents in MongoDB, or already have it. They need it next to the relational data, with the same rule that one tenant never sees the data of another. They do not need Eolent to store its entities there: entities carry a manifest, operations, audit, soft delete, events, import and screens, all built on the relational data layer. Building a second data layer for documents would be a large and lasting cost.

## Decision

1. Eolent gets an optional package for MongoDB, contract in [spec/mongodb.md](../../spec/mongodb.md). It is a **tenant-safe connection**: configuration, health, and a collection wrapper that always filters by tenant. Documents and queries are written by hand.
2. Entities stay in the relational database. There is no `entity add` for MongoDB, no screens, no HTTP operations and no permissions in the package.
3. A change in both databases is not one transaction. The pattern is an event from the relational change and a handler that writes the document.
4. The wrapper is the supported way. A build check refuses direct use of the driver in module layers, and a test kit lets an application prove the isolation of its own collections.
5. The package is free, as the rest of the framework. It is released for both backends.
6. The server is the deployment's own. Eolent does not ship, host or link it.

This replaces the line of the architecture overview for document stores, in this scope only. Another NoSQL store, or entities in MongoDB, are still separate decisions.

## Libraries

| Library | Licence | On the allowed list of [ADR 0005](0005-technology-choices-and-dependency-policy.md) |
|---|---|---|
| MongoDB.Driver, MongoDB.Bson (.NET) | Apache-2.0 | yes |
| DnsClient | Apache-2.0 | yes |
| SharpCompress, ZstdSharp.Port | MIT | yes |
| Snappier | BSD-3-Clause | yes |
| MongoDB Java driver | Apache-2.0 ([ADR 0014](0014-kotlin-spring-implementation.md)) | yes |

The **server** is under the Server Side Public License (SSPL), which is not a permissive licence. Eolent does not distribute it: the package talks to a server that the deployer chooses and is responsible for, as with the other infrastructure services. On 2026-12-30 the maintainer accepted the public server image `mongo:8.0` for the tests and CI of the code repositories only: who runs them accepts the server's terms for it. Eolent never ships the image and never names it in a compose file or another file that a user of Eolent gets. The test kit that applications use takes the connection string of their own server: it starts none and names no image. A deployer checks those terms, above all when they offer MongoDB itself to others as a service.

## Consequences

- A module that keeps data in MongoDB has no audit, soft delete, events or erasure for that data from Eolent.
- The tenant filter is a property of the wrapper, not of the database. Code that goes around it is not protected.
- The package has to follow the driver's major versions.

## Alternatives considered

- **Entities in MongoDB** (`entity add` with a document store, with screens): rejected. It doubles the data layer and every feature on it.
- **Nothing**, with a note that an application may add the driver itself: rejected. Tenant isolation is the part that is easy to get wrong.
