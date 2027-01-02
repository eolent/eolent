# Plan: the accountant and lawyer questions of Invoicing

- **Status:** Proposed. Nothing here is decided and no code changes with this document. The maintainer decides first.
- **Date:** 2027-01-02
- **About:** the open questions of [Invoicing](../prd/invoicing.md), section 10, and of [ADR 0043](../adr/0043-redacting-audit-entries-of-erased-records.md), and proposed answers to them.
- **Not legal advice.** The proposed answers are research notes, not a professional opinion. The checks below compare them with the wording of the sources. They do not replace the confirmation of an accountant or a lawyer, which section 10 still asks for.

## 1. How this was checked

- **Law:** the consolidated text of the [Czech VAT Act 235/2004](https://www.zakonyprolidi.cz/cs/2004-235) (wording of 2027-01-01), the [Civil Code 89/2012](https://www.zakonyprolidi.cz/cs/2012-89), [§ 141 of the Tax Code 280/2009](https://www.zakonyprolidi.cz/cs/2009-280) and the [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj). The official [e-Sbírka](https://www.e-sbirka.cz/) was not read; the text comes from a publisher.
- **Guidance and case law:** the tax administration's [information on invoicing (2013)](https://financnisprava.cz/assets/cs/prilohy/d-seznam-dani/2013_Informace_GFR_k_fakturaci.PDF), the [Supreme Court decision 20 Cdo 4788/2017](https://sbirka.nsoud.cz/sbirka/5962/) and the European Data Protection Board's [report on the right to erasure (February 2026)](https://www.edpb.europa.eu/system/files/2026-02/edpb_cef-report_2025_right-to-erasure_en.pdf).
- **Code:** `main` of [eolent-invoicing-dotnet](https://github.com/eolent/eolent-invoicing-dotnet) at `e59d9c8` and of [eolent-invoicing-kotlin](https://github.com/eolent/eolent-invoicing-kotlin) at `9055965`, and the open drafts [dotnet#59](https://github.com/eolent/eolent-invoicing-dotnet/pull/59) and [kotlin#31](https://github.com/eolent/eolent-invoicing-kotlin/pull/31) (issued documents keep their own copy, [ADR 0057](../adr/0057-issued-documents-keep-their-own-copy.md)).

File paths below are short. In .NET, `Api/`, `Application/` and `Domain/` are the projects under `src/Eolent.Invoicing/`. In Kotlin, `api/`, `application/` and `domain/` are the source folders of the `invoicing/eolent-invoicing-*` modules.

**Released or not.** Invoices and their print are in `0.2.0-alpha.19`. Credit notes, discounts, instalments, the PDF and sending are on `main` only. A change to these before the next alpha release breaks no released behaviour.

**Layout version.** The two open drafts freeze what a document prints as layout `1`, with golden files. A change to the print that is made before the first release of that layout can be part of it; a later one needs layout `2`, and issued documents keep theirs.

## 2. Summary

Size: **S** a text, a label or a small check; **M** a field or a rule with a migration, API and screens in both implementations; **L** a new kind of document or flow. "Print" says whether the change alters what is printed on a document that can already be built.

| # | Subject | Does the claim hold? | Change | Size | Print |
| --- | --- | --- | --- | --- | --- |
| A1 | Parties on a credit note | **Not established** | Current name and seat, if confirmed | M | yes |
| A2 | Delivery date and 15 days | Yes | Record the date, warn | M | no |
| A3 | VAT remainder | Yes | none | - | no |
| A4 | Conversion rate | Yes | none now | - | no |
| A5 | Raising an amount | Yes, with one wrong ground | PRD text now; debit note later | S, then L | new document |
| A6 | Wrong tax rate | Rules yes; **the remedy is doubtful** | Mark the correction kind, warn | M | possibly |
| A7 | Titles and content | Content yes; titles **not in the Act** | VAT-payer setting, reverse-charge amount | M | yes |
| A8 | Old negative invoices | Not verified | Documentation of the existing list | S | no |
| A9 | Discounts | Reasoning sound, not verified | Warn now, flag later | S, then M | yes (the flag) |
| A10 | Instalments | Mostly; **payment order incomplete** | PRD text | S | no |
| A11 | Stored PDF | Yes; hash is not a legal demand | Mostly in the drafts already | S, then M | no |
| A12 | Repeated tax numbers | Yes, and it shows a gap in Parties | VAT groups in Parties | M | yes (customer's number) |
| L1 | Due date on a weekend | Yes | none until reminders exist | S | no |
| L2 | Consent to e-invoices | Yes | optional field | S | no |
| L3 | Erasure and the log | Mostly | already designed; build D5, document backups | M | no |
| L4 | Erasure and documents | Yes, within limits | PRD text; deletion at the end of the period | S, then L | no |

## 3. The accountant's answers

### A1. Names on a credit note

**Proposed:** print the parties' current name and seat, add "formerly ..." when they changed; the number links to the old invoice.

**Today.** PRD CN4 and CN2: the credit note takes the invoice's snapshot, without the bank account, and reads nothing from Parties. .NET: `Application/CreditNoteService.cs` lines 40-43 and 265. Kotlin: `application/CreditNoteService.kt` line 247. Printed by `Api/InvoicePrint.cs` line 39 and `api/InvoicePrint.kt`.

**Check.** § 45 (1) asks for the "označení" of both parties, which § 29 (4) defines as name, suffix and registered seat. Neither section says of which day. No official source was found either way. The claim that no rule asks for the old names may be right, but "a document issued today shows the parties of today" is an argument, not a rule. "formerly ..." is not in the Act.

**Change, if confirmed.** At confirmation read the current name and address from Parties into the credit note's own snapshot; keep the invoice's values beside them and print "formerly ..." when they differ. Three limits:

- Keep the **tax identification numbers of the invoice**. They tie the correction to the original supply in the control statement; a new number can mean another taxable person.
- Keep the invoice's values when the company is erased or cannot be read (CN4 stays true: a credit note can always be issued).
- The address Parties gives is the primary one, which need not be the registered seat. That holds for invoices today too.

CN4, decision 11 of the PRD and the two services change. **M.** Changes the print of a credit note.

### A2. Reporting period and the 15 days

**Proposed:** no proof of delivery is needed; record when the document was sent or made available, show it, warn about the 15 days.

**Today.** No delivery is recorded (PRD section 10 says so). A send by e-mail leaves a trace with a status (PD4; `Application/InvoiceSends.cs`, `application/InvoiceSendService.kt`), but paper and other channels leave none. Nothing warns.

**Check. Holds.** § 42 (5): issue the document and make reasonable efforts to get it to the recipient within 15 days of the day of § 42 (3). § 42 (6), second sentence: a reduction is reported in the period in which those efforts were made, and this needs no receipt. A trace with status `sent` means the relay accepted the message, not that it arrived.

**Change.** A date "sent or made available" on a confirmed credit note, beside the document and not part of it (like the payment state, I5): filled from the first send that succeeds, or typed by a person. Show it, and show a warning while it is empty and the 15th day after the tax point date is near or past. Put it in the lookup (K5) so that a tax report takes the period from it. **M.** Not printed.

### A3. VAT on the last partial credit

**Proposed:** keep.

**Today.** CN6: the row that brings the base of a rate to zero takes exactly the remaining VAT. `Domain/CreditNoteCalculator.cs` line 133 and around, `domain/CreditNoteCalculator.kt`.

**Check. Holds.** § 45 (1) (h) and (i) ask for the differences between the corrected and the original base and tax. When nothing remains, the difference is the remainder. **No change.**

### A4. Conversion rate

**Proposed:** keep; advance payments take the rate of the day the money was received.

**Today.** CN2 copies the invoice's rate. Advance payments are out of scope (PRD section 8).

**Check. Holds.** § 42 (7) (a): the rate of the original supply, or the rate of the first working day of the year only with a collective document of § 45 (4). § 42 (7) (b): for a change of an advance received, the tax rate and conversion rate of the day of receipt. **No change now.** A later design of advance payments follows § 42 (7) (b) and § 37a.

### A5. Raising an amount

**Proposed:** an ordinary invoice fits only a new or additional supply; a higher price of the original supply needs a corrective document with positive differences; an unsent wrong credit note is cancelled, a sent one is corrected by a positive corrective document (§ 45 (5)), maybe with a supplementary return.

**Today.** No debit note (PRD section 8, ADR 0042 "not decided here"). A confirmed credit note is never cancelled or credited (section 5). Credit notes lower only (CN5, CN7).

**Check. Holds, with one wrong ground.** A higher price of the same supply is a change of the base under § 42 (1) (a), so § 42 (4) (a) asks for a corrective document. § 45 (5) is **not** the ground for that: it is for tax that was declared against the Act and was too low. It does fit a wrong credit note that has already lowered the declared tax. Then § 141 (1) of the Tax Code asks for a supplementary return when the tax should be higher than last declared. No provision was found about cancelling an unsent document; it is a product rule.

**Change.**

1. Now: PRD section 8 says that a further ordinary invoice must not be used for a higher price of the same supply, and that the module cannot yet issue the document for it. **S.**
2. Later: a corrective document with positive differences (a further document type, ADR 0042), for a price rise and for a wrong credit note, and a "cancelled" state for a credit note that never left the seller, keeping its number so that the series has no gap. **L.**

### A6. Wrong tax rate

**Proposed:** not a § 42 credit note: a reason "wrong rate (§ 43)", the new invoice keeps the original tax point, a warning about the supplementary return; 3 years against 7; a rate that was too high needs the customer's receipt.

**Today.** PRD section 10 and section 8: a full credit note at the original rates, then a new invoice. The credit note has only a free-text reason; its print is titled and labelled as any other, and its event carries a tax point date (K5). A duplicate of the invoice takes today's dates (I6).

**Check.**

- **Holds:** § 43 (1), tax declared too high is corrected in a supplementary return for the original period, at the earliest on the day the recipient received the corrective document (receipt, unlike A2). It is a right, not a duty. § 43 (3) uses the original rate date and conversion rate. § 43 (4): 3 years from the end of the period. § 42 (8): to the end of the seventh calendar year that follows.
- A rate that was too low is not in § 43: it is § 45 (5) and § 141 (1) of the Tax Code.
- **Doubtful:** "full credit and a new invoice gives the right numbers". § 43 (2) (a) and § 45 (1) describe **one** corrective document that shows the difference in the tax. No provision was found for replacing the supply with a second invoice. A reader of the data (the control statement, the recipient) could see two supplies. An accountant has to say which of the two forms to use.

**Change.** A correction kind on a credit note: `baseChange` (§ 42, the default) or `taxAmount` (§ 43), in the API, the lookup (K5) and the event, so that a report puts a § 43 correction into the original period and counts the three years. For `taxAmount`: a date of receipt (with A2's field) and a warning about the supplementary return. The new invoice takes the original tax point date and conversion rate. If the one-document form is confirmed, a credit note that changes only the rate is a further piece of work (**L**), not counted here. **M.** The print may need the ground named.

### A7. Titles and content

**Proposed:** "Opravný daňový doklad" for a VAT payer, "Dobropis" or "Opravný doklad" without VAT amounts otherwise; the content of § 45; for reverse charge "daň odvede zákazník" and no tax amount.

**Today.** One title for every seller: `creditNote.title` (`Api/InvoicePrintLabels.cs` line 144, `api/InvoicePrintLabels.kt` line 139). There is **no setting that says whether a seller is a VAT payer** (`Domain/Seller.cs`). CN12 lists the content, and the print has every item of § 45 (1). For reverse charge the words "Daň odvede zákazník" are printed (line 126 of the .NET labels), but the flag changes no arithmetic (I3a): with a rate above 0 the print shows the VAT and adds it to the total to pay (`Api/InvoicePrint.cs` lines 89-95 and 126-128).

**Check.**

- **Holds:** the list of content matches § 45 (1) (a) to (k). The words for reverse charge are § 29 (2) (c).
- **Not in the Act:** § 45 prescribes no title. The titles are a sensible convention.
- § 29 (3) (e) says a document under reverse charge **need not** show rate and amount of tax; it does not forbid them. Charging the VAT and stating that the customer accounts for it is nevertheless wrong.

**Change.** A seller setting "VAT payer", copied into the snapshot; a non-payer gets "Opravný doklad" and no VAT columns (and its invoices no "DPH"). With the reverse-charge flag, refuse to confirm while a line has a rate above 0, or print no VAT amount and keep it out of the total. The maintainer chooses; refusing is the smaller change. **M.** Changes the print of invoices and credit notes.

### A8. Older negative invoices

**Proposed:** keep; list those without the original number, reason or differences.

**Today.** I3b keeps old negative invoices as issued; loaded ones keep their figures (G3); the migration check lists `negativeTotal` and `negativeVat:<rate>` (`Application/MigrationService.cs` line 359, `application/MigrationService.kt` line 332).

**Check. Not verified.** § 45 (1) does ask for these three things. Whether an old document that lacks them needs a new correction depends on its time and use; no source was read that settles it. A loaded negative invoice has no field for the original number or the reason, so **every** entry of the existing list is one to look at.

**Change.** Say so in the load documentation. **S.**

### A9. Discounts

**Proposed:** keep; a line that deducts a paid advance must not be discounted; a line that corrects an earlier invoice belongs on a credit note.

**Today.** DC2: the document discount applies to every line, negative ones included (`Domain/InvoiceCalculator.cs` line 31, `domain/InvoiceCalculator.kt` line 35). Advance payments are out of scope, but nothing stops a typed negative line "advance paid", and a document discount then shrinks the deduction.

**Check.** § 37a makes the base at the supply the difference between the whole base and the advances already taxed, so a deducted advance is not a price to discount. This follows from the wording; no guidance on discounts was read. A negative line for goods taken back on the same sale **should** stay discounted, so the sign of a line is not enough to decide.

**Change.** Now: the PRD and the screen text say that a document discount must not be combined with a line that deducts an advance. **S.** Later, with advance payments: a line that the document discount does not touch. **M.** Changes printed amounts.

### A10. Instalments

**Proposed:** keep; the payment calendar is § 31a; an instalment paid before the supply usually needs its own tax document; the allocation order is only a default.

**Today.** PRD section 10 cites **§ 31** for the payment calendar. IP4: payments cover the earliest instalments first. Nothing issues a document for a payment received before the supply.

**Check.**

- **Holds, and the PRD is wrong:** the [Act](https://www.zakonyprolidi.cz/cs/2004-235) heads § 31a "Platební kalendář" (payment calendar) and § 31 "Splátkový kalendář" (instalment calendar). § 31 (b) makes the latter a tax document only when it "tvoří součást nájemní smlouvy nebo je na něj v těchto smlouvách výslovně odkazováno" (is part of a lease contract or is expressly referred to in it).
- **Holds:** § 20a (2) and § 28 (1) (d): an advance received before the supply makes tax due when the supply is known well enough, and a tax document is due.
- **Incomplete:** for one debt with costs and interest, § 1932 (1) sets the order costs, default interest, interest, principal, and the debtor's other wish counts only **if the creditor agrees**. § 1932 (2) puts principal before interest for a consumer **who is in default**. A free choice by the debtor is § 1933, among several debts. The module records no costs or interest, so IP4 only shows which instalment is covered.

**Change.** Correct the citation and add to the PRD that the module issues no tax document for an advance. **S.** Not printed.

### A11. The stored PDF

**Proposed:** add a file hash, forbid overwriting, link to order and payment; keep 10 years from the end of the period of the supply; storage abroad needs continuous remote access and notice to the tax office; when a customer of a service leaves, export then delete, or paid archiving, by contract.

**Today.** `main` makes the PDF on each request (`Api/InvoicePdfResponse.cs`). The drafts dotnet#59 and kotlin#31 store it once with its SHA-256, never replace it and give no operation that reaches it (`IssuedFile`, ADR 0057 decision 4). An invoice created from an order names its source (O5); a payment names its invoice.

**Check. Holds** for § 35 (2), (3), (4) and (1): ten years; kept in the Czech Republic unless with continuous remote access; the tax office is told in advance of a place abroad; the duty is the issuing taxable person's, not a software supplier's. A hash and a ban on overwriting are **not** demanded: § 34 (3) allows any controls that make a reliable audit trail between document and supply. They are good means of it. For a corrective document, the period is that of the correction (§ 42 (3)).

**Change.** Merge the drafts. Then: compare the hash when the stored file is read (**S**); document the ten years, the place of storage and the export before leaving for whoever runs an application (**S**); deletion at the end of the period is under L4. Contract terms are not part of this repository.

### A12. Repeated tax numbers

**Proposed:** keep; members of a VAT group share one number; flag duplicates.

**Today.** G4 freezes the number the old system held. [Parties](../prd/parties.md) C3 makes a tax number unique and says that groups sharing one are **not supported**; C6 (planned) lists the companies that share a number.

**Check. Holds** (§ 95a; § 29a for the member named on a group's document). It also shows a gap: a second member of a VAT group cannot be recorded with the group's number, so an invoice to it **lacks the customer's tax number** that § 29 (1) (d) asks for, unless a person accepts the number on one company only.

**Change.** Parties allows one shared number for members of a group, marked as such, and keeps flagging other duplicates. **M.** Changes what an invoice to such a customer prints.

## 4. The lawyer's answers

### L1. Due date on a weekend or holiday

**Proposed:** keep; § 607 moves the last day of a period, not a fixed due day; hold reminders and interest until the next working day where the date comes from a period.

**Today.** L3: overdue from the day after the stored date (`Domain/Invoice.cs` line 102, `domain/Invoice.kt` line 133). There are no reminders and no interest.

**Check. Holds.** § 607 moves the last day of a "lhůta". 20 Cdo 4788/2017 held that a fixed due day is not one; it applied § 122 of the Civil Code of 1964. That it still guides the 2012 Code is an opinion that was not checked. The module cannot know whether a contract agreed a day or a period.

**Change.** None now. When reminders or interest are built, hold them to the next working day for every date (the cautious side; the kernel has a Czech working-day calendar). **S.**

### L2. Consent to electronic invoices

**Proposed:** keep; optionally record when and how consent was given.

**Today.** Nothing is recorded (PD3; PRD section 10).

**Check. Holds.** § 26 (3) requires consent and no form or record of it. The tax administration's 2013 information, point 2.1.1, allows any form, silent consent included (booking the document is its example).

**Change, optional.** Two fields in the customer settings (C1): date and manner. No check at sending. **S.** Not printed.

### L3. Erasure and the change log

**Proposed:** mask values but keep event, time and user, except in the log of issued invoices and accounting records; short backup rotation and erase again after a restore; tell the recipients.

**Today.** This is nearly the design already. Parties D3: new entries hold no personal values. ADR 0043 and [spec/audit.md](../../spec/audit.md) section 7.1: the redaction of old entries of an erased record removes values and keeps actor, time and event. Both it and the job of D5 are **planned**; no implementation was found in eolent-dotnet. Invoicing marks the snapshot and the credit note's reason as not audited (`Domain/Invoice.cs` lines 33 and 183), so the log of invoices holds no such values, and the proposed exception has nothing to protect there. ADR 0043 says backups and forwarded copies are not reached. Invoicing removes the invoicing e-mail and send recipients (`Application/ErasedCompanySubscriber.cs`).

**Check. Mostly holds.** No general duty to keep erased values in a log was found (a negative cannot be verified). Art. 19 holds: tell each recipient unless impossible or disproportionate, and name them to the person on request. The report of the Board names backups as a common difficulty and recommends no rotation period; it does expect a way to apply erasures again after a restore.

**Change.** Build D5 and section 7.1 (**M**). Document for operators: a fixed, short backup rotation, no other use of backups, erasures applied again after a restore, and who received the data, webhook receivers included (**S**).

### L4. Erasure and issued documents

**Proposed:** keep; tell the person what stays and why; delete when the period ends.

**Today.** I4, Parties D4 and ADR 0057 decision 6 keep the snapshot and the file. Nothing ever deletes a confirmed document or a stored file.

**Check. Holds, within limits.** Art. 17 (3) (b) covers what a legal duty requires, here § 29 and § 35 of the VAT Act. The snapshot also holds the **e-mail** of both parties and the drafts keep more than the Act asks of a document (ADR 0057): the ground for those is not the same, and it should be stated. "Delete when the period ends" has no means today.

**Change.** PRD: what stays after an erasure and why, for the operator to tell the person (**S**). Later, a retention rule that deletes a document, its copy and its file after the period, without breaking the number series (**L**; nothing is due for ten years).

## 5. Found while checking (not among the answers)

**A foreign-currency invoice prints no VAT in Czech currency.** § 29 (1) (l) asks for the tax in Czech currency. The print of an invoice shows only the grand total in the accounting currency, and only when the rate is not 1 (`Api/InvoicePrint.cs` lines 110-112, `Api/InvoicePdfContent.cs` lines 66-69, `api/InvoicePrint.kt` line 209, `api/InvoicePdfContent.kt` line 158). A credit note prints the full table. **Change:** print the same table on an invoice when the currencies differ. **S.** Changes the print. This is in the released `0.2.0-alpha.19`.

## 6. Proposed order

### Before the next alpha release

Each changes what a document prints or how a new correction is recorded, or corrects a text that would mislead. The print changes come **before or with** the two drafts, so that layout 1 holds them.

1. VAT in Czech currency on a foreign-currency invoice (section 5). S
2. Reverse charge: no VAT charged or printed (A7). S
3. VAT-payer setting, titles and columns (A7). M
4. Parties on a credit note (A1), **only after an accountant confirms it**; without that, keep CN4. M
5. Correction kind on a credit note (A6), **only after an accountant answers section 7, question 2**, as the form of the correction depends on it. Without an answer, only the PRD text of item 6 goes. M
6. PRD texts: a wrong rate is a § 43 correction, whose form is still to be confirmed (A6); no ordinary invoice for a price rise (A5), § 31a and advance documents (A10), discount and advance lines (A9), what stays after erasure (L4). S
7. Merge the stored-file drafts, with the hash check on reading (A11). S

### After

1. Date sent or made available, date of receipt, the 15-day warning (A2, with A6). M
2. VAT groups in Parties (A12). M
3. Redaction of old audit entries, and the operator's note on backups and recipients (L3). M
4. Corrective document with positive differences and cancelling an unsent credit note (A5). L
5. Consent field (L2), load note on negative invoices (A8), storage and export note (A11). S
6. With advance payments: rates of § 42 (7) (b), a line outside the discount (A4, A9). With reminders: working days (L1). With time: retention deletion (L4).

## 7. Still to ask

1. Whether a credit note names the parties of today or of the invoice (A1).
2. Whether a wrong rate is corrected by one document with the difference, or may be by a full credit and a new invoice (A6).
3. Whether old negative invoices need anything (A8).
4. Which of the personal values of a stored document beyond § 29 may be kept for the same period (L4).
