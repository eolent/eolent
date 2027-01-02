# When to use Eolent, and when not to

> **Draft.** Eolent is in alpha. What is marked **†** is being built and is in no release yet.

This page says which applications Eolent fits. Whether to use a platform at all or to write the foundations yourself is compared in [When to use Eolent, and when to build it yourself](https://eolentislabs.com/eolent/when-to-use/#build-it-yourself).

## It fits when

- You build a business application that several customers share, and each must see only its own data.
- You want tenancy, permissions, audit and localization from the first day, checked by a test suite.
- You work in .NET, or in Java (Kotlin on Spring Boot), with a React frontend.
- You build with a coding agent and want it to work within rules that the build checks.
- **†** An application you already have keeps running, and you want new screens on its own tables, one area at a time. It is designed for PostgreSQL, SQL Server (.NET) and MySQL (the Java backend); the tutorial has been run with PostgreSQL and .NET only. A record kept in several tables that share one key is one screen.
- **†** Your application sends events to Apache Kafka or reads them from it, or keeps documents in MongoDB beside its relational data.

## Choose something else when

**In any case**

- You need a stable version and an upgrade promise now. Anything in an alpha may change.
- You need an outside security review. Eolent has not had one.
- You want a content management system.
- Your application serves one organisation and needs little beyond sign-in. A plain web framework is less to learn.
- You do not want to run an OpenID Connect identity provider, and have none to use.

**You want to work on another application's tables † and**

- you may not add columns to them. Eolent needs its own identifier, and sometimes a version column.
- both applications must change the same records all the time. One program should write a table at a time: the old one can overwrite your change without a warning.
- the audit log or your events must show every change. What the other application changes is in neither.
- its program code keeps totals, stock or balances up to date. Eolent does not run that code. Keep those tables read-only, or write the rules again.
- its tables hold the data of several customers. Imported tables belong to one tenant.
- people must delete records there, or filter the lists by the columns they need, today.

**You use Kafka or MongoDB † and**

- the order of messages matters. No order is promised.
- the other systems belong to your customers. Give them webhooks instead.
- your entities, with their screens, must be stored in MongoDB. They stay in the relational database.
- you want to read collections another program wrote as they are. Every document needs a tenant field and a UUID identifier.
- a change in both databases must be one transaction. It is not.

**Your application depends on**

- several relational databases at once.
- a permission service that decides about single records, or permissions for single fields.
- services that sign in with one shared key and name the user themselves.
- maps, a formatted-text editor, drag-and-drop ordering, or forms described at run time.
- large data files or feeds.
- one column that points at several tables, or rows with their own versions and locks.
- a home page with figures from all modules, as something ready-made.

Some of these you can write yourself: an Eolent application is ordinary .NET or Spring Boot code. Then you get nothing from Eolent for that part.

## Before you rebuild an existing application

Ask three questions first. Who else reads or writes its data? How many databases does it have? Which other systems must learn of a change? The answers decide more than the number of screens.

Three trials on another application's tables, with invented data, PostgreSQL and the .NET backend: a [first](trials/existing-application-2026-12-30.md), a [second](trials/existing-application-second-run-2027-01.md) and a [third run](trials/existing-application-third-run-2027-01.md). The third led from the guide to a running application with filters and sorting on its lists; still open: a list leaves out a reference to a record that lies over several tables unless you name the columns yourself, and the screens keep the database's names as labels. All three used code that is in no release yet. How to do it: [screens on an existing database](tutorials/screens-on-an-existing-database.md).
