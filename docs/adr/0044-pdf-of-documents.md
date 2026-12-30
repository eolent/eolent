# ADR 0044: PDF of business documents on the server

- **Status:** Accepted
- **Date:** 2026-12-29
- **Amended:** 2026-12-30, decision 4: the maintainer accepted the SIL Open Font License 1.1 for font files ([ADR 0005](0005-technology-choices-and-dependency-policy.md), rule 5)
- **Amended:** 2026-12-30, library table: the maintainer accepted the four further notices of what Apache PDFBox contains ([ADR 0005](0005-technology-choices-and-dependency-policy.md), rule 1); `THIRD-PARTY-NOTICES.md` of `eolent-invoicing-pdf` names the owners and gives the credit they ask for

## Context

The [Invoicing PRD](../prd/invoicing.md) (PD1, PD2) needs a PDF made by the server on .NET and on the JVM, to download and to attach to an e-mail. [ADR 0005](0005-technology-choices-and-dependency-policy.md) asks for a permissive licence. A browser on the server is not wanted: it is a large process to run and to patch, and it renders content that users typed. Licences below were read on 2026-12-29.

| Library | Licence | Verdict |
|---|---|---|
| .NET: [SkiaSharp](https://github.com/mono/SkiaSharp) on [Skia](https://skia.org) | MIT; Skia BSD-3-Clause | **Chosen.** Writes PDF with embedded fonts. It draws text and lines only, so the module does the page layout, and it brings a native library |
| .NET: [PDFsharp and MigraDoc](https://github.com/empira/PDFsharp) | [AGPL-3.0 or paid](https://github.com/empira/PDFsharp/blob/master/LICENSE) since 6.5.0; 6.2.4 and earlier 6.x releases are MIT | No: staying on an old release leaves a library without fixes |
| .NET: [QuestPDF](https://github.com/QuestPDF/QuestPDF) | [free only below a revenue threshold and not for every user](https://github.com/QuestPDF/QuestPDF/blob/main/LICENSE.md) | No: the limit would pass to every user |
| Both: [iText](https://itextpdf.com/how-buy/AGPLv3-license) | AGPL-3.0 or paid | No |
| JVM: [Apache PDFBox](https://pdfbox.apache.org/) | Apache-2.0; parts of its jars under further permissive terms ([ADR 0005](0005-technology-choices-and-dependency-policy.md), licence check table) | **Chosen.** The layout is the module's own |
| JVM: [OpenPDF](https://github.com/LibrePDF/OpenPDF) | MPL-2.0 or LGPL-2.1 | No: neither is a licence of ADR 0005 |
| JVM: [openhtmltopdf](https://github.com/openhtmltopdf/openhtmltopdf) | LGPL | No, although it would reuse the HTML print |
| A headless browser | various | No, see the context |

## Decision

1. **.NET uses SkiaSharp, the JVM uses Apache PDFBox**, each behind an interface of the module, so no library type is public. The exit option is the other library behind the same interface.
2. **The PDF is a package of its own** that the application adds (`Eolent.Invoicing.Pdf`, `eolent-invoicing-pdf`), so an application without it carries no PDF or native library. Without it the operations answer `409 Invoicing.Pdf.NotAvailable`.
3. **The layout is written once per stack from the same data as the print**, not converted from HTML. The two need not look alike to the pixel; they carry the same facts.
4. **The font is [Noto Sans](https://github.com/notofonts)** (SIL Open Font License 1.1), bundled and embedded as a subset. [ADR 0005](0005-technology-choices-and-dependency-policy.md), rule 5, accepts that licence for font files only and says what the package must carry. It covers Latin, Greek and Cyrillic. Fonts for Japanese and Chinese are large and are added by the deployment.
5. The row of each library and font in the licence table of ADR 0005, including what the native binaries of SkiaSharp contain, is added by the pull request that adds the dependency. A package whose contents fail that check is not added, and this decision is reopened.

## Consequences

- Page layout (columns, wrapping, page breaks) is code of the module, twice, and needs its own tests.
- A linux deployment of the .NET package needs the matching native asset of SkiaSharp.
- The PDF package carries the font's licence text and copyright notice.
