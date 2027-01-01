# Files contract

> **Status:** draft `0.1`. Everything here can change until the first release.

This contract defines how files are attached to a record, who may open them, how content is stored and served, and what the platform module `files` does. It builds on the [API conventions](api-conventions.md), the [permission contract](permissions.md), the [tenancy contract](tenancy.md), the [error format profile](error-format.md), the [event envelope](events.md) and the [audit log contract](audit.md). The decision behind it is [ADR 0029](../docs/adr/0029-files-on-a-record.md), and for public pictures (section 8) [ADR 0053](../docs/adr/0053-public-images.md).

The key words MUST, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

## 1. Operations

The **owning module** is the module of the record, and it declares the operations. For a resource `contracts` in module `contracts`:

| Operation | Method and path | `operationId` | Success | Permission |
|---|---|---|---|---|
| List | `GET /api/v1/contracts/{contractId}/files` | `contractsContractFilesList` | `200` | that of the record's _Get_ |
| Add one file | `POST /api/v1/contracts/{contractId}/files` | `contractsContractFilesCreate` | `201` | that of the record's _Update_ |
| Download | `GET /api/v1/contracts/{contractId}/files/{fileId}/content` | `contractsContractFilesDownload` | `200` | that of the record's _Get_ |
| Remove | `DELETE /api/v1/contracts/{contractId}/files/{fileId}` | `contractsContractFilesDelete` | `204` | that of the record's _Update_ |

- **F1.** Every operation MUST first find the record by the rules of the record's own _Get_: tenant, and any rule about which records the caller sees. A record the caller cannot see is `404 Eolent.NotFound`, the same answer as for a record that does not exist.
- **F2.** A file MUST be found by the record **and** its id. A file that belongs to another record, another entity or another tenant is `404 Eolent.NotFound`.
- **F3.** No operation of any module returns a file, or anything about it, by the file's id alone. The public copy of a picture (section 8) is found by its own random token, which is not an id of anything.
- **F4.** The owning module MAY refuse to add or remove a file in a state of the record in which it refuses an update, with its own error code.
- The list is an ordinary list ([API conventions](api-conventions.md), section 5), sorted by `-createdAt` by default. `createdAt`, `name` and `size` are sortable.
- Adding or removing a file does not change the `version` of the record, and neither operation takes `If-Match`.

A file is represented as:

| Property | Type | Required | Description |
|---|---|---|---|
| `id` | string (UUID) | yes | |
| `name` | string | yes | The name given at upload, cleaned as in section 2 |
| `contentType` | string | yes | The media type by which the content is served, chosen by the server from the extension, never taken from the request |
| `size` | integer | yes | In bytes |
| `createdAt`, `updatedAt` | string (`date-time`) | yes | Equal, because a file does not change |
| `createdBy` | string (UUID) | no | The user who added it. Absent when no user did |
| `createdByName` | string | no | The display name of that user when the file was added |
| `publicUrl` | string (URI reference) | no | The public address, while the file is published as a picture (section 8) |

## 2. Adding a file

