# Whole numbers of 64 bits in the API

Status: decided 2026-12-30, the recommendation below as it stands. The rule is in the [API conventions](../../spec/api-conventions.md) (section 4) and in decision 21. Raised by the key that people use as a number ([ADR 0018](../adr/0018-imported-entities.md), decision 21).

## The problem

A browser reads a JSON number as a floating point number. A whole number beyond 9007199254740991 (2^53 − 1) loses digits: `9007199254740993` is read as `9007199254740992`. Nothing fails; the screen shows, and may send back, another number.

## Where we stand

Before this decision the [API conventions](../../spec/api-conventions.md) had no rule about large numbers, and:

- Both backends answer a 64-bit property as a JSON number, described as an integer of format `int64`.
- Both backends also read such a property from a JSON string of digits.
- The React kit keeps the digits as text when an import sends a number that a browser cannot hold, but a form turns what was typed into a number, and every answer is read with `JSON.parse`. So the kit protects one sending path and no reading path.

Decision 21 gives the number property "the type of the key", so for a 64-bit key it inherits the problem.

## Decision

Decided for the new property now, while no client reads it.

1. **The number of a 64-bit key is a string** in every answer and in events and audit entries: `{ "type": "string", "pattern": "^(0|-?[1-9][0-9]*)$" }`, the decimal digits without a sign for zero or positive values and without leading zeros. It is read-only, so no client computes with it or sends it in a body. The server still compares and orders it as a number: `sort` is numeric and `filter[number]` takes the digits in that same form, and refuses `007` or `-0` like any other value that is not a number.
2. **The number of a key of 32 bits or less stays a JSON integer.**
3. Decision 21 reads "of the type of the key; a 64-bit key is given as a string of its digits".

The type depends on the column, not on the values it holds today, so an answer never changes its type when the numbers grow.

Not recommended: a number while it is small and a string when it is large (a client would have to accept both and would be tested only with small ones); and refusing large values (the rows exist already in the other application's database).

## Not decided here

Other 64-bit properties (`long` fields of `entity add`, imported `bigint` columns that are not the number, and identifiers from outside systems) stay JSON numbers: changing their type breaks existing clients. The same limit applies to decimals with more than 15 significant digits. If we want a rule for them too, it needs its own decision, with the upgrade it asks of clients.

## What `q` does with text that is no number

`q` is matched against the number only when the whole text, with surrounding spaces removed, is a number in that same form (the pattern above) that fits the type of the key. Then it matches the record with exactly that number, never a part of one. Any other text, including `007`, `-0` and a number too large for the key, matches no record by its number. It is not an error: the other searched properties are matched as usual, and where nothing else is searched the list is empty, never everything.

## The yes is given per table

The import report asks about each table on its own, and a yes holds for that table only. It is never a setting of the module or of the whole import: showing a running number tells how many records a table has and how fast new ones come, and that differs from table to table.
