# Trial: new screens on the tables of an existing application

A trial run of 30 December 2026. It puts an Eolent application on the database of an application that somebody else wrote, while that application keeps running ([imported entities, ADR 0018](../adr/0018-imported-entities.md)). This page says what worked and what an owner still cannot do.

> **Not released.** The run used the .NET backend and the React kit built from source. No release has the import command yet.

## The application

A public open-source ERP on another framework, with 69 tables in PostgreSQL. Its name is left out on purpose. The data was invented: 1,200 customers, 200 suppliers, 900 products, 1,500 orders and 757 invoices.

## What was done

1. A command read the database with a user that may only read, and wrote a report. It changed nothing.
2. The questions of the report were answered: 186 for the whole database, 158 of them needed only for writing.
3. A second command wrote two modules with their screens: 12 tables of customers, suppliers and products that may be written, and 6 tables of sales, read-only. The other 41 tables were only read and described in the report: nothing was generated for them, so what follows was tried on 18 tables, not on the whole database.
4. A generated script added the columns that Eolent needs to the old tables and filled them. The old columns and their data stay as they are.

## What worked

| Check | Result |
|---|---|
| Tables read | 10 of the 69 are the old framework's own and were skipped; the other 59 became 57 entities |
| A customer spread over up to three tables | One record on one screen |
| Changes and new records from the new screens | Correct in the old application, which kept its own time of creation |
| Changes and new records from the old application | Correct on the new screens after a reload |
| The old application saves a record while the new form is open | The new form is refused with a clear message |
| The old application's pages after step 4 | Answered as before; creating and deleting there still worked |

A refusal by a rule of the old database, a user who may only read, a user without rights and a second tenant were checked in the browser on a small sample database.

The run found faults, which were fixed before it was finished: generated code that did not compile for one shape of tables, database rights that were not enough for the first migration, and a repeated import that blocked the next step.

## What an owner still could not do

- **Find a record.** Lists of imported entities had no search, sorting or filters.
- **See an order as a whole.** Its lines and instalments were separate lists.
- **Change one record safely in both applications.** The old application overwrites with an old form without a warning, and its changes are not in the audit log.
- **Rely on the old business rules.** Totals, stock and cash are in the old program's code; tables with such rules are best left read-only.
- **Delete** a record of the old tables.
- **Sign in without code.** The sign-in and the access endpoint were written by hand.

## What it does not show

- That the old application can be switched off. It is a first step beside it.
- Real data and real users: a coding agent did the owner's part and drove the browser.
- Other databases, or the Kotlin backend.
- More than one application.