- The request is `multipart/form-data` with exactly one part named `file`, which has a file name. Another part, a second file or a missing file is `400 Eolent.Validation` with the pointer `/file`.
- **Order.** Permission and record are checked **before** any content is stored.
- **Name.** The server keeps the last segment of the given name (after `/` or `\`), removes control characters, and refuses a name that is then empty (`Eolent.Validation.Required`) or longer than 255 characters (`Eolent.Validation.TooLong`). The name is data: it MUST NOT be used as a storage path or key.
- **Size.** Content larger than the setting `Files.Upload.MaxBytes` is `413 Eolent.PayloadTooLarge`. The server MUST stop reading at the limit and MUST NOT rely on `Content-Length`. The setting in force when the request arrives is the limit: a lower limit of the web server MUST NOT refuse this operation first. An implementation that cannot raise the server's limit while it runs documents the ceiling and refuses a higher value of the setting. An empty file is `400` with the item code `Files.Upload.Empty`.
- **Type.** An extension that is not in the setting `Files.Upload.AllowedTypes` is `400` with the item code `Files.Upload.TypeNotAllowed`. For `pdf`, `png`, `jpg`, `jpeg`, `gif` and `webp` the first bytes MUST match the type, otherwise `400` with the item code `Files.Upload.ContentMismatch`. The items have the pointer `/file`, and their `detail` SHOULD name the allowed types.
- **Scanning.** When the deployment has a scanner, it sees the content before the row is committed. Content it refuses is `422 Files.Upload.Rejected`. When it cannot answer, the request fails with `503 Eolent.Unavailable`, and the file is not added.
- The operation accepts `Idempotency-Key` ([API conventions](api-conventions.md), section 7). The same body means the same name and the same content; the boundary of the multipart message does not count.
- The answer is `201` with the file and a `Location` header with the address of its content.

A file added by a [load](load.md) of old data follows these rules for name, type, size and scanning, and has no audit entry and no event of its own ([load contract](load.md) section 11.2).

## 3. Serving content

The answer of the download (the public copy of section 8 is served differently):

- MUST carry `Content-Disposition: attachment` with the name ([RFC 6266](https://www.rfc-editor.org/rfc/rfc6266), `filename*` for a name with characters outside ASCII), `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: private, no-store`.
- MUST carry the `contentType` of the file and its `Content-Length`.
- MAY support range requests. A range request is audited like any other.
- The credential is the bearer token, as for every operation. An implementation MUST NOT accept a token or a signature in the address.

A client MAY show the content of `pdf`, `png`, `jpg`, `jpeg`, `gif` and `webp` files from memory. It MUST NOT open any other type as a document of its own origin: a script in an HTML or SVG file would act as the person who opens it.

## 4. Storage

- **The key** of content is made of the tenant id and a random id ([ADR 0006](../docs/adr/0006-tenant-isolation-modes.md)).
- **Order of writing.** The content is stored completely, then the row, its audit entry and its event are committed in one unit of work. A row MUST NOT exist for content that was not stored completely. The row holds the size and the SHA-256 checksum of the content.
- **Removal.** Removing a file removes its row in a unit of work. The content MUST remain for at least 7 days after the row is gone, whatever removed the row: the operation, the deletion of the record, or a later removal of a soft-deleted record for good. This is what makes a backup complete that takes the database first and the content second.
- **The record goes.** Deleting the row of a record removes the rows of its files in the same unit of work, and publishes their events. A soft delete of the record leaves its files in place: they cannot be reached while the record is hidden, and are back when it is restored.
- **The time of removal is kept.** The unit of work that removes a row also records the storage key and the time of the removal, in the database, and this record stays until the content is gone. The storage alone cannot tell the time: content added a year ago and removed today is old by its own date.
- **Cleanup.** The implementation removes content 7 days after the recorded time of its removal. Content with neither a row nor a recorded removal comes from an upload that failed; it is removed 7 days after it was stored. Cleanup MUST NOT remove content earlier, and MUST NOT remove content that has a row.
- **Places.** An implementation offers a folder and a store with the S3 protocol. Outside development the application MUST NOT start when no place is configured.
- **The S3 store.** The key is the tenant id and the random id, under an optional prefix that the deployment may set; nothing else is added. The store is chosen by configuration of the host, not by a setting that a person can change: `Eolent:Files:S3:Bucket` (its presence selects the S3 store; naming both a folder and a bucket MUST stop the application), `Eolent:Files:S3:Endpoint` (for a store that is not AWS), `Eolent:Files:S3:Region`, `Eolent:Files:S3:Prefix`, `Eolent:Files:S3:PathStyle` (default `false`), and the access key and secret key, which are read from the host's configuration or environment and never from the database or a setting. When the keys are not given, the client uses the default credential chain of the platform (a role of the machine). The application checks at start that it can write, read and delete a probe object under its prefix, and MUST NOT start when it cannot. Content is sent in one request when small and in parts when large. An implementation MUST abort a multipart upload it started and could not finish, whatever the reason; parts of an upload that was never completed or aborted (a crash) are not objects and the cleanup cannot list them, so the deployment documentation MUST also show a rule of the bucket that aborts incomplete multipart uploads after 7 days. No link with a token in the address is ever handed to a browser: content always passes through the application ([ADR 0029](../docs/adr/0029-files-on-a-record.md) decision 7).
- **Backup with S3.** The content is not in the database backup. A backup script that an implementation generates MUST say so plainly, and the deployment documentation MUST show how to turn on versioning of the bucket. The cleanup removes content by deleting it; in a versioned bucket that only adds a delete marker and keeps the earlier version as a noncurrent one, so the documentation MUST also show the rule that expires noncurrent versions, at least 7 days after they became noncurrent and no sooner than the oldest database backup that may be restored (a restore needs the files its rows name). That period counts from the cleanup's own delete, which is itself 7 days after the row was removed, so content is kept at least 14 days from the removal of its row. Without the rule the bucket grows without limit; without versioning the 7 days of the removal rule are not kept when the database is restored to an earlier moment. The restore drill can check that the objects named by the restored rows exist.
- **Backup.** The deployment documentation MUST say how the content is backed up and restored with the database. A backup script that an implementation generates MUST cover a folder, taking the database first.

## 5. The module

The module `files` declares the entity `StoredFile`, the two events, the error codes and these settings ([settings contract](settings.md), section 1; [example manifest](examples/files.module.json)):

| Name | `valueType`, `scope` | Default | Meaning |
|---|---|---|---|
| `Files.Upload.MaxBytes` | `integer`, `global` | `26214400` (25 MiB) | the largest file |
| `Files.Upload.AllowedTypes` | `string`, `global` | `pdf,png,jpg,jpeg,gif,webp,docx,xlsx,pptx,doc,xls,ppt,odt,ods,odp,txt,csv,eml,msg,zip` | extensions, comma-separated, compared without case |

The place of the content and its credentials are configuration of the deployment, not settings: they are needed before the database can be read, and no tenant can change them.

A module whose record has files depends on `files`.

**For other code of the application** the module offers a service that opens the content of a file. Its input is **the record and the file's id** (`ownerType`, `ownerId`, `fileId`, as the events of section 6 carry them), within the current tenant; it finds nothing by the file's id alone, as F2 says for the operations. It is for code that has no signed-in person, such as a handler of the events below. It MUST NOT be exposed as an HTTP operation. It checks the tenant and that the file belongs to the record, not a permission: code that acts for a signed-in person MUST first read the record with that person's permissions, as F1 says, and code that acts for nobody answers for who sees the content. It writes the `read` entry of section 7 like a download, with the actor of the calling code (`system` when there is no user).

## 6. Events

| Event | When | `data` |
|---|---|---|
| `files.file.added` | a file was added | `fileId`, `ownerType`, `ownerId`, `name`, `contentType`, `size` |
| `files.file.removed` | the row of a file was removed | the same |

- `ownerType` is the audit resource type of the record (`Contracts.Contract`), and `ownerId` its id.
- `data` never carries content, and never a storage key.
- A file name can contain personal data. It reaches the webhook subscriptions of the tenant that select these events, as any event data does.

## 7. Audit

- Adding and removing a file are the `create` and `delete` entries of `Files.StoredFile`, with `name`, `contentType`, `size`, `ownerType` and `ownerId` in the change set.
- **Every opening of content writes one entry**, through the download operation or the service of section 5 (a read of a public copy, section 8, writes none), with `kind` `read`, `outcome` `succeeded` and the file as its `resource`. It MUST be durably recorded before the first byte of content is released; otherwise the request fails with `503 Eolent.Unavailable`. It does not depend on `auditReads`, and an implementation without support for `auditReads` still writes it. The list of files is not recorded.
- A refused download writes the `denied` entry of the [audit log contract](audit.md), section 1, like any other read.
- An entry never holds content, a checksum or a storage key.

## 8. Public pictures

A picture among the files of a record can be opened by anybody at a public address ([ADR 0053](../docs/adr/0053-public-images.md)).

### 8.1 Declaring

An entity whose records have files MAY declare `publicImages: true` in the manifest. The default is `false`. The module then declares the permission `<Module>.<Plural>.PublishImages`; an implementation refuses a manifest without it, or with `publicImages` on an entity whose records have no files.

### 8.2 Publishing and taking back

The owning module declares, for a resource `products` in module `catalog`:

| Operation | Method and path | `operationId` | Success | Permission |
|---|---|---|---|---|
| Publish a picture | `PUT /api/v1/products/{productId}/files/{fileId}/public-image` | `catalogProductFilesPublish` | `200` with the file | `Catalog.Products.PublishImages` and that of the record's _Update_ |
| Take it back | `DELETE /api/v1/products/{productId}/files/{fileId}/public-image` | `catalogProductFilesUnpublish` | `204` | the same |

- **P1.** The record and the file are found as in F1 and F2.
- **P2.** Publishing a file that is published answers `200` with the same `publicUrl`. Taking back a file that is not published is `204`. Neither takes `If-Match`, and neither changes the `version` of the record.
- **P3.** Only a file whose content is a JPEG or a PNG picture can be published: anything else is `400 Eolent.Validation` with the item code `Files.Public.NotAnImage`. A picture of more than 50 million pixels is refused before it is decoded, with `Files.Public.ImageTooLarge`. The items have no pointer.

### 8.3 The published copy

- **P4.** Publishing decodes the picture and encodes a new copy of the same type. The copy is turned as the orientation of the original says, is in the sRGB colour space, and carries **no metadata** of the original: no EXIF (with the place and the camera), XMP, IPTC, comment, text chunk or embedded thumbnail.
- **P5.** When the longer side is larger than the setting `Files.Public.MaxSide` (`integer`, `global`, default `1600`), the copy is scaled down to it, keeping the proportions. A smaller picture is not scaled up.
- **P6.** The copy is stored like any content (section 4): under the tenant id and a random id, never under the token or a name. It is made once, at publishing. There are no other sizes.

### 8.4 The address

- **P7.** `publicUrl` is `/api/v1/public-images/{token}`. The token is at least 128 bits from a cryptographic random generator, encoded without padding in the URL-safe alphabet of base64, or in hexadecimal. It is not derived from an identifier, a name or the content, and is never given again after its publication ended.
- **P8.** When the deployment sets `Eolent:Files:Public:BaseUrl` (an `https` address without a path), `publicUrl` is that address followed by the path, and on that host name the application answers this operation and nothing else (`404` for every other path). Without it, `publicUrl` is the path alone, on the application's own address.

### 8.5 Serving

The files module declares one operation that needs no token: `GET /api/v1/public-images/{token}`, `operationId` `filesPublicImageGet`, tenancy `none`, no permission.

- **P9.** It answers `200` with the copy, `Content-Type` (`image/jpeg` or `image/png`), `Content-Length`, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cross-Origin-Resource-Policy: cross-origin`, `Cache-Control: public, max-age=<n>` and an `ETag`, where `<n>` is the setting `Files.Public.CacheSeconds` (`integer`, `global`, default `3600`). It sets no cookie. An `Authorization` header changes nothing.
- **P10.** A token with no publication, one whose record is soft-deleted, one of a suspended tenant, and one of an entity that no longer declares `publicImages` are all the same `404 Eolent.NotFound`, which is not cached.
- **P11.** The application limits requests per client address, with a limit that the deployment can set (default 600 a minute), and answers `429 Eolent.RateLimited` with `Retry-After` beyond it. Behind a proxy the address is the one the trusted proxy reports.
- **P12.** A read writes no audit entry and no event.

### 8.6 The end of a publication

- **P13.** Taking back, removing the file, and deleting the record remove the publication **in the same unit of work**; the address answers `404` from then on. The copy's content is removed as section 4 says for any content.
- **P14.** A soft delete of the record keeps the publication; a restore makes the address answer again.
- A cache can answer for up to `Files.Public.CacheSeconds` after that; a deployment with a content delivery network purges it itself. What was already downloaded cannot be recalled. A database restored to an earlier moment brings back what was published then, which the restore documentation MUST say.

### 8.7 Audit and events

- Publishing and taking back are each an `update` entry of `Files.StoredFile` with the change `/public` (`false` to `true`, or back), also when the publication ends because the file is removed. The entry holds neither the token nor the address.
- The events `files.image.published` (`fileId`, `ownerType`, `ownerId`, `publicUrl`) and `files.image.unpublished` (`fileId`, `ownerType`, `ownerId`) are published in the same unit of work.

## 9. Conformance

The category **files** runs when the deployment claims `files` ([conformance README](conformance/README.md)); the fixtures name a resource whose records have files. The suite checks that:

- a file that is added appears in the list with its name, type and size, and its content comes back byte for byte;
- a principal without the record's update permission cannot add or remove, and nothing is stored;
- a record of another tenant is `404` for every operation, and a file asked for under another record is `404`;
- content over the limit is `413`, a type that is not allowed, an empty file and a PDF without PDF content are `400` with their item codes;
- a name with a path and a name with characters outside ASCII are stored and served as this contract says;
- a download carries the headers of section 3, for a PDF, which a browser would otherwise show;
- adding and removing a file leave the `version` of the record as it was;
- a repeated upload with the same `Idempotency-Key` adds one file, whatever the boundary of its message;
- the media type comes from the extension and not from the request;
- a removed file is `404`, and the files of a deleted record are `404`;
- adding, downloading and removing each write their audit entry.
- deleting a record removes its files' rows in the same unit of work, which is seen as a `delete` audit entry for each file (a deployment whose records cannot be deleted skips this).

That content outlives its row by 7 days, that nothing younger is cleaned up, that a failed upload leaves no row, that the application does not start without a place, and that a backup restores the files, are tested in each implementation's own tests.

The category **public images** runs when the deployment claims `publicImages`; the fixtures name a resource with `publicImages`, the deployment's `Files.Public.MaxSide` (set low for the run) and a principal that may update its records and may not publish. The suite checks that a published picture opens without a token with the headers of 8.5, that its address holds no identifier of the record or the file, that publishing needs its permission and another tenant gets `404`, that the file itself stays private, that what is not a picture is refused, that the copy has no metadata and is scaled down, that taking back, removing the file and deleting the record end the address, that a new publication has a new address, that the file list says the address, and that publishing and taking back are audited. The restore of a soft-deleted record, the limit of 8.5, the limit on the pixels of a picture, a suspended tenant, the orientation and the separate host name are tested in each implementation's own tests.
