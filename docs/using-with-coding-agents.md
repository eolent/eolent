# Using Eolent with Claude Code and other coding agents

How to point a coding agent at an Eolent application, what the project ships for it, and what to check yourself. Eolent is **tool-neutral**: everything below works through files and commands that any agent can read or run. Claude Code is covered in detail because it is the agent the project's authors use; this page does not say that any agent vendor endorses or partners with Eolent.

> **Status: alpha, from the first publication.** The packages and templates are versioned `0.x.0-alpha.N` and published on nuget.org ([Eolent.Cli](https://www.nuget.org/packages/Eolent.Cli), [Eolent.Templates](https://www.nuget.org/packages/Eolent.Templates)), [Maven Central](https://repo1.maven.org/maven2/com/eolentislabs/eolent/) (`eolent-cli`) and [npm](https://www.npmjs.com/package/@eolent/web) (`@eolent/web`); each of these was at `0.2.0-alpha.12` when checked on 2026-12-18. Read [the stability policy](https://github.com/eolent/eolent-dotnet/blob/main/docs/stability.md) before you build something you want to keep.

## What an Eolent application gives an agent

| Surface | What it is | Where |
|---|---|---|
| `AGENTS.md` | The conventions: layout, how to add a module, an entity, a permission or an endpoint, and the rules that are easy to break. When the code and the specification disagree, the specification wins. | The root of every application made from the `eolent-saas` template, and one per module from `eolent-module` |
| `llms.txt` | An index of the documents an agent should read, in plain Markdown | The hub, the application and each module |
| `eolent` command line | `eolent new`, `module add`, `entity add`, `migrations add`, `web add`, `web sync`. Non-interactive; `--dry-run` shows what would be written and `--json` gives the result in a form a program can read | `eolent-dotnet` (the `Eolent.Cli` tool) |
| MCP server | `eolent mcp`: tools to list modules and manifests, search and read the documents, and run the commands above. Registered for agent clients by the `.mcp.json` file of the application | `eolent-dotnet`, `templates/eolent-saas` |
| Checks that fail fast | Architecture tests and analyzers break the build when a layer or module boundary is crossed; `dotnet run --project src/<App>.Host -- --manifests=check` compares the manifests with the endpoints and needs no database | In the generated application |
| The specification and the conformance suite | The contract an implementation must meet, with a black-box test suite | [spec/](../spec/README.md), [conformance/](../conformance/) |

The idea behind the list is in [AI-friendliness](ai-friendliness.md). Everything here is part of the free offering ([what is free and what is commercial](free-and-commercial.md)).

## Claude Code

### Instructions: `CLAUDE.md` and `AGENTS.md`

Claude Code reads `CLAUDE.md`. According to its documentation (checked 2026-12-01), it also reads a repository's `AGENTS.md`, but only when no `CLAUDE.md` sits in the same place, and only from a recent version; where a `CLAUDE.md` exists, it reads that file only, and the documented way to share one set of instructions is a `CLAUDE.md` that begins with `@AGENTS.md`.

The `eolent-saas` and `eolent-module` templates therefore ship a `CLAUDE.md` that imports `AGENTS.md`, from the first `Eolent.Templates` release that includes [eolent-dotnet#155](https://github.com/eolent/eolent-dotnet/pull/155); an application generated from an earlier template has only `AGENTS.md`, and you can add the same one-line `CLAUDE.md` yourself. The rules stay in one file, and agents that read `AGENTS.md` (see [Other agents](#other-agents)) get the same text. Notes that are specific to Claude Code go below the import line. If you add your own rules, put them in `AGENTS.md` unless they only make sense for Claude Code.

### The MCP server

The application's `.mcp.json` registers the server. From the `Eolent.Templates` release that includes [eolent-dotnet#175](https://github.com/eolent/eolent-dotnet/pull/175), it starts the server through `dnx` at the application's own Eolent version (here `0.1.0-alpha.2` as an example):

```json
{
  "mcpServers": {
    "eolent": {
      "command": "dnx",
      "args": ["Eolent.Cli@0.1.0-alpha.2", "--yes", "mcp"],
      "env": { "DOTNET_NUGET_SIGNATURE_VERIFICATION": "true" }
    }
  }
}
```

- No global tool is needed: `dnx` (the .NET 10 SDK) downloads `Eolent.Cli` at that version from nuget.org the first time and runs it. The server matches the packages the application builds against as long as that version equals the `<EolentVersion>` in `Directory.Packages.props`: when you raise one, raise the other (the two lines are the place to compare; nothing checks them for you yet).
- `DOTNET_NUGET_SIGNATURE_VERIFICATION=true` makes NuGet check the package signature, which NuGet skipped on macOS without it when this was tested; other platforms were not checked.
- An application made from an earlier template has `{ "command": "eolent", "args": ["mcp"] }` instead: that needs the `eolent` tool installed and on the `PATH` where the agent runs. You can change it to the form above, with your application's Eolent version. With packages from a local feed, whose version is not on nuget.org, keep the `eolent mcp` form, with the `eolent` tool installed at the same version as the application's packages.
- Claude Code reads `.mcp.json` when it starts in the folder. If the application was created during a session, continue that session in the application's folder (`claude -c`) to load the server.
- Claude Code asks you to approve a project-scoped MCP server the first time you start it in a folder. Approve it only if you trust the folder. With the `dnx` form, approving it also means that starting the server downloads `Eolent.Cli` at the version named in `.mcp.json` from nuget.org (the first time) and runs it: `--yes` skips `dnx`'s own prompt. What checks that package is the exact version and NuGet's signature check (the `env` above); the release workflow of eolent-dotnet also attests each package it builds. The attestation covers the file of the release run, not the file nuget.org serves: nuget.org adds its repository signature (`.signature.p7s`), which changes the digest, so `gh attestation verify` on a package downloaded from nuget.org finds no attestation (checked on `Eolent.Cli` `0.2.0-alpha.2`, release run 46877918189, 2026-12-02, with the steps below: the run's file verified, the nuget.org file had no attestation, and the two had the same contents apart from `.signature.p7s`; every version is published by the same workflow, `release.yml` of eolent-dotnet, and nuget.org adds its signature to every package it accepts, so the same is expected for other versions, but only this one was checked). To check a version, here `Eolent.Cli` `0.2.0-alpha.2` (put your package and version in `PKG` and `VER`):
  1. Find the release run of **the tag of the version you install**: `gh run list -R eolent/eolent-dotnet --workflow release.yml --branch v0.2.0-alpha.2 --json databaseId,headBranch,conclusion`. Take the run whose `headBranch` is exactly that tag and whose `conclusion` is `success`; a run of another tag attests other files.
  2. Download its `packages` artifact into an empty folder: `gh run download <run> -R eolent/eolent-dotnet -n packages -D run`. The artifact holds two folders, `artifacts/` with the packages and `sbom/`, so the packages are in `run/artifacts/` (checked on run 46877918189).
  3. Verify the run's file: `PKG=Eolent.Cli VER=0.2.0-alpha.2`, then `gh attestation verify run/artifacts/$PKG.$VER.nupkg --repo eolent/eolent-dotnet`.
  4. Download the nuget.org file (the package id in lower case in the URL) and compare the contents, which are zip archives:

     ```sh
     id=$(echo "$PKG" | tr '[:upper:]' '[:lower:]')
     curl -fsSL -o nuget.nupkg "https://api.nuget.org/v3-flatcontainer/$id/$VER/$id.$VER.nupkg"
     unzip -q "run/artifacts/$PKG.$VER.nupkg" -d from-run && unzip -q nuget.nupkg -d from-nuget
     rm from-nuget/.signature.p7s     # only the signature at the root, which nuget.org adds
     diff -r from-run from-nuget && echo same
     ```

     `same` means the nuget.org file is the attested one plus nuget.org's signature. A failed command before `diff` (curl's HTTP error for a wrong package or version, `rm` finding no signature, `unzip` failing) is not a comparison result: check `PKG`, `VER` and the run, and start again in an empty folder. If `diff` prints anything, that is a difference: do not use that version, and report it ([SECURITY.md](../SECURITY.md)).
- `apply_migrations` is **not** offered unless the server is started with `--allow-database` (`eolent mcp --allow-database`, or `"--allow-database"` added after `"mcp"` in the `args` of the `dnx` form). Leave it off and run `eolent migrations apply` yourself when you have looked at the migration.
- The server runs on your machine with your permissions. It scaffolds code; it does not need credentials for a deployed system, and you should not give it any.

Without the MCP server the same commands work from a shell, and `AGENTS.md` lists the tool beside each command. The server saves the agent from composing shell commands; it is not required.

### A way to start

Create the application as the [getting started](https://github.com/eolent/eolent-dotnet/blob/main/docs/getting-started.md) page describes, open the folder in your agent, and give it a task in terms of the application. A starting prompt, to adapt:

```text
Read AGENTS.md first. Add a module for <what it keeps> with one entity <Entity> and these fields: <name:type>.
Use the eolent commands (or the eolent MCP tools) to scaffold it; do not copy files by hand.
Write the PRD requirement and the ERD note before the code, name tests after the requirement they check,
then run dotnet build, dotnet test and the manifest check, and report what failed.
```

This prompt is a starting point written for this page; it is not a measured recipe.

### Habits that help

- **Let the checks speak.** The architecture tests and the manifest check fail within seconds and say which rule was broken. Ask the agent to run them after every change and to fix the cause, not the test.
- **Dry run first.** `--dry-run` shows the files a command would write. For a change that touches several modules, ask for the dry run and read it before the real run.
- **One module at a time.** A module is five layer projects with explicit boundaries; a task that stays inside one module is easier to review.
- **Search the documentation instead of guessing.** The MCP tools `search_docs` and `read_doc` return the sections of the kernel's API reference and of the web kit that match a type name. The agent should look a type up before it writes a replacement.
- **Commit often, on a branch.** Generated code is readable, so review it like a colleague's.

## Other agents

Any agent that reads `AGENTS.md`, runs shell commands or speaks MCP can use the same surfaces. For an agent that reads neither `AGENTS.md` nor `CLAUDE.md`, put "read `AGENTS.md` first" in its own instruction file. For an MCP client other than Claude Code, add the server from `.mcp.json` in that client's configuration: use the command and arguments of the application's `.mcp.json` (the `dnx` form above, or `eolent mcp` with an installed tool).

## What this does not do

- **It does not replace review.** Generated and agent-written code needs a human reading it, and the conformance suite and the project's tests check behaviour that the project has specified, not your requirements.
- **It is not a security audit.** The conformance suite checks tenancy, permissions and audit against the specification; the stability page lists what is not yet checked, and no outside review has been made.
- **It does not publish or deploy.** Agents scaffold and change code on your machine. Deployment, secrets and database changes stay with you.
- **It makes no promise about speed or cost.** How long a task takes depends on the task, the agent and the model; the project makes no claim about that here.

## Proof runs

Two runs with Claude Code and the Eolent plugin are written up. Each page says what was asked, what was checked, what each person saw, and what the run does not show. Each is one run, not a promise of how often it works. The pages are on the project's website, whose source is the repository [Eolentis-Labs/web](https://github.com/Eolentis-Labs/web) (`site/src/pages/eolent/files-proof/` and `own-records-proof/`), so they can be found there if the site moves.

- [Files on a record, added by an agent](https://eolentislabs.com/eolent/files-proof/): a running contract register gets file attachments from one request.
- [Own records, built by an agent](https://eolentislabs.com/eolent/own-records-proof/): a contract register in which each department sees only its own contracts, checked by three people in a browser.

## See also

- [AI-friendliness](ai-friendliness.md): the design behind the agent surface
- [Module author guide](module-author-guide.md)
- [What is free and what is commercial](free-and-commercial.md)
- [`llms.txt`](../llms.txt)
