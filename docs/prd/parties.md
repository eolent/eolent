# PRD: Parties

- **Module:** `parties`
- **Status:** Draft
- **ERD:** [Parties](../erd/parties.md)
- **Code:** [eolent-parties-dotnet](https://github.com/eolent/eolent-parties-dotnet) and [eolent-parties-react](https://github.com/eolent/eolent-parties-react); catalog entry in [modules/catalog.json](../../modules/catalog.json)
- **Date:** 2026-12-29
- **Depends on:** nothing. It is a shared-concept module under [ADR 0009](../adr/0009-cross-module-references.md), rule 3.
- **Used by:** sales invoicing (first), a later CRM module, and every module that needs "who is the customer, the supplier or the contact".

## 1. Purpose

Several modules need to know who a company or a person is. If each keeps its own copy, the copies drift apart, and a customer edited in one place stays wrong in another. Parties is the single place where **companies**, **people** and **the relationships between them** are kept. It stays small: the identity of the thing and the facts everybody needs. A module that needs more (an invoicing e-mail, a price group, a sales stage) keeps that in its own tables, keyed by the party's id, as ADR 0009 requires.

## 2. Users

| Who | What they do |
|---|---|
| Office staff | Create and correct companies and people, record who works for which company and in what role |
| Sales and invoicing staff | Find a company when they issue an invoice or open a deal; they rarely edit it |
| The tenant administrator | Maintains the list of relationship names and decides who may edit |
| Other modules | Look up parties by id through the module's Contracts; never read its tables |
| Migration | Loads parties from an older system once, keyed by the old identifier |

## 3. Concepts

- **Company.** A legal entity that can be a customer, a seller, a supplier or a partner. It has a **kind**: `legalEntity` (an organisation with its own registration) or `naturalPerson` (a real person who acts as a legal entity: a sole trader, or a private customer who is invoiced). Both kinds are the same record type, so every module that points at a "customer" points at a company.
- **Person.** A real human being, kept once. A person is not owned by a company: the same person can be linked to many companies.
- **Membership.** The link between one person and one company, with a **relationship name** (for example owner, director, employee, contact, accountant), an optional position text and a period. It also says **who the person reports to** in that company.
- **Relationship name.** A value from a list kept per tenant. The module ships with a starting set that the tenant can extend and deactivate.

A company of kind `naturalPerson` may point at a person record (the same human), so contact details are not typed twice. The link is optional.

## 4. Requirements

### Companies

- **C1.** A user can create, read, change and deactivate a company. A company has a **name** (required), a **kind** (required, `legalEntity` or `naturalPerson`), a **company registration number**, a **tax (VAT) number**, a **country**, a **general e-mail**, a **phone**, a **preferred language** and a **note**, and a **trade name** (the name it does business under, when that differs from the name), a **tax regime** and a **state registration** (the number of a registration with a state or region). Only the name and kind are required. The trade name (up to 255 characters), the tax regime and the state registration (up to 50 each) are **free text**, kept as typed apart from outer spaces: their values differ from country to country, so there is no list of regimes, no format check and no uniqueness rule. The search of K1 does not look at them, the lookup of K2 does not return them and no invoice snapshot copies them; a create through the writer of K5 and a row of IM1 accept them as a create does.
- **C2.** A company has **any number of addresses**. Each has a type (for example registered office, postal, delivery), the usual postal fields, and a flag for **primary**. **At most one address of a company is primary**; setting a new primary replaces the old one. The first address becomes primary. When the primary address is removed, the oldest remaining address (by the time it was added, then by its identifier) becomes primary. **A create of a company may carry one address** (**planned**), in the optional fields `addressLine1`, `addressLine2`, `addressCity`, `addressPostalCode`, `addressRegion` and `addressCountry`. When any of them is filled, the company gets that address as its **primary address of type registered office, in the same transaction**, with the rules of adding an address: the first line, the city and the country are required, and the country is not taken from the company's. A refusal names the field of the request (`/addressCountry`), and then no company is created. A request with none of them creates no address. A change of a company does not take these fields; addresses are changed through their own operations. The writer of K5 does not offer them.
- **C3.** The company registration number is unique per country within a tenant when it is given, and so is the tax (VAT) number, so the same company is not entered twice. A violation is reported as a validation error that names the existing company's id. Both numbers are searchable (K1). Groups of companies that share a tax number are not supported in v1 (there are no groups). How near-duplicates are detected and merged is not part of v1.
- **C4.** A company of kind `naturalPerson` can be linked to a person, and a person is linked to at most one company record. A company of kind `legalEntity` cannot.
- **C5.** Every company, person and membership belongs to exactly one tenant, and a tenant never sees another tenant's parties.

- **C6.** **One VAT number only once per tenant, however it is written** (**planned**). Besides C3, the module compares tax numbers in a **comparison form** that always starts with the VAT prefix of a country: the stored number itself when it begins with the prefix of a European Union member state or `XI` and has at least one digit after it, in any place (Spanish, Irish and French numbers have letters too), and otherwise the prefix of the company's country followed by the number. The prefix of a country is its ISO code, except `EL` for Greece; a company of the United Kingdom (`GB`) may write `GB` or `XI` ([Article 215 of the VAT Directive](https://www.legislation.gov.uk/eudr/2006/112/article/215)), which count as given. So `CZ12345678` with country `CZ` and `12345678` with country `CZ` are one number, also when a second company of another country carries `CZ12345678`. No two companies of a tenant have the same comparison form. A violation is the error of C3 (`Parties.Company.TaxNumberExists`, with the existing company's id), for a create and for a change of the number or the country. The number is **stored, returned and printed as it was typed** (without spaces and separators, as today), so no document and no consumer changes. The search of K1 and of the list by a tax number finds it with and without the prefix. The prefix of any other country is not recognised, so `NO123` and `123` of a Norwegian company are two numbers here. Companies that share a number from before this rule keep it: the oldest one holds it, a holder may write its own number in another spelling, and a duplicate takes the number over when it is saved after the holder gave it up. The list can be filtered to the companies that share a number (`filter[duplicateTaxNumber]`), among the active ones unless deactivated ones are asked for too. The check is of the form only; nothing is looked up in a register.
  - **Companies that are already duplicates** stay as they are: the upgrade changes no number and does not fail. The oldest of them (by creation time, then id) holds the number. The others can be changed in every other field; a change of their number or country is checked as any other. A list filter (`filter[duplicateTaxNumber]=true`) shows every company whose comparison form another company has, so that a person can deactivate or correct the extra one. When the holder gives the number up, one of the others can be saved with it; nothing moves by itself. Merging is not part of this (section 8).
  - **Loading old data** (G2) refuses and reports a second company with the same number, naming the existing one. The migration run that loads a source which keeps one company several times (once per role) points its references at the company named and lists what it merged in its own report; the module does not merge records.

