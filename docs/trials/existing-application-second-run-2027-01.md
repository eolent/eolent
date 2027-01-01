# Trial: new screens on the tables of an existing application, second run

A second run of 1 January 2027, made to see which findings of the [first run](existing-application-2026-12-30.md) are fixed. The application is the same kind of setup: an existing open-source ERP on another framework, 69 tables in PostgreSQL, invented data (1,200 customers, 200 suppliers, 900 products, 1,500 orders, 757 invoices), which keeps running beside the new one. A coding agent did the owner's part, following [screens over an existing database](https://github.com/eolent/eolent-dotnet/blob/main/docs/database-first.md), and drove the browser.

> **Not released.** The run used the .NET backend and the React kit built from the `main` branches of that day. No release has the import command yet.

## What was done

1. The report of the whole database was made with a user that may only read.
2. 18 tables of customers, suppliers, products and sales were imported into **one** module, as the guide says, so that a customer's orders show on the customer's page. Eight entities were switched to writing; the sales are read-only.
3. The module and its screens were generated, the adoption script was applied with `eolent db adopt`, and the application's own database user got the grants of the report.
4. Sign-in was added with the guide's block of code.

The generated application built without warnings, and its 163 backend tests and 188 web tests passed at the first try. Seven pages of the old application answered the same before and after the adoption script (an eighth address answered 404 both times).

## The findings of the first run

| First run | Second run |
|---|---|
| No search, sorting or filters on imported lists | **Partly fixed.** Search works, sorting works where the import offered it, and large pickers are searched. The lists lack the columns to filter by, and orders cannot be sorted by date or amount (below) |
| An order and its lines were separate lists | **Fixed.** The order's page shows its lines and instalments, and the customer's page shows the customer's orders. The values matched the database for the order that was compared |
| 186 questions in the report, 158 needed only for writing | **Not fewer in the report, few before the first screen.** 211 questions, still 158 for writing; the new ones ask whether a table's key is a number that people use. In a check with 11 of the tables, four answers were enough to generate: two about the other application and two about time columns |
| Labels were the database's names | **Open.** Codes now show as words once they are named. Field, entity and menu labels are still the column and table names with spaces, without accents |
| Sign-in and the access endpoint written by hand; a plain login endpoint broke the API description | **Half fixed.** The access endpoint is written by the import. The login is still code of yours, but the guide gives it, and with it the client was generated and type-checked |
| No guide from start to end | **Fixed.** The guide led to a running application |

## What else worked

| Check | Result |
|---|---|
| A new customer (two tables) and changes of a customer and a product from the new application | Accepted; the old application opens the new customer and shows the new price |
| A change saved by the old application | Shown after a reload |
| The old application saves a record while the new form is open | Refused with "This record changed meanwhile"; loading the current version asks before it discards what was typed |
| Changes made in the new application | In the audit log |
| An order found by its number | Yes |
| Delete of a product, create of a read-only order, over the API | Refused |

## What an owner still cannot do

- **See the important columns of a list.** The list of orders shows the number, two yes/no fields, the freight code and the date: not the customer, the total or the state. The list of products shows no category. The report and the entity's definition name the intended columns, but the screens of the run did not read them; they showed the record's name (on orders, the number) and the next four fields, long texts aside, and the column chooser offered only those. So there was also **no filter** by state on orders, and none on products at all, although the API has them. A pull request that adds this to the kit ([eolent-react #296](https://github.com/eolent/eolent-react/pull/296)) was merged after the run and was not tried.
- **Sort orders by date or amount.** The import offered no sorting for them; the owner has to write it in the answers.
- **Find a customer by tax number or e-mail.** Only the name is searched. This is on purpose for numbers of a person; the owner can add fields to the search.
- **Read the screens as business words.** Plurals are made the English way, also of words of another language. A line of an order is named by a random-looking code. The labels can be edited by hand in the web project.
- **Read numbers as written.** An order number shows as `1,238` on the record page (the list says `1238`), and amounts lose their trailing zeros (`879`, `175.8`).
- **Keep the menu short.** The shared parent tables of people and of sales get menu entries of their own, so the same order is listed twice on the customer's page.
- **Rely on the old business rules, or change one record safely in both applications.** As before: totals and stock are in the old program's code. A form opened in the old application before a change made in the new one saves over that change without a warning (the other way round it is refused, see above). Records made in the new application have no creator in the old one.
- **Delete** a record of the old tables. This is decided: no delete in tables that another application writes.

## What it does not show

- That the old application can be switched off.
- Real data and real users.
- Other databases, or the Kotlin backend.
- Not repeated from the first run: users without rights, a second tenant, the rollback script, and creating and deleting in the old application after the adoption script.
