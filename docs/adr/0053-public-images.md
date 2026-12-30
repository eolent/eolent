---
id: ADR-0053
rules:
  - id: ADR-0053-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.kt']
    text: This rule is only about the public image of a stored file. The operation that serves it without a signed-in person must find the content only by the random token of a publication and must serve only the copy made for publishing, never the file as it was uploaded.
  - id: ADR-0053-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.kt']
    text: This rule is only about the public image of a stored file. The published copy must be encoded again from the decoded picture, so that no metadata of the uploaded file, such as EXIF data or a place, is in it.
  - id: ADR-0053-R3
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.kt']
    text: This rule is only about the public image of a stored file. The token in a public address must come from a cryptographic random generator with at least 128 bits and must never be derived from a tenant, record or file identifier.
---

# ADR 0053: Public pictures of a record

- **Status:** Accepted (2026-12-30, the maintainer)
- **Date:** 2026-12-30

## Context

A business often has one kind of picture that must be seen without signing in: the picture of a product in a web shop, on a printed price list or in an e-mail. [Files](../../spec/files.md) are private: every opening needs the record's permission, is a download and is audited ([ADR 0029](0029-files-on-a-record.md)). So an application that needs a public picture has no way today, or builds its own unchecked one.

Web frameworks commonly keep uploaded pictures in a public folder: whoever has or guesses the path reads the file as it was uploaded, with its metadata and the place a phone recorded in it, and the file name often says whose it is. Nothing says who made it public, and deleting the record leaves the file.

## Decision

The contract is [spec/files.md](../../spec/files.md) section 8.

1. **Declared per entity, off by default.** `publicImages: true` in the manifest lets a person publish a picture among the files of a record of that entity. The manifest has no file fields: a record has a list of files, so the choice of picture is made on the file.
2. **Its own permission.** Publishing and taking back need `<Module>.<Plural>.PublishImages` and the record's _Update_.
3. **A copy, not the file.** Publishing decodes the picture and encodes a copy: turned as the camera meant, without any metadata, its longer side at most `Files.Public.MaxSide` pixels (1600 unless the deployment sets it). JPEG and PNG only. The uploaded file stays private.
4. **No variants.** One copy for each published file.
5. **An address that says nothing.** `/api/v1/public-images/{token}`, a random token of at least 128 bits. It is the same while the picture stays published, and a picture taken back and published again gets a new one.
6. **Served as a picture.** Inline, with the type of the copy, `nosniff` and a policy that runs nothing, `Cache-Control: public` with a short life (one hour unless set), and no cookie.
7. **Taking back** ends the address at once. Caches may answer for their life; what was already downloaded cannot be recalled.
8. **It goes with the file.** Removing the file or deleting the record ends the address in the same unit of work. A soft-deleted record's address answers `404` until the record is restored. A suspended tenant's addresses answer `404`.
9. **Audit.** Publishing and taking back are audited. Public reads are not: they are anonymous and can be very many. This is an exception to ADR 0029 decision 9.
10. **A limit per client address** (`429`).
11. **A separate host name is optional.** A deployment may give a public base address; the application then answers only public pictures on that host. Without it the address is on the application's own host.
12. **Free.** It is not on the list of planned commercial add-ons.

## Choices and why

| Question | Recommended | Why | Other choices |
|---|---|---|---|
| Declared where | On the entity | No file fields exist, and one flag is understood at once | Named picture fields (`mainPhoto`): a new concept for files, can be added later |
| What is served | A re-encoded copy | Removes metadata, hidden content and oversized photos in one step | The original with metadata segments cut out: no image library, but phone photos of several megabytes go to every visitor and hidden content stays |
| Variants | None | One size serves a shop list and a product page of a small business | Named sizes: more storage, settings and cleanup |
| Host name | Optional | A small business has one host name; the content is a re-encoded raster picture that cannot run a script, and Eolent sets no cookie | Required outside development: one more DNS name and certificate before the first picture is seen |
| Address | Stable while published, never reused | Printed documents keep working; taken back stays taken back | Signed addresses that expire: useless in print |
| Soft delete | Hidden, back on restore | As the record's files | Taken back for good: a restore would silently lose it |

## Consequences

- An image library is needed to encode the copy. The Java backend uses the one of the platform. The .NET backend uses SkiaSharp, in an optional package `Eolent.Files.PublicImages`, so that an application without public pictures gets no SkiaSharp; its native library is checked and its notices accepted for that package in [ADR 0005](0005-technology-choices-and-dependency-policy.md).
- The files module gets its first HTTP operation, and the only one that needs no token. F3 of the files contract (no file by its id alone) still holds: the token is not an id of anything.
- A picture can show a person. A module that erases a person removes their files, which ends the publications; caches and copies elsewhere are not reached.
- A database restored to before a taking back publishes the picture again. The restore documentation has to say it.
- Other systems learn the address from the file list or from the event `files.image.published`. A list of records does not carry it.

## Not decided here

Public files that are not pictures, sizes per use, animated pictures, WebP, and pictures uploaded from the public side.
