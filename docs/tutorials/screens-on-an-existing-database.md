# Tutorial: screens on an existing database

You have a PostgreSQL database that another application uses. At the end you have an application with sign-in that lists and shows its records. No data is copied into the application. Each imported table gains one column, `eolent_id`, so the other application has to keep working with it: try that on a copy before you change the live database.

**This needs an Eolent release after `0.2.0-alpha.20`.** Releases up to that one cannot write the module. The commands were run on PostgreSQL 18 with the .NET backend, built from the source of the coming release. SQL Server (.NET) and the Java backend were not run for this page; see `docs/database-first.md` in [eolent-dotnet](https://github.com/eolent/eolent-dotnet) or [eolent-kotlin](https://github.com/eolent/eolent-kotlin), in the same release, which also lists what is not safe.

In Claude Code, the [Eolent plugin](https://github.com/eolent/eolent-claude-plugin) has a skill, `database-first`, that walks through these steps with you.

You need .NET 10, Node, Docker and `psql`. `eolent` below is `dnx Eolent.Cli@<version> --yes`.

## Before you start

- **Work on a copy** of the database, never the live one, until the other application has run on the changed copy.
- Know **who writes the tables**, and that a backup of the live database can be restored.
- Eolent reads at first. Nothing on the screens changes a record until you say so, table by table.

## 1. A sample database

To follow along, make a database `shopdb` with this schema. With your own, skip this.

```sql
CREATE SCHEMA shop;
CREATE TABLE shop.customers (id serial PRIMARY KEY, name varchar(100) NOT NULL, email varchar(200) UNIQUE, created timestamp NOT NULL DEFAULT now());
CREATE TABLE shop.orders (id serial PRIMARY KEY, customer_id int NOT NULL REFERENCES shop.customers(id), number varchar(20) NOT NULL UNIQUE, status char(1) NOT NULL CHECK (status IN ('O','I')), total numeric(12,2) NOT NULL, ordered date NOT NULL);
CREATE TABLE shop.order_lines (id serial PRIMARY KEY, order_id int NOT NULL REFERENCES shop.orders(id), description varchar(200) NOT NULL, quantity int NOT NULL, price numeric(12,2) NOT NULL);
INSERT INTO shop.customers (name,email) VALUES ('Alena Nováková','alena@example.com'),('Žofie s.r.o.','info@example.org');
INSERT INTO shop.orders (customer_id,number,status,total,ordered) VALUES (1,'2026-001','O',99.80,'2026-03-01'),(2,'2026-002','I',1500,'2026-04-03');
INSERT INTO shop.order_lines (order_id,description,quantity,price) VALUES (1,'Jablka',2,39.90),(1,'Doprava',1,20),(2,'Med',10,150);
```

## 2. Two database users

As the owner of the database, with two passwords of your own: one user that only reads, for the import, and one for the application.

```sql
CREATE ROLE reader LOGIN PASSWORD '<a password>';
GRANT USAGE ON SCHEMA shop TO reader;
GRANT SELECT ON ALL TABLES IN SCHEMA shop TO reader;
CREATE ROLE eolent_app LOGIN PASSWORD '<another password>';
```

Write the two connections into two files **outside** your repository, and `chmod 600` them. Do not paste a password into a chat or a command line.

```bash
# reader.env
EOLENT_DB_CONNECTION='Host=localhost;Port=5432;Database=shopdb;Username=reader;Password=<a password>'
# app.env
APP_CONNECTION='Host=localhost;Port=5432;Database=shopdb;Username=eolent_app;Password=<another password>'
```

The two names are read by different programs. `eolent db import` reads `EOLENT_DB_CONNECTION` (or the variable that `--connection` names): the user that only reads. `APP_CONNECTION` is what the application itself and its migrations read: `eolent_app`.

## 3. The application and the report

```bash
eolent new Shop --auth own --web
cd Shop
git init && git add -A && git commit -m start
set -a; . <path to reader.env>; set +a
eolent db import --module Sales --schema shop --tables customers,orders,order_lines --dry-run
eolent db import --module Sales --schema shop --tables customers,orders,order_lines
```

The import changes nothing in the database. It writes a report to read (`import/Sales.import.md`), the same questions to answer (`import/Sales.import.json`), and two SQL scripts.

## 4. Answer the report

Open the `.md` file and write your answers into the `.json` file. For the sample:

- the four questions in `compatibility`: `safe` (nothing else writes this sample);
- `customers.created`: `timestamp.confirmed` is `true`;
- the codes of `orders.status`: the names `Open` for `O` and `Invoiced` for `I`.

Run the same `db import` again, until its `Next:` line offers `--generate`. What is still listed then is needed only to switch writing on. For your own database, do not guess: ask the people who know what a code means.

## 5. The module

```bash
eolent db import --module Sales --generate --ui
dotnet build
dotnet test
cd web && npm install && cd ..
eolent web sync
cd web && npm run typecheck && npm test && cd ..
```

## 6. The adoption script, on the copy

The screens need one added column, `eolent_id`, in each imported table. **Read the script first**, `import/Sales.adopt.postgresql.sql`, then run it as the owner of the tables, not in a transaction:

```bash
psql -v ON_ERROR_STOP=1 -d shopdb -f import/Sales.adopt.postgresql.sql
```

If the script stops partway, for example because a long transaction kept a table locked, do not go on to the next step. Fix what the message says and run the same command again: both scripts of the import are written so that each statement first looks at what is already there (their generator is [AdoptionScripts.cs](https://github.com/eolent/eolent-dotnet/blob/main/src/Eolent.Cli/Db/AdoptionScripts.cs) in eolent-dotnet). To give up instead, run the script of step 10, `import/Sales.rollback.postgresql.sql`.

Then run the statements under **Grants** in `import/Sales.import.md`, as a user that may grant them. Besides the rights on the imported tables they create the schema `eolent`, owned by `eolent_app`, and make it that user's default, so the application needs no right to create a schema of its own. Now let the other application, or a person's usual work in it, run against the copy.

## 7. The application's own tables

```bash
set -a; . <path to app.env>; set +a
export ASPNETCORE_ENVIRONMENT=Development
eolent migrations add Initial
dotnet run --project src/Shop.Host -- --migrate
```

They go into the schema of their own, `eolent`, that step 6 made.

## 8. A sign-in to try it with

The generator writes no sign-in. For a trial on your own machine only, add this to `src/Shop.Host/Program.cs`, before `app.MapEolentOpenApi`, with `using Microsoft.AspNetCore.Http;` at the top:

```csharp
if (app.Environment.IsDevelopment() && app.Configuration.GetValue<bool>("Trial:SignIn"))
{
    app.MapPost("/api/v1/login", (LoginRequest request, IOwnTokenIssuer issuer, IConfiguration configuration) =>
        configuration["TRIAL_PASSWORD"] is { Length: > 0 } password && request.Email == "admin@example.com" && request.Password == password
            ? Results.Ok(new { token = issuer.Issue(Guid.Parse("11111111-1111-4111-8111-111111111111"), null) })
            : Results.Problem(statusCode: 401, title: "Unknown e-mail or password"));
}
```

and `internal sealed record LoginRequest(string Email, string Password);` at the end of the file. This is not a sign-in design: it signs in one fixed person with one shared password. Delete the block before you deploy the application anywhere, and replace it with real accounts before anybody else uses it. The block does nothing unless `Trial:SignIn` is `true`, which step 9 sets for your trial only.

## 9. Run it

```bash
export ASPNETCORE_ENVIRONMENT=Development
export Trial__SignIn=true
export TRIAL_PASSWORD='<choose one>'
ASPNETCORE_URLS=http://localhost:5080 dotnet run --project src/Shop.Host
```

In another terminal:

```bash
cd <the folder you started in>/Shop/web
EOLENT_API_URL=http://localhost:5080 npx vite
```

Open the address it prints and sign in as `admin@example.com`. Compare a list and a record with the database: names, codes, dates, amounts. What the other application changes appears when a list is loaded again.

## 10. Going back

Stop the application. As the owner of the tables:

```bash
psql -v ON_ERROR_STOP=1 -d shopdb -f import/Sales.rollback.postgresql.sql
```

This removes the added columns. The application's own tables and the two users are yours to remove:

```sql
DROP SCHEMA eolent CASCADE;
DROP OWNED BY eolent_app;
DROP ROLE eolent_app;
DROP OWNED BY reader;
DROP ROLE reader;
```

## What this does not do yet

Nothing is deleted through Eolent. What the other application changes is not in the audit log, and it can overwrite a change made in Eolent from a form it opened earlier. Its rules (totals, stock, e-mails) do not run in Eolent. Views, tables without a primary key, composite keys and some column types are not imported. Its users and sign-in are not taken over.
