# Trial: new screens on the tables of an existing application, third run

A third run of 2 January 2027, made to see whether the fixes made after the [second run](existing-application-second-run-2027-01.md) work. The application is the same kind of setup: an existing open-source ERP on another framework, 69 tables in PostgreSQL, invented data (1,200 customers, 200 suppliers, 900 products, 1,500 orders, 757 invoices), which keeps running beside the new one. A coding agent did the owner's part, following [screens over an existing database](https://github.com/eolent/eolent-dotnet/blob/main/docs/database-first.md), and drove the browser.

> **Not released.** The run used the .NET backend and the React kit built from the `main` branches of that day. No release has the import command yet. One local change was needed to build: an older patch of the .NET SDK was named in `global.json` than the repository asks for.

## What was done

The same as in the second run: the report of the whole database with a user that may only read, 18 tables of customers, suppliers, products and sales imported into one module (eight entities switched to writing, the sales read-only), the module and screens generated, the adoption script applied, the application's database user granted what the report lists, and sign-in added with the guide's block of code.

The generated application built without warnings, and its 211 backend tests (6 of them check the architecture) and 211 web tests passed at the first try (the second run had 163 and 188). Seven pages of the old application answered the same before and after the adoption script (an eighth address answered 404 both times).

## The gaps of the second run

| Second run | Third run |
|---|---|
| The list of orders did not show the customer, the total or the state | **Partly fixed.** It now shows number, payment term, state, total and date. **The customer is still missing**, so there is also no filter by customer (below) |
| The list of products showed no category | **Fixed.** It shows category and origin, and filters by both |
| No filter by state on orders, none on products | **Fixed.** The filtered orders matched the database |
| Orders could not be sorted by date or amount | **Partly fixed.** By amount and by number, both ways, and the order matched the database. **Not by date**: the column may be empty in this database, and a list is sorted only by a value that every record has |
| An order number showed as `1,238` on the record page | **Fixed** |
| Amounts lost their trailing zeros (`879`, `175.8`) | **Partly fixed.** Right in lists and on the record page (`879.00`). The lines and instalments shown inside an order still read `175.8` and `293` |
| The shared parent tables got menu entries, and the same order was listed twice on the customer's page | **Fixed** for sales: no menu entry, and each order is listed once. The shared table of people keeps its entry, as one of its rows is neither a customer nor a supplier |
| A customer is not found by tax number or e-mail | Unchanged, on purpose |
| Labels are column names, plurals are English, a line is named by a random-looking code | Unchanged: `Fornecedors`, `Pedidovendas`, `Itensvenda 9f072839` |

The report of the whole database asks the same 211 questions, 158 of them for writing.

## What still fails

- **A list does not show a reference to a record over several tables.** A customer here is one record over a table of people and a table of customers. The order refers to the second, so the import does not see that the record has a name, and leaves the customer out of the orders' columns. The owner can write the columns in the answers; tried here, the list then showed the customer's name and filtered by it.
- **Columns changed later reach the screens only by hand.** The second `--generate` leaves the screens as they are and says so, with the command to run: delete the unchanged screen files and run the web generator for the entity.
- **The report takes a sort that the generator refuses.** `sortBy` with a column that may be empty is accepted by `db import` and listed in the report, and `--generate` then stops with a message.
- **The orders on the customer's page show few columns**: number, payment term, quotation and a yes/no field; not the total, the state or the date.

## What else was checked again

| Check | Result |
|---|---|
| A new customer (two tables) and a change of a product from the new application | Accepted; the old application opens the new customer and shows the new price |
| A change saved by the old application | Shown after a reload |
| The old application saves a record while the new form is open | Refused with "This record changed meanwhile"; loading the current version asks before it discards what was typed |
| Changes made in the new application | In the audit log |
| An order found by its number, a product by its code | Yes |
| Delete of a product, create of a read-only order, over the API | Refused |

## What an owner still cannot do

As before: rely on the old business rules (totals and stock are in the old program's code), change one record safely in both applications (a form opened in the old application before a change made in the new one saves over it without a warning), see a creator in the old application for records made in the new one, or delete a record of the old tables.

## What it does not show

- That the old application can be switched off.
- Real data and real users.
- Other databases, or the Kotlin backend.
- Not repeated from the first run: users without rights, a second tenant, the rollback script, and creating and deleting in the old application after the adoption script.
