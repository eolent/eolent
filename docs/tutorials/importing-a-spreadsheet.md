# Tutorial: records from a spreadsheet

You have a price list in a spreadsheet and want it in your application. At the end your lists have a button, _Import from Excel_, that checks a file row by row and creates all of it or nothing.

**This needs an Eolent release after `0.2.0-alpha.20`.** The commands were run with the .NET backend, built from the source of the coming release. The Java backend has the same feature (`docs/import.md` in [eolent-kotlin](https://github.com/eolent/eolent-kotlin)); its commands were not run for this page. The rules are in [`spec/import.md`](../../spec/import.md).

In Claude Code, the [Eolent plugin](https://github.com/eolent/eolent-claude-plugin) has a skill, `import-spreadsheet`, that walks through these steps with you.

You need .NET 10, Node, Docker, and an application with screens and a sign-in that you can use (for a trial sign-in see [screens on an existing database](screens-on-an-existing-database.md#8-a-sign-in-to-try-it-with)). `eolent` below is `dnx Eolent.Cli@<version> --yes`.

## 1. Entities with an import

A new entity that has screens gets an import (run `npm install` in `web` once before `web sync`):

```bash
eolent module add Catalog --entity Supplier --plural Suppliers --field name:string:required:100 --ui
eolent entity add Product --module Catalog --field code:string:required:20 --field name:string:required:100 --field price:decimal:required:precision=12,2 --field stock:int --field 'kind:string:values=Goods|Service:default=Goods' --field available:date --field active:bool --field supplierId:guid:ref=Supplier --field note:string:500 --key code --ui
eolent migrations add AddCatalog
dotnet run --project src/Shop.Host -- --migrate
eolent web sync
```

`--key code` matters: a row whose code already exists is skipped. **Without a key, the same file sent twice makes every record twice.**

For an entity that was made without one:

```bash
eolent import add --module Catalog --entity Note --dry-run
eolent import add --module Catalog --entity Note
eolent migrations add AddNote      # only if the entity is new too
eolent web sync
```

`web sync` does not add the button to a screen that already exists, and the screens command does not overwrite it. With your work committed, move the screen aside, write it again and compare:

```bash
mv web/src/modules/catalog/note.tsx ../note.before.tsx
npx --package @eolent/web@<version> eolent-web screens --definition src/Shop.Catalog/entities/Note.json --web web
git diff --no-index ../note.before.tsx web/src/modules/catalog/note.tsx
```

On a screen you have not changed, the difference is three lines. If you changed it, take your file back and add those three lines.

## 2. Who may import

A person needs both `Catalog.Products.Import` and `Catalog.Products.Create`. Without both there is no button.

## 3. The file

Open the list, choose _Import from Excel_ and then _Download template_. Write one record in each row.

- **The file must be `.xlsx`.** A `.csv` is not read: open it in your spreadsheet program, check the columns, and save it as `.xlsx`.
- Keep the template's column names. A column it does not know stops the whole file, so remove totals and notes of your own.
- Only the first sheet is read. Empty rows are skipped, and the row numbers in errors are the sheet's own.
- A code such as `00123` keeps its zeros in the template's text column.
- A supplier is written by its name. Capitals and spaces around it do not matter. It must exist already, so import the suppliers first.

**Numbers and dates** are safest as real number and date cells. Typed as text, they are read in the language your screens are in:

| Typed as text | English screens | Czech screens |
|---|---|---|
| `12.50` | read | read |
| `42,50` | refused | read |
| `1 200` | read | read |
| `1.234,00` | refused | refused |
| `2026-03-04` | read | read |
| `1. 3. 2026`, `31.12.2026` | refused | read |
| `3/4/2026` | refused | read, as 3 April |
| `yes` | read | refused |
| `ano` | refused | read |

`true` and `false` are read in both.

## 4. Check, correct, import

Choose the file. Nothing is saved yet: the window lists every wrong row with its column, the value in the file and the reason, and you can download that list. Correct the file and choose it again. When the check is clean, the button says how many records it will create. Press it, then look at the list and at one record: accents, dates, amounts.

A code that appears twice in the file stops the file: both rows are listed, and you decide which stays. A code that is already in the application only skips that row, so a changed price in it is **not** written. Sending an imported file again answers that there is nothing to create.

## What it does not do

It creates records and never changes one. It reads one sheet. It does not attach files. At most 5,000 rows fit in one file unless the operator sets another limit.