- **C7.** **A self-employed person is linked to their person where they are entered** (**planned**). The link of C4 (`personId`) exists in the data and in a change of a company; this makes it usable. A create of a company of kind `naturalPerson` accepts `personId` too, over HTTP and through the writer of K5, with the refusals a change has (the person exists, is active, is not erased and has no other linked company). The company screen of a natural person has a person picker, "this company is this person", which sets and clears the link and shows the name; without a link it says that **erasing a person will not erase this company**. The person screen shows the linked company (P2) with a way to it. The confirmation of an erasure names the other record that will be erased with it (D3). Setting the link needs `Parties.Companies.Update` (or `Create`) and `Parties.People.Read`; it copies no data either way. Left out: creating the person from the company's name, proposing a link from matching names or e-mails, and linking existing companies in bulk.

- **C8.** **More registration numbers** (**planned**). Besides the registration number and the tax (VAT) number, which stay as they are, a company has any number of **further numbers**: a **type** (`vat`, a VAT registration in another country; `tax`, a domestic tax number that is not the VAT number; `eori`; `lei`; `gln`; `dataBox`; `other`), a **value**, a **country** (required except for `lei` and `gln`) and, for `other` only, a **label**. A company has at most one number of a type and country, except `other`. A type, country and value are unique within the tenant, except `other`; a `vat` number is also compared with every tax number by C6, where C6 is built. They are searched like the other numbers (K1), returned by the lookup, sensitive for the audit log, removed by erasure (D3) and added, changed and removed under `Parties.Companies.Update`. They are not checked against a register or a checksum, not copied into invoice snapshots and not offered by the writer of K5.
- **C9.** **An address is edited, not removed and added** (**planned**: the operation exists, the screen does not). The screen changes the fields of an address in place, including making it primary, so it keeps its identifier and its age (C2).

