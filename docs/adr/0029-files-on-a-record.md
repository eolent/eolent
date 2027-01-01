---
id: ADR-0029
rules:
  - id: ADR-0029-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.kt']
    text: This rule is only about code that serves content stored by the files module. An HTTP operation that returns the content of a stored file must first read the record the file belongs to, with that record's permission and tenant rules, and must never find a file by the file's id alone. The operation that serves the public copy of a published picture by its random token (ADR 0053) is the one exception to reading the record with a permission.
  - id: ADR-0029-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.kt']
    text: This rule is only about code that stores content for the files module. A name given by the person who uploads a file must never become part of a storage path or key; the storage key is made of the tenant id and a random id only.
  - id: ADR-0029-R3
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.kt']
    text: This rule is only about code that serves content stored by the files module. A response with the content of an uploaded file must carry Content-Disposition attachment and X-Content-Type-Options nosniff, so that no uploaded file is rendered as a page of the application. The copy of a picture that was encoded again for publishing (ADR 0053) is not an uploaded file.
---

# ADR 0029: Files on a record

- **Status:** Accepted
- **Date:** 2026-12-16
- **Amended:** 2026-12-30 by [ADR 0053](0053-public-images.md): a published picture is read without a signed-in person, as a re-encoded copy.

## Context

People attach documents to the records of a business application: the signed PDF of a contract, the receipt of a request. [ADR 0003](0003-free-and-commercial-boundary.md) lists file storage as a free platform module, and [ADR 0006](0006-tenant-isolation-modes.md) says that its paths key on the tenant, but the specification has no contract for it and no implementation has it.

An upload is content from a stranger that the application later serves from its own address to somebody else. It also lives outside the database, so it can be lost or left behind when the two are not handled together.

## Decision

1. **A platform module `files` and operations that belong to the record.** The module owns the table of files, the storage, the limits and the cleanup. It offers no operation that finds a file by its id alone. The operations to list, add, download and remove are part of the module that owns the record, nested under the record.
2. **The record's rules are the file's rules.** Every file operation first reads the record as its _Get_ does. Who may read the record may list and download; who may update it may add and remove. There is no permission for files in this version.
3. **Content never changes.** Another version of a document is another file. Adding or removing a file does not change the `version` of the record.
4. **Content first, then the row.** The content is stored under the tenant id and a random id, then the row is committed in a unit of work with its audit entry and event. Content without a row is removed by a cleanup.
5. **Content outlives its row by at least 7 days**, whatever removed the row, so a backup that takes the database first and the files second is complete.
6. **Storage is an interface** with two implementations: a folder, and a store that speaks the S3 protocol. Outside development an application does not start when no place is configured.
7. **Always a download.** Content is never served in a way that a browser renders as a page of the application. A client may show PDF and raster pictures from memory.
8. **Allowed types and a maximum size** are settings of the deployment. Scanning for malware is an interface that a deployment can implement; none is included.
9. **Opening a file is audited.** Each opening writes a `read` entry before the content is released, by a person or by code. This does not depend on `auditReads`, which covers every get and list of an entity and which no implementation supports yet.
10. **Two events**, `files.file.added` and `files.file.removed`, carry what describes the file and never its content. Other code of the application opens a file through a service that takes the record and the file's id, never through an HTTP operation. Integrations that copy files to another system build on these two.

The contract is [spec/files.md](../../spec/files.md).

## Consequences

- A record a caller cannot see gives the same `404` for its files, and a later rule about who sees which record covers files without a second rule.
- `multipart/form-data` becomes an allowed request media type for this one purpose ([API conventions](../../spec/api-conventions.md), section 4).
- The backup scripts that the implementations generate cover the folder, and their restore drill compares rows with files. A store with the S3 protocol is backed up by its own means, which the deployment documentation describes.
- A folder fits one machine. A deployment with several hosts uses the S3 protocol or a shared folder.
- Each download costs one audit entry, and fails when the entry cannot be recorded.
- Very large files are not a goal: content passes through the application, not directly between the browser and the store.
- An application is responsible for scanning. The documentation of each implementation says that no scanner is included.

## Alternatives considered

- **A general `/files/{id}` operation with its own permission.** Rejected: the permission on a file would not follow the record, and every later rule about who sees a record would need a copy for files.
- **Content in the database.** Rejected as the default: backup becomes one step, but the database grows large and slow to restore. The interface does not exclude it.
- **Short-lived links straight to the store.** Deferred: faster for very large files, but the download then passes by the permission check at that moment and the audit entry, and works with one kind of store only.
- **The owning module keeps a table of its own for its files.** Rejected: limits, cleanup, storage keys and the serving rules would be repeated, and one wrong copy is a security problem.
- **A separate permission to add and remove files.** Deferred: one more thing to assign and forget. It can be added later without breaking a client.
