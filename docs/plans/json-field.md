# Plan: the JSON field type

The contract is [API conventions](../../spec/api-conventions.md) section 4, the decision [ADR 0050](../adr/0050-json-field.md). Each step is one pull request and leaves its repository working.

| Step | Repository | What | Done when |
|---|---|---|---|
| J0 | hub | The contract, the tools' type, the conformance cases, the stub and the self-test | Merged |
| N1 | eolent-dotnet | Kernel: the value, its checks (size, depth, U+0000), the mapping for PostgreSQL and SQL Server, replace in merge patch, audit and event filtering of secret names | Tests on both databases: round trip and limits |
| N2 | eolent-dotnet | `add_entity` and `add_module` take `json`: property, migration, validator, DTOs without it in list items, OpenAPI, import; load accepts JSON text | A generated module passes the *JSON field* cases; the sample claims them |
| K1, K2 | eolent-kotlin | The same two steps on PostgreSQL and MySQL | The same checks |
| R1 | eolent-react | `@eolent/ui`: a JSON text area that refuses what is not an object, and a formatted view; file import parses the cell | Component tests |
| R2 | eolent-react | `@eolent/web`: the generated screens use them; no list column | A generated screen edits a value |