### People

- **P1.** A user can create, read, change and deactivate a person. A person has a **first name** and a **last name** (both required), a **title**, an **e-mail**, a **phone**, a **preferred language** and a **note**.
- **P2.** A person can be found by a search over name and e-mail, and the result shows which companies they are linked to. The same two facts, the companies the person is a member of today (`companyIds`) and the company of kind `naturalPerson` that is the same human (`linkedCompanyId`), are shown on every item of the people list and on a single person.
- **P3.** **A person is not entered twice.** A person's **e-mail**, when given, is unique within the tenant, and a second person with the same e-mail is refused. A second person whose **normalised full name** (ignoring case, accents, extra spaces and the order of first and last name) equals an existing one is also refused with an error that names the existing person, **unless the user confirms that it is a different human** (a deliberate, audited choice, because two real people can share a name). The confirmation needs its own permission (`Parties.People.ConfirmDistinct`), is stored as a **pair of person ids marked distinct** (so the check does not ask again for the same two people), and is written to the audit log with who confirmed it and when. Erased people (D3) are left out of both name checks.

### Memberships and the hierarchy

- **M1.** A user can link a person to a company with a **relationship name** from the list, an optional **position text** (free text, for example "Head of finance"), and a **valid-from** date and an optional **valid-to** date. Valid-from is required.
- **M2.** **One person can have many memberships**, in the same or in different companies, with the same or different relationship names. Two memberships of the same person in the same company with the same relationship name **cannot overlap in time**.
- **M2a.** **The same name cannot hold the same role twice at the same time.** Within one company, two memberships with the same relationship name whose periods overlap cannot belong to two persons with the same normalised full name (P3), even when they are separate person records. The attempt is refused with an error that names the existing membership. Erased people are not compared (D3). The refusal can be overridden only when the two persons were confirmed as different humans (P3). This stops "two Jan Nowak as director in the same period" without forbidding two genuinely different people who share a name.
- **M3.** A membership can name **one other membership of the same company as the one it reports to**. This gives a **tree** per company: each membership has at most one manager, and the manager is a membership of the **same company**. A membership with no manager is a root. A company can have several roots.
- **M4.** A membership cannot report to itself or, through any chain, to one of its own subordinates. An attempt to create such a loop is refused with a validation error.
- **M5.** The hierarchy can be read as a whole tree for a company (each node: person, relationship, position, period, manager), as the direct reports of one membership, and as the chain of managers above one.
- **M6.** A membership **ends**, it is not deleted: setting a valid-to date closes it, and it stays visible in the history. A membership that still has **current subordinates** (their own membership is current and points at it) **cannot be ended** until each is pointed at another manager or itself ended; the refusal lists them. From the other side, **nobody is put or kept under a membership that ends before theirs**: not when a membership is created or moved, and not when it is extended or reopened. The same end date is allowed, and a membership without an end ends after every one that has one. This keeps the tree free of orphans.
- **M7.** Reading a company or a person can be limited to the memberships that are current on a given date (default: today) or show the whole history.

### Relationship names

- **R1.** The tenant administrator can add a relationship name (a code and a display name in every language the tenant uses), rename it and **deactivate** it. A name that a membership uses cannot be removed; it can only be deactivated, and a deactivated name is not offered for new memberships but stays on the existing ones.
- **R2.** The module installs with a starting set so that it works at once: `owner`, `director`, `employee`, `contact`, `accountant`.

