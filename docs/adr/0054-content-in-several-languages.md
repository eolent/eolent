---
id: ADR-0054
rules:
  - id: ADR-0054-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.kt']
    text: This rule is only about translated properties of a record. The plain property must always hold the text in the main language, and no request or language choice may change what a plain property returns or what writing it changes.
  - id: ADR-0054-R2
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.kt']
    text: This rule is only about translated properties of a record. A translation must be read, searched and written only through its record, with the record's tenant and permission rules, and must be removed in the same unit of work that removes the record.
  - id: ADR-0054-R3
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt', 'modules/**/*.kt']
    text: This rule is only about translated properties of a record. The texts of a language that the tenant no longer offers must be kept, hidden from reads, searches and writes, and never deleted by changing the list of languages or by replacing a record.
---

# ADR 0054: Texts of a record in several languages

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

A small business that sells abroad needs a product's name and description in Czech and in English. This is data, not the interface: the [localization contract](../../spec/localization.md) translates messages and says that data is returned as stored.

Django applications commonly solve it with a library: one adds a column for each language to the model's table (django-modeltranslation), another keeps a second table with a row for each language (django-parler). The first needs a schema change for each new language; with the second the choice of the current language often hides which text a save changes.

## Decision

The contract is [spec/content-languages.md](../../spec/content-languages.md).

1. **Declared per property**, in the manifest: `translatedProperties` of an entity. Without it nothing changes.
2. **The tenant chooses the languages** in one setting, `Localization.ContentLanguages`. The first is the main language. Empty means one language and no translations.
3. **The plain property stays.** It is the main language, everywhere: in every existing request, list, filter, sort, unique rule, event, lookup and document.
4. **Other languages are added next to it.** `translations` on a record holds them all, and a merge patch changes one text. `?language=en` on a read adds `localized` with the texts in that language, falling back to the main one. No plain property changes its meaning.
5. **Search** looks into the main text and every offered language. Sort, filters and uniqueness use the main text.
6. **One table of the kernel** holds the translations of all entities.
7. **A language taken off the list** keeps its texts, hidden.
8. **Permissions, version and history** are those of the record.

## Choices and why

| Question | Recommended | Why | Other choices |
|---|---|---|---|
| Where the main text is | In the property, as today | Additive: old clients, imports, reports and existing data work unchanged | All languages in the translation table: every query and unique rule changes |
| Reading one language | A separate `localized` object | A client that writes back what it read cannot overwrite the main text with a translation | Replacing the values of the properties by `?language` or `Accept-Language`: shorter to use, loses data by mistake |
| Choice of language | A query parameter | `Accept-Language` says which messages a person reads, not which catalogue they want | `Accept-Language` |
| Offered languages | One setting, first is main | One thing to set; independent of the interface language | Two settings; a languages table with names and order |
| Fallback | Parent tag, then main | Predictable and per text | A chain the tenant configures |
| Storage | A kernel table | The same on every database, no migration of a module when a property is added, works for imported entities without touching their tables | A JSON column on each table: deleted and versioned with the row for free, but three databases search JSON differently and imported tables get no column. A column per language: a migration per language |
| Search | All offered languages | A person finds a product by the name they know | Main only: simpler and faster |
| Load of old data | Main texts only at first | The load contract needs no change yet | Translations as load targets now |

## Consequences

- Changing which language is first moves no text; the screen that changes it has to say so.
- Every read by id of such an entity reads one more table, and a search joins it.
- A list in a person's language is sorted by the main text.
- An issued document must not change when somebody edits a translation: a module copies the texts it prints to its own records, as it does with prices.

## Not decided here

Translations in a load, messages of the interface edited by a tenant, numbers and prices per market, slugs and web addresses per language, machine translation and the state of a translation (missing, outdated, approved).
