# Tooling contracts

Contracts of the development tools that every stack ships, so an agent or a plugin works the same way whichever stack an application is built on.

## The MCP tools of `eolent mcp` (`tools.v1.json`)

[`tools.v1.json`](tools.v1.json) lists the tools that the development-time MCP server, `eolent mcp`, offers in answer to `tools/list`: for each tool its `name`, `description`, `inputSchema` (a JSON Schema of its arguments) and `annotations` (the MCP hints, such as `readOnlyHint` and `destructiveHint`). There are 12 tools: `list_modules`, `get_manifest`, `list_operations`, `search_docs`, `read_doc`, `get_module_guide`, `new_application`, `add_module`, `add_entity`, `add_migration`, `add_web_project` and `sync_web_client`.

Every stack's server must answer `tools/list` with exactly these tools, in the same form, so the shared skill steps of the plugin call the same names with the same arguments on every stack. The rules:

- **Comparison.** A server's `tools/list` result, sorted by `name` (ordinal), must equal this file as a JSON value: the same keys and values, whatever the key order, whitespace or string escapes of the serializer. A stack may keep a byte-identical copy and compare text, as `eolent-dotnet` does, as long as its copy is checked against this file.
- **Not listed: `apply_migrations`.** A server started with `--allow-database` also offers `apply_migrations`, a destructive tool that changes a database. It is left out of the contract on purpose: it is not offered by default, and the contract is the list a server gives without that flag.
- **Results are not in this file.** The tools declare no `outputSchema`, so this file fixes what a tool is called and what it takes, not the content of its result.
- **Versioning.** Names, arguments and descriptions are written once and only ever extended. A rename or a removal is a new version of the file (`tools.v2.json`) and a changelog entry in [`spec/README.md`](../README.md). Descriptions are fixed text, never built from an application's files, so a file cannot rewrite what a tool claims to do.
- **Where it is checked.** `eolent-dotnet` keeps a copy at `tests/Eolent.Cli.Tests/approved/tools.v1.json`, which its server's `tools/list` must match, and its CI checks that copy against this file at the hub commit it pins (`build/hub-ref.txt`). `eolent-kotlin` checks its server against this file at the hub commit of its `hub-ref.txt`, from the pull request that adds its `eolent mcp`. A change starts here; each stack then updates its server and its copy and bumps its pin.

The file was moved here from `eolent-dotnet` unchanged (its first server, built on the official MCP C# SDK, produced it). It is serialized by that server, so some characters are written as escapes (for example `\u0027` for an apostrophe); a JSON parser reads them as the same text.