### Deactivation and erasure

- **D1.** Companies and people that other modules may point at are **never physically deleted**. A user **deactivates** them. A deactivated company or person stays readable and resolvable by id, appears in searches only when asked for, and **cannot be chosen for a new reference**. It can be **reactivated**.
- **D2.** Deactivating a company does not change its memberships. Deactivating a person does not end their memberships.
- **D3.** A company or a person can be **erased** (a data-protection request) by a user with a separate permission. Erasure is done in place: the personal facts are replaced by placeholders, the legacy identifier is removed and a tombstone of it is kept (D3 below), the record is deactivated, its id is kept so that references stay valid, and an `erased` event is published. Memberships of an erased person stay, showing the placeholder name; each erased record gets its own placeholder, and **erased people and companies are excluded from the duplicate checks P3 and M2a**, so two erased directors never collide. Erasing a person erases the company of kind `naturalPerson` linked to them, and the other way round, in one operation, because both records hold the same human's data. Erasing a **company** keeps its memberships as they are and does not end them: they show the company's placeholder name, and the people stay untouched. Erasure **clears to null** the e-mail, phone, preferred language, notes, registration and tax numbers, trade name, tax regime and state registration of the record and **removes its addresses** (these are the values the unique indexes of C3 and P3 ignore when null, so an erased record never blocks a new one), and replaces the names by a placeholder that is unique to that record. The tombstone of the legacy key is a **keyed hash (HMAC) made with an installation secret**, not a plain hash, because legacy keys are often sequential and a plain hash could be reversed by trying them all. Deactivating an erased record, like erasing it again, changes nothing and **succeeds** (Kotlin refuses the deactivation of an erased company today; **planned** to succeed). The removal of each address of an erased company is recorded in the audit log as a delete, without values (Kotlin records none today; **planned**). Erasure cannot be undone: an erased record takes no change to its own facts, so `PATCH`, address changes and reactivation of it are refused (the ERD names the codes); its memberships are unaffected. **The audit log never holds the personal facts of a party**, so that erasure does not leave them there: for a person and for a company of either kind, an entry says that a name, a number (the state registration included), a contact, a note, a trade name, a tax regime or a part of an address was set or changed, and not its value. It holds for every company because the kind can change later. Entries written by versions before this rule keep their values until the record is erased and they are cleaned (D5).
- **D4.** Documents in other modules that took a snapshot of a party are the documents' own data (ADR 0009, rule 4). Parties does not reach into them.

- **D5.** **What older versions kept of an erased party is cleaned** (**planned**). Versions before the audit rule of D3 wrote names, numbers, contacts and addresses into audit entries. Under the narrow exception of [spec/audit.md](../../spec/audit.md), section 7.1 ([ADR 0043](../adr/0043-redacting-audit-entries-of-erased-records.md)), those values are removed for a record that **is erased**: the company, its addresses and the person. It happens at each erasure from then on, and for records erased earlier by the job `Parties.Erasure.Clean`, which has no schedule, is started per tenant by a person with `Parties.Erase`, and can be repeated. It reaches entries in the log, audit events still waiting, failed or dead in the outbox or the audit module's dead-letter store, and stored webhook deliveries of them. Without the audit module there is nothing to clean. What the application sent elsewhere (webhook receivers, forwarded logs, backups) is outside its reach, and the documentation of the job says so.

- **D6.** **Erasing a person clears the position of their memberships** (**planned**), current and ended, because the free text of M1 ("Deputy of Jane") is about them. The memberships, their relationship names, periods and reporting lines stay. Each changed membership gets a new version, an audit entry without the value and `parties.membership.updated`, in the same transaction as the erasure. A position can no longer be written on a membership of an erased person (`Parties.Person.Erased`, field `position`); ending it and changing its manager still work. The upgrade clears the positions of people erased before. Positions of **other** people that happen to name the erased one are free text that the module cannot attribute, and stay. Erasing a company of kind `legalEntity` changes no position.

### Concurrency and repeats

