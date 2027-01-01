# MongoDB

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines the optional `mongodb` package: a connection to a MongoDB database of the deployment, for content and documents **beside** the relational data, in which every access is limited to the current tenant. It builds on the [tenancy contract](tenancy.md) and the [event envelope](events.md). The decision behind it is [ADR 0055](../docs/adr/0055-mongodb.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

**What it is not.** It is not a second way to store entities. Entities, their operations, the manifest, audit, soft delete, events, import and load stay with the relational database. There are no screens, no HTTP operations and no permissions in this package: documents and queries are written by hand, and the module that uses them publishes its own operations.

## 1. Configuration and connection

The configuration is the deployment's, never a tenant's; no API operation reads or changes it.

| Value | Description |
|---|---|
| Connection string | Where MongoDB is and how to sign in. It is a secret of the deployment, kept like the connection string of the relational database. It MUST NOT be logged, returned, or put into an error message or a health response |
| Database | The one database the application uses |

- In every host environment other than development the connection MUST use TLS. An application configured there without it MUST NOT start.
- An application with the package and a missing or unreadable configuration MUST NOT start.
- The application MUST start and serve requests when MongoDB cannot be reached; an access then fails.
- Readiness (`GET /health/ready`) reports not ready with the reason `mongodb_unreachable` while the database does not answer; the check waits a bounded time, a few seconds, and then counts as no answer. Liveness is not affected.

The server is the deployment's own. Eolent neither ships nor hosts MongoDB.

## 2. The tenant collection

A module reaches a collection only through a **tenant collection**. It is the only supported way.

**The field.** Every document has the field `tenantId`, a UUID in the standard binary form (BSON binary subtype 4). The tenant collection writes it from the current tenant. Documents have a UUID in `_id`, which the tenant collection always gives and which SHOULD be time-ordered (UUIDv7). A caller MUST NOT choose it, and an insert that carries one is refused: MongoDB keeps `_id` unique across all tenants, so a duplicate-key error on a chosen id would tell that a document of another tenant has it ([tenancy](tenancy.md)).

**Without a tenant** every operation MUST fail before anything is sent to the database. There is no operation over all tenants. Work of a job or an event handler runs in the scope of one tenant, as for the relational data.

**Rules.**

- **Read and count**: the condition on `tenantId` and the caller's filter are combined with `$and`, so that the caller's filter cannot widen it.
- **Insert**: `tenantId` is set to the current tenant in the binary form above. A document that already carries a `tenantId` is refused when it is any other value or BSON type, the current tenant's UUID in another form included.
- **Replace**: only a document of the current tenant is replaced. The replacement keeps the stored `tenantId`: a `tenantId` that it carries is accepted only when it is the current tenant's UUID in the binary form above, and any other value or BSON type is refused, as for an insert.
- **Update and delete**: the condition is added as for a read. An update that writes, removes or renames `tenantId`, or renames another field to it, is refused. An update written as an aggregation pipeline is refused.
- **Upsert** is not offered.
- **Filters** that run code on the server (`$where`, `$function`, `$accumulator`) are refused, in any place of a filter, an update or a pipeline.
- **Aggregation**: the collection puts the condition on `tenantId` as the first stage. Only these stages are allowed: `$match`, `$project`, `$addFields`, `$set`, `$unset`, `$group`, `$sort`, `$skip`, `$limit`, `$unwind`, `$count`, `$replaceRoot`, `$replaceWith`, `$facet`, `$bucket`, `$bucketAuto`, `$sortByCount`, `$sample`, `$redact`. The stages inside `$facet` follow the same list. Every other stage is refused, because it can read or write outside the tenant's documents (for example `$lookup`, `$unionWith`, `$out`, `$merge`, `$graphLookup`).
- **Indexes**: the collection creates them, with `tenantId` as the first key. A unique index is therefore unique within a tenant.

A refused call fails with an error and has no effect. The raw collection, database and client of the driver are not offered.

**What the collection does not do.** No audit entries, no soft delete, no events, no optimistic concurrency, no migrations. A module that needs one of these for a kind of data keeps that data in the relational database.

A name of a collection SHOULD begin with the name of the module and an underscore.

## 3. One change in two databases

A change that spans the relational database and MongoDB is **not one transaction**. A module MUST NOT rely on both being written together. The pattern is: the relational change publishes an event through the outbox, and a handler of that event writes the document. The handler MUST be safe to run again, since an event is delivered at least once ([events](events.md)): it keeps the key of what it wrote in a property of the document with a unique index, not in `_id`.

## 4. Personal data

What a module keeps in MongoDB is outside the relational data layer: erasure, retention, export and backup of it are the application's. The documentation of a deployment says so where it describes erasure.

## 5. Code that takes the driver

Code that uses the driver's client, database or collection directly passes by the filter. An implementation MUST ship a **build check** that refuses such use in the layer packages of a module ([ADR 0004](../docs/adr/0004-naming-and-versioning-conventions.md)). Code outside the module layers, such as the host, is left to review. The check is a guard against mistakes, not a security boundary: code of the application can always reach the server it has the password of.

## 6. What an implementation tests

Against a real MongoDB server, with two tenants A and B and documents of A:

1. B reads, counts and aggregates nothing of A's, also with a filter that names A's `tenantId` or a document id of A, and with `$or` around it.
2. B updates, replaces and deletes nothing of A's; A's documents are unchanged.
3. An insert or replace that carries a `tenantId` other than the current tenant's UUID in the binary form is refused, so is an update that writes, removes or renames `tenantId`, and so is an insert that carries an `_id`.
4. Every refused stage and operator of section 2 is refused, also inside `$facet`.
5. Without a tenant every operation fails.
6. A unique index accepts the same value in two tenants and refuses it twice in one.

An implementation MUST also give applications a **test kit** that runs checks 1, 2 and 5 on a document type and collection of their own. The kit takes the connection string of a server that the application provides. It starts no server and names no server image ([ADR 0055](../docs/adr/0055-mongodb.md)).

There is no category in the [HTTP conformance suite](conformance/README.md): the package has no HTTP surface.

## 7. Not included

- Entities stored in MongoDB, `entity add` for it, and screens.
- A choice between MongoDB and the relational database for entities.
- Transactions of MongoDB, change streams, GridFS, search and vector search.
- One database or cluster per tenant.
- Operations over all tenants.
