# ADR 0057: An issued document keeps its own copy of everything it shows

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

The maintainer decided that an invoice, and any such document, must be reproducible exactly as it was once it was approved or issued. [ADR 0009](0009-cross-module-references.md) rule 4 already says that a document keeps a snapshot of what it names, and [Invoicing](../prd/invoicing.md) I4 does so for the parties and the bank account. What the print, the PDF and the API show is more than that: words, formats, a layout and some values read from other records at the moment of reading.

## Decision

1. **The rule.** When a document is issued (an invoice or credit note is confirmed or loaded; any later kind of document at the step that gives it to others), it takes its own copy of **every value that its print, its file, its e-mail and its read operations show**: in columns of its own or in a stored snapshot. After that step a reader of the document MUST NOT take such a value from another record, from a setting, or from a table of the program that a release may change.
2. **What is copied** includes: the parties with their addresses and identifiers, the payment details, per line the texts, the product code and unit, the tax rate with its name, all amounts with their currencies and rates, the language actually used, the words printed in that language, and the version of the layout.
3. **The layout is versioned.** The copy names the layout version the document was issued with. A change of what the printed page shows is a new version, issued documents keep theirs, and each version has a golden test.
4. **The issued file is kept.** The optional PDF package of invoicing **requires the [files module](../../spec/files.md)**: the PDF is stored when the document is issued, with its SHA-256, and that file is what is downloaded and sent. A failure to store it does not undo the issue: the file is then made from the copy of decisions 1 to 3 and stored at the first download or send, by the layout version the document names. It belongs to an owner of its own that no operation of the application reaches, so no one can replace or remove it. The files module records every opening of a file, so such an application also has the audit module. An application without the PDF package is unaffected: the data of decisions 1 to 3 reproduces its printed page.
5. **State is not content.** What is paid, outstanding or overdue, and credited totals, change after issue and are shown as the state of today, never as part of the issued document.
6. **Erasure** ([ADR 0043](0043-redacting-audit-entries-of-erased-records.md), [spec/load.md](../../spec/load.md) section 9.3) does not change an issued document: it keeps what was printed, the name included. That is the maintainer's decision, so that the document stays reproducible; which personal values must or may be kept, and for how long, is for a lawyer to confirm, as ADR 0043 says.
7. **A test per kind of document** issues it, changes every record and setting it came from, reads, prints and downloads it again, and expects the same result; each layout version has a golden file.

## Existing and loaded documents

- **Issued before this rule:** an upgrade adds what the snapshot lacks from today's records and the current words and layout, marks the snapshot as completed later, and never changes a value the document already holds.
- **Loaded from an old system** ([ADR 0045](0045-loading-old-data.md)): the copy is filled from what the old system holds. What it does not hold is taken from today's records and the document is marked, except a payment account, which is never taken from today's records and stays empty. The old system's own file of the document, where there is one, is attached to it, and a copy of it under the owner of decision 4 is the issued file.

## Consequences

- The read operations of a confirmed document answer its copy; a screen shows that and not the name a company has today.
- A translation that is released after a document was issued does not change its language.
- Storage grows with one file per document where files are kept. Whether the stored file alone meets the duty to keep a tax document is a question for the accountant ([Invoicing](../prd/invoicing.md), open questions).