- **X1.** Every operation that changes a company, a person, a membership or a relationship name requires the version the user last saw, including ending a membership, deactivating, reactivating and erasing; a stale change is refused (`412`/`428` as the API conventions define).
- **X2.** Creating a company, a person, a membership or a relationship name, and erasing, can be repeated safely with an idempotency key.
- **X3.** The rules that span rows (M2, M2a, P3 name, M4, M6, and the `vat` numbers of C8 against the tax numbers of C6) hold when two requests race: the use case runs in a **serialisable transaction** (the unit of work's `ExecuteSerializableAsync`). A request that loses a serialisation conflict is repeated from the start, at most the provider's retry count (three repeats, four attempts in all, the same bound as for other transient failures); when the attempts run out the caller gets the retryable `503 Eolent.Unavailable` with `Retry-After`, never a `500` and never a silent success. The use case must be safe to run more than once: it reads and writes only through the unit of work, makes no call to anything outside the database, and takes its ids inside the work.
- **X4.** A uniqueness rule that two requests race past and that this PRD names (a registration number, a tax number, a primary address, a name key) is answered with the **same validation error** as the check that runs first (it names the existing record where the check does), never a `500`. The data layer turns the unique-index violation into a typed error and the module maps it; every unique index the module declares has such a mapping and a test. A unique index the module does not map is a defect, not a supported outcome: the platform answers it as an unexpected error with the cause in the log.

### Contract offered to other modules (ADR 0009)

- **K1.** The module's Contracts offer, for companies and for people: **get by id**, **get many by ids**, and **search** by name, registration number, tax number and e-mail. Every result carries the **state** (active or deactivated, erased or not).
- **K2.** A company lookup returns the facts other modules snapshot into their documents: name, kind, registration number, tax number, country, general e-mail, language, the primary address and the other addresses. Nothing else is promised.
- **K3.** A lookup by the **legacy identifier** exists for migrations only, guarded by the permission `Parties.Migration.Resolve`. The permission has scope `host` in the manifest, so the permission contract keeps it out of every tenant role and out of the tenant administrator: only a host principal can hold it, through a host-level role (for example `migration`) that the installation grants to the migration run. It is not reachable over HTTP.
- **K4.** Before it stores a reference to a company or a person, a consuming module checks through the lookup that the party exists and is active.
- **K5.** **Writing through the Contracts.** The Contracts also offer `IPartyWriter` for another module that must create parties as part of its own work (the CRM converting a lead): **create a person**, **create a company** and **create a membership**. Each applies **exactly the rules of the HTTP operation of the same name** (C1 to C4, P1 to P3, M1 to M7, D-rules, the namesake confirmation, tenant and permission checks of the caller's own module). A caller confirms a namesake with the flag `confirmDistinct` on the new person, as in the HTTP body; it takes effect only when the current principal holds `Parties.People.ConfirmDistinct`, and is otherwise refused exactly as over HTTP and publishes the same events and audit entries. The caller is the current principal; the **calling module checks its own permission** before it calls (as for the Approvals Contracts), and nothing here is reachable over HTTP.
- **K6.** **A create through the Contracts is idempotent by an id the caller chooses.** This replaces the `Idempotency-Key` header of X2 on this path, which has no HTTP request to carry it. The call takes the new record's `id` (a UUID the caller derives from its own data, for example from a lead's id and the step). If the current tenant already has a record **of that kind** with that id, the call returns it unchanged and changes nothing, publishes nothing and audits nothing, whatever the other arguments are (the first call wins). Otherwise it creates the record with that id. A refusal by a Parties rule (a duplicate number, a namesake, an overlapping membership) is returned as the same validation error as over HTTP, names the existing record where the HTTP operation does, and stores nothing. An id that is the nil UUID is refused. **The id is unique per kind across the installation** (it is the primary key of the table of that kind, a UUID; people, companies and memberships are separate tables, so a person and a company may have the same id and the second create is an ordinary create, not a repeat and not a conflict), and the repeat check looks only in the current tenant, so a tenant never sees another tenant's record. When two calls race with one new id, the loser meets the primary key; the use case is repeated as for any unique violation (X3), and the repeat finds the winner's record and returns it, so both callers get the same answer. An id that already belongs to **another tenant** can never be found by this tenant, so the violation persists and is answered with the general `Parties.Request.Conflict`, which names no record and does not say where the id is used. Callers derive the id from their own data (a lead's id), so this happens only by a bug or on purpose. This gives a caller that crashed between the create and storing the result a safe repeat; it needs no table of its own.
- **K7.** **Both implementations offer the same.** The writer of K5 and K6 behaves alike in .NET (`IPartyWriter`) and Kotlin (`PartyWriter`). Each create of the writer is its own unit of work and commits by itself, so a caller does not call it inside another unit of work and finishes a half-done sequence by repeating it.

### Import

- **IM1.** **Companies and people are imported from rows** (**planned** in Kotlin), by the [import contract](../../spec/import.md): a check that writes nothing, then all rows or none. A row is the body of a create, so every rule of a create holds for it, and between the rows of one request. It needs `Parties.Companies.Import` or `Parties.People.Import` **and** the permission to create.
  - **Already there.** A company is recognised by its **registration number together with its country**, a person by their **e-mail** (both compared as C3 and P3 compare them). A row whose record exists is skipped and changes nothing.
  - **Rows without a key.** A company without a registration number or without a country, and a person without an e-mail, have no key: nothing is skipped, and each import of the row creates a record. The other unique rules still refuse it, as an error of the row: the tax number of a company (C3, C6) and the name of a person (P3; `confirmDistinct` as in a create).
  - **Linked records.** The person of a self-employed company (C7) is named by the e-mail, in `person`. Only a caller with `Parties.People.Read` can name them, as in C7: for anyone else every e-mail is unknown, so an import does not tell which people exist.
  - **What a file cannot say:** more than one address of a company (the one address of C2 it can), further numbers (C8), memberships and the hierarchy, relationship names, and the legacy identifier (G1). Rows do not change or deactivate records.

### Migration

- **G1.** Companies, people, memberships and relationship names each carry a nullable **legacy identifier** (`legacyId`: text, up to 100 characters), the identifier the record had in the system it came from. It is **unique within the tenant** per entity, and when several source systems are loaded the migration **prefixes it with the system** (for example `erp:1234`, `crm:1234`). It is internal: it is not shown or set through the HTTP API and is not part of the lookup results, and its only reader outside the module is the migration-only lookup (K3).
- **G2.** Migration order is people and companies first, then memberships (which refer to both and to each other for the hierarchy), upserting by legacy identifier, so a run can be repeated. A membership whose person or company is not loaded yet is reported, never guessed.
- **G3.** A record whose legacy key was erased (D3) is skipped and reported as erased, never inserted again. Erasure removes the legacy identifier from the record and keeps a keyed hash (HMAC with an installation secret) of it for this check.
- **G4.** **Companies, people, memberships, relationship names and addresses are loaded** (.NET and Kotlin) by the [load contract](../../spec/load.md), with a writer for each that a load program registers. What the module's database and references require rejects the row; data that only a rule for typed input would refuse is loaded and **marked**, so a person can look at it. A load publishes no events and needs no caller and no permission.
- **G5.** Erasing a person or company (D3) that was loaded also tells the load, when the application keeps one, so that a later run does not bring the record back; an application without a load has nothing to tell.

## 5. Lifecycles

| Entity | States | Transitions |
|---|---|---|
| Company, Person | active, deactivated | active → deactivated, deactivated → active (reactivate); either → erased (final, also deactivated) |
| Membership | current, ended | current → ended (by setting valid-to). Clearing valid-to again reopens it only if the overlap rule (M2) still holds |
| Relationship name | active, deactivated | active ⇄ deactivated |

## 6. Permissions

All permissions follow the [permission contract](../../spec/permissions.md).

| Permission | Allows |
|---|---|
| `Parties.Companies.Read` / `Create` / `Update` / `Deactivate` | company operations |
| `Parties.Companies.Import` | import companies from rows, together with `Parties.Companies.Create`, and with `Parties.People.Read` when a row names the person of a self-employed company (IM1) |
| `Parties.People.Read` / `Create` / `Update` / `Deactivate` | person operations |
| `Parties.People.Import` | import people from rows, together with `Parties.People.Create` (IM1) |
| `Parties.Memberships.Read` / `Create` / `Update` / `End` | membership and hierarchy operations |
| `Parties.RelationshipNames.Manage` | relationship names |
| `Parties.People.ConfirmDistinct` | confirm that two people with the same name are different humans (P3) |
| `Parties.Erase` | erase a company or a person (separate on purpose) |
| `Parties.Migration.Resolve` (scope `host`) | the migration-only lookup (K3) |

There is no row-level restriction in v1: a user who may read companies reads all companies of the tenant.

## 7. Events

`parties.company.created`, `.updated`, `.deactivated`, `.reactivated`, `.erased`; the same five for `parties.person`; `parties.membership.created`, `.updated`, `.ended`. An event carries the id, the tenant and what changed, and only what a consumer needs to keep a cache or a block in step. Company events carry the identifier and the kind (the name of a company of kind `naturalPerson` is the name of a human, so no company name is in an event). Person events carry the identifier only: the names of a person are sensitive properties, which the platform keeps out of events, so a consumer asks the lookup. Membership events carry the identifiers of the membership, the company and the person. The exact data of each is fixed in the module's manifest.

## 8. Out of scope for v1

- Relationships **between companies** (parent group, branch, supplier of). Expected to be a CRM extension.
- Bank accounts of a party. They are kept by the module that needs them (invoicing keeps the seller's accounts).
- Detecting and merging duplicates beyond the unique registration number (C3).
- Sales or marketing data (stages, segments, consent records). CRM adds them, keyed by the party id.
- Any external register lookup. Import that updates records, or that carries memberships or several addresses (IM1 says what it does).
- Credentials, user accounts and login. People here are contacts, not users; the identity module owns users.
- Updating or deactivating a party through the Contracts. Only the three creates of K5 are offered; other changes stay with the HTTP API and the party's own screens.

## 9. Decisions on the open questions

1. **Tax number:** unique per country within a tenant, like the registration number (C3), because v1 has no company groups.
2. **Language:** one preferred language per person and per company is enough.
3. **Position text:** free text (M1), not a controlled list.
4. **Date of birth:** not stored in v1; the confirmation in P3 is the only way to tell namesakes apart.
5. **Primary contact:** no flag. "The first current membership with the relationship `contact`" is the primary contact, by the order in which the memberships were created.
6. **Fields of an older system** (2027-01-02): a company has a trade name, a tax regime and a state registration (C1). A date of birth, an identity card number and a role of customer or supplier are not added.

No open questions remain for v1.

## 10. Enforced by

This section lists the checks that keep the code in line with this PRD. The module exists ([eolent-parties-dotnet](https://github.com/eolent/eolent-parties-dotnet), `src/Eolent.Parties`). Every test is tagged with the requirement it proves, and `scripts/requirements-check.mjs` runs in the module repository's CI and fails when a requirement has no test, except D4 (nothing of the module's own to test: it reaches into no document). The rules that span rows (M2, M2a, M4, M6) run in the application layer. Requirement X3 asks for a serialisable transaction around them; the platform feature (`ExecuteSerializableAsync`, planned in eolent-dotnet `docs/plans/kernel-isolation-unique-events.md`) is not shipped yet, so until the Parties change that uses it merges, two requests that race can both pass the check, and a database constraint backs M3 and C2, C3 and P3 only.

**Where the implementations differ:** reading both on 2026-12-29 found that Kotlin had no writer of K5 (K7), refused to deactivate an erased company and recorded no audit entry for the addresses an erasure removes (D3). All three are fixed in Kotlin (checked on 2026-12-30). One difference is left: a refusal that names an existing record (a duplicate of C3, C8 or P3, an overlap or a namesake of M2a, a code of R1) gives its id in the error detail in .NET and not in Kotlin, because a validation item of the Kotlin kernel takes no named arguments yet (**planned**).

| Requirement | Check |
|---|---|
| C2 (one primary address), C3 (registration and tax number), P3 (e-mail) | Unique indexes in the persistence layer: a unique index on the company id and the nullable marker that is `true` only for the primary address (C2), and indexes on tenant, country and number (C3) and tenant and e-mail (P3) that ignore null values, and a contract test run against PostgreSQL and SQL Server |
| M3 (manager in the same company) | A composite foreign key on the membership table (see the [ERD](../erd/parties.md)) |
| M2, M2a, P3 (name), M4, M6 (on PostgreSQL a database exclusion constraint MAY back M2 as well; SQL Server has none) | Checks in the domain layer, run in a serialisable transaction (X3) because SQL Server has no exclusion constraint and these rules span rows (overlap, namesakes, recursion), plus domain tests and a concurrent-writers contract test on both databases |
| X3 | The unit of work's serialisable execution (platform, tested on both databases) and a contract test with two writers that must not both pass |
| X4 | The typed unique-violation error of the data layer (platform) and a contract test where two creates race for one number |
| C4, M1, R1, R2, M5, M7 | Domain and acceptance tests of the module |
| C5 | The platform's tenant-isolation checks, and a conformance test that a second tenant sees none of the first tenant's parties |
| P1, P2, C1 | Acceptance tests of the module (create, read, change, search) |
| D1, D2, D3, D4 | Domain tests of deactivation and erasure; a test that erasure leaves memberships, excludes the record from P3 and M2a, and stores a keyed tombstone |
| K1, K2, K4 | The module's Contracts tests (what a lookup returns, state included) |
| K5, K6 | Contracts tests: each create applies the HTTP rules and refuses what HTTP refuses with the same error; a repeat with the same id returns the first record with no second event; a different kind with the same id is an ordinary create; an id of another tenant is not a repeat; two calls racing with one id create one record and both return it; an id of another tenant is answered with `Parties.Request.Conflict` and no data |
| K3, G1–G3 | A test that the manifest declares `Parties.Migration.Resolve` with scope `host`, that no tenant role or administrator holds it and that no HTTP route reaches the lookup, plus migration tests of order, upsert and the erased skip |
| X1, X2 | The black-box conformance suite for concurrency and idempotency |
| Permissions, events | The module manifest, validated by `npm run validate` and by the manifest checks |
| IM1 | HTTP tests of the module on both databases: the check that writes nothing, all or nothing, the keys and a row without one, linked people by e-mail, and every e-mail unknown without `Parties.People.Read`, both permissions. **Planned, not running** in Kotlin |
| C2 (the address of a create) | **Planned, not running**: HTTP and import tests of the primary address, of a missing and a wrong country with their pointers, and that a refused request creates nothing |
| C6 | **Planned, not running**: domain tests of the comparison form (with and without prefix, `EL`, `XI`, a prefix of another country), an upgrade test with existing duplicates, a race test on both databases, a migration test that the second record is refused and named |
| C7 | **Planned, not running**: HTTP tests of a create with `personId` and its refusals, a test that erasing the person erases the company created that way, and screen tests of the picker and of the erasure confirmation |
| C8, C9 | **Planned, not running**: domain and HTTP tests of the uniqueness, search, erasure and audit redaction of further numbers; a screen test that editing an address keeps its identifier |
| K7 and what D3 says of erased companies | In both implementations: tests of the writer (K5 to K7), a test that deactivating an erased company changes nothing and succeeds, and one that no audit entry from creation to erasure holds a personal fact, the addresses of an erased company included |
| D5 | **Planned, not running**: a test that writes entries and waiting events with values as an older version did, erases, and finds no value anywhere while the entries, their actors and times are unchanged; a record that is not erased stays untouched; a repeat changes nothing |
| D6 | **Planned, not running**: tests of the erasure of a person and of the linked company of a natural person, current and ended memberships, the refusal of a later write, the upgrade |
