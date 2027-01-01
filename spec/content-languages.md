# Texts in several languages

> **Status:** draft `0.1`, not implemented yet.

Some texts of a record are needed in more than one language, such as the name of a product. This is data, not the [messages of the interface](localization.md). The decision is [ADR 0054](../docs/adr/0054-content-in-several-languages.md).

## 1. Declaring

An entity MAY list `translatedProperties` in the manifest: string properties of its create request and representation, long text included ([API conventions](api-conventions.md) section 4). A property that is a secret, listed in `sensitiveProperties`, part of the entity's key, a code or an enumeration MUST NOT be listed; an implementation refuses such a manifest. A module with such an entity depends on the module `localization`. An entity without the property is unchanged.

## 2. The languages of a tenant

The setting `Localization.ContentLanguages` (`string`, scope `tenant`, default empty) lists BCP 47 tags separated by commas, at most 20, for example `cs,en,de`. A value with a tag that is not well formed, or with a tag twice (compared without case), is `400 Eolent.Validation`.

- The **first** tag is the **main language**: the language of the plain properties. Changing the first tag moves no text.
- The others are the **offered languages** of translations.
- Empty, or one tag, means that there are none.

Any signed-in user reads the list with `GET /api/v1/localization/content-languages` (`operationId` `localizationContentLanguagesGet`, `tenantScoped`, no permission): `200` with `{ "languages": ["cs", "en", "de"] }`, an empty array when the setting is empty.

This list is independent of `Localization.DefaultCulture` and of the interface languages.

## 3. The plain properties

A translated property keeps its name, type, rules and meaning. It holds the main text. It is what create and update write, what reads return, what filters, sorting and unique rules compare, and what lookups, the names of linked records, events and documents carry. **No parameter or header changes that.**

## 4. All languages

The read of one record, and the answers of create, update and an action that answers the record, have the property `translations`: an object whose keys are offered languages and whose values are objects of the translated properties that have a text in that language.

```json
{ "name": "Židle", "translations": { "en": { "name": "Chair" }, "de": { "name": "Stuhl", "description": "..." } } }
```

It is `{}` when there is none. A language or a property without a text is left out. Items of a list do **not** have `translations`.

Create and update accept `translations`:

- **Update (merge patch).** Merged as [RFC 7396](https://www.rfc-editor.org/rfc/rfc7396) says: an absent language or property is unchanged; `null` for a property removes that text, for a language all texts of that language, and for `translations` itself the texts of every offered language.
- **Replace (`PUT`).** An absent or `null` `translations` changes nothing, so a client that does not know translations does not remove them. A present object replaces the texts of the offered languages.
- An empty or blank string is the same as `null`: there is no empty translation.
- A key that is not an offered language, the main language included, or a property that is not translated, is `400 Eolent.Validation` with an `Eolent.Validation.UnknownValue` item at its pointer, such as `/translations/fr` or `/translations/en/price`. Keys are compared without case and written as the setting has them.
- The largest length of the plain property applies to each text (`Eolent.Validation.TooLong`). A rule that a property is required does not apply to translations.

A change of a translation is a change of the record: it needs the permission of the record's update, changes its `version`, and `If-Match` applies. There is no permission for translators.

## 5. One language

The read of one record and the list of such an entity accept the query parameter `language`, a BCP 47 tag. The answer then also has, on the record or on each item, `localized`:

```json
{ "name": "Židle", "localized": { "language": "en-GB", "name": "Chair" } }
```

- `language` repeats the tag as asked.
- It has each translated property that the representation has and that has a value: the text of the asked language, else of its parent tags (`en-GB`, then `en`), else the main text. Each property falls back on its own.
- A well-formed tag that is not offered gives the main texts. A value that is not a tag is `400 Eolent.Validation`.
- `Accept-Language` does not choose it, and the plain properties do not change.
- A list item has no long-text property in `localized` either.

## 6. Search, sort, filters, unique rules

- `q` on a searchable list looks into the translated properties that it searches in the plain form, in **every offered language** as well. A record is in the result once.
- Sorting, filters and unique rules use the plain property only. Two records may have the same translation.

## 7. Languages that are taken away

The texts of a tag that is no longer offered are kept. They are not in `translations`, `localized` or a search, a request that names the language is refused as in section 4, and a replacement or `"translations": null` does not remove them. Offering the tag again shows them again. A tag that becomes the main language keeps its stored texts hidden too; they do not overwrite the plain properties.

## 8. The rest of the framework

- **Ownership.** Translations are reached only through their record: tenant, [record access](record-access.md) and soft delete apply. They are removed in the same unit of work as a hard delete or a purge.
- **Audit.** The change set of the record's entry has one item per changed text, with the path `/translations/en/name`, `old` and `new`. A redaction of an erased record includes them when the property became sensitive.
- **Events** carry what they carry today, never translations. An update that changes only translations publishes the update event.
- **Import.** A row may have `translations`, as a create request does.
- **Load.** A [load](load.md) writes the plain properties only.
- **Documents** use the plain text. A module that prints in another language takes the texts when the document is made and keeps them with it.
- **Export** of a list has what the list's items have.

## 9. Storage

The kernel keeps translations in one table of its own, keyed by tenant, entity, record, language and property, with the text. A module adds nothing to its tables. It works the same for [imported entities](../docs/adr/0018-imported-entities.md), whose tables are not changed; their versions MUST include the translations.

## 10. Screens

In outline: a form shows a translated field with a choice of language, the main one first, and marks a language without a text; lists and lookups show the main text, and MAY ask with `language` set to the interface language when that is offered; the settings screen says that changing the first language moves no text.

## 11. Conformance

The category **content languages** runs when the deployment claims `contentLanguages`. The fixtures name a resource with translated properties and a principal that may also set `Localization.ContentLanguages`; the suite sets the languages of tenant A itself. It checks the list of languages, create and read with `translations`, the merge patch, that changing only the plain text keeps the translations, the refusals, `localized` with its fallback and unchanged plain properties, that a list has no `translations`, search in another language, sorting by the main text, another tenant, the version, the audit items, and that a removed language is hidden and comes back. `PUT`, unique rules, events, imports, imported entities and long text are tested in each implementation's own tests.
