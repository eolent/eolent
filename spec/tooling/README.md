# Tooling contracts

Contracts of the development tools that every stack ships, so an agent or a plugin works the same way whichever stack an application is built on.

## The MCP tools of `eolent mcp` (`tools.v1.json`)

[`tools.v1.json`](tools.v1.json) lists the tools that the development-time MCP server, `eolent mcp`, offers in answer to `tools/list`: for each tool its `name`, `description`, `inputSchema` (a JSON Schema of its arguments) and `annotations` (the MCP hints, such as `readOnlyHint` and `destructiveHint`). There are 13 tools: `list_modules`, `get_manifest`, `list_operations`, `search_docs`, `read_doc`, `get_module_guide`, `new_application`, `add_module`, `add_entity`, `add_job`, `add_migration`, `add_web_project` and `sync_web_client`. `add_job` (added 2026-12-07, an optional extension of `v1` under the versioning rule below) adds a background job to a module ([jobs](../jobs.md), [ADR 0019](../../docs/adr/0019-background-jobs-and-the-scheduler.md)): its code, its registration and its manifest entry. `new_application`'s optional property `tenancy` (added 2026-12-08, also an optional extension) chooses the deployment mode of the new application, `single` or `multi` ([ADR 0017](../../docs/adr/0017-single-and-multi-tenant-deployments.md)). The fields of `add_module` and `add_entity` take the optional `values` and `default` (added 2026-12-08, an optional extension: a string field of fixed codes, the `--field` form `values=Open|InProgress|Closed:default=Open`), a `reference` field may be `required`, and both tools take the optional `lookup` and `rows` (a lookup entity, a list a tenant manages, with its starting rows: the `--lookup --row Code=Name` form); a call with `rows` and without `lookup: true` is refused with the tool's validation error, naming `rows`, and writes nothing. All four are optional: a call without them does what it did before. The entity definition these tools write for the web project (`modules/<module>/entities/<Entity>.json`, with `values`, `default`, `lookup: true` and the lookup's fields `code`, `name` and `sortOrder`) is `definitionVersion` 2. That file's contract is not in this hub: it is `definition.schema.json` of `@eolent/web` in [eolent-react](https://github.com/eolent/eolent-react/blob/main/packages/web/definition.schema.json), which reads versions 1 and 2.

Every stack's server must offer these 13 tools, so the shared skill steps of the plugin call the same names with the same arguments on every stack.

**Binding for every stack:**

- each tool's `name`;
- its `inputSchema`: the property names, each property's `type` and `default`, `required`, and the shape of nested objects (for example the items of `add_entity`'s `fields`);
- its `annotations`.

**Not binding:**

- the `description` texts, of a tool and of its properties. They say what the tool does on that stack, and some are stack-specific: the file here comes from .NET, so `add_migration` speaks of an EF Core migration and `dotnet-ef`, which is not true on Kotlin. Each stack writes its own;
- what a stack does with an input that does not apply to it: it may accept the input and ignore it, or refuse a value that does not apply, as long as its schema matches.

The rules:

- **Comparison.** Sort the server's `tools/list` result and this file by `name` (ordinal), remove from both the `description` key of each tool and every `description` keyword inside its `inputSchema` (at any depth, for example `inputSchema.properties.entity.description`), and compare what is left as JSON values, whatever the key order, whitespace or string escapes of the serializer: everything else, `inputSchema` and `annotations` included, must be equal. Only the `description` keyword is removed, not a property that happens to be called `description` (no tool in `v1` has one). `eolent-dotnet`, whose server produced this file, compares its whole result with a byte-identical copy, descriptions included.
- **Not in `v1`: `apply_migrations`.** A server started with `--allow-database` also offers `apply_migrations`, a destructive tool that changes a database. It is outside this contract: it is not offered by default, and the contract is the list a server gives without that flag. `eolent-dotnet` has no approved file for it; its test checks in code that the tool is absent by default and, with the flag, present with `destructiveHint` true and `idempotentHint` false.
- **Results are not in this file.** The tools declare no `outputSchema`, so this file fixes what a tool is called and what it takes, not the content of its result.
- **Versioning.** The binding parts are only ever extended: a new tool or a new optional property. A rename or a removal, a changed type or a newly required property is a new version of the file (`tools.v2.json`) and a changelog entry in [`spec/README.md`](../README.md). Descriptions are fixed text in each server, never built from an application's files, so a file cannot rewrite what a tool claims to do.
- **Where it is checked.** `eolent-dotnet` keeps a copy at `tests/Eolent.Cli.Tests/approved/tools.v1.json`, which its server's `tools/list` must match; its CI is to check that copy byte for byte against this file at the hub commit it pins (`build/hub-ref.txt`), from the eolent-dotnet pull request that follows this file's move (planned). `eolent-kotlin` is to check the binding parts of its server's `tools/list` against this file at the hub commit of its `hub-ref.txt`, from the pull request that adds its `eolent mcp` (K8e, planned). A change starts here; each stack then updates its server and its copy and bumps its pin.

The file was moved here from `eolent-dotnet` unchanged (its first server, built on the official MCP C# SDK, produced it). It is serialized by that server, so some characters are written as escapes (for example `\u0027` for an apostrophe); a JSON parser reads them as the same text.
