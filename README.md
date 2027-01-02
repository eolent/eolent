# Eolent

by [Eolentis Labs](https://eolentislabs.com)

Eolent is an open-source, modular application framework for building multi-tenant business applications. It supports two backends, **.NET** (C# on ASP.NET Core, the reference implementation) and **Java** (Kotlin on Spring Boot), with one React frontend kit for both. Both backends follow the same language-neutral contract, and the CI of each runs the same conformance suite against it, so further backends can follow.

> **Status: alpha.** The specification is a draft (`0.1`) and the code repositories are versioned `0.x.y-alpha.N` (the packages exist from the first publication): anything may change in any release, and every breaking change is recorded: for the specification in the changelog of [`spec/README.md`](spec/README.md), for the packages in the `CHANGELOG.md` of the code repository. The [stability policy](https://github.com/eolent/eolent-dotnet/blob/main/docs/stability.md) says what is promised and lists the known limitations. There has been no outside security review.

## What it is for

Line-of-business and SaaS applications that need the same foundations again and again:

- modules with explicit boundaries and a manifest that describes them
- multi-tenancy (shared database, schema per tenant, database per tenant)
- identity, roles and permissions
- audit logging, settings, features and localization
- background jobs and events
- an admin UI that is themeable and extensible

Eolent provides these once, in a form that humans and AI coding agents can both read, extend and verify.

A coding agent can also write these foundations for one application. The result is then that application's own code, which its team must fix, secure and upgrade. On Eolent that work is shared, and an application gets it by upgrading; what an upgrade may change is in the [stability policy](https://github.com/eolent/eolent-dotnet/blob/main/docs/stability.md). [When to use Eolent, and when to build it yourself](https://eolentislabs.com/eolent/when-to-use/#build-it-yourself) compares the two.

## Try it

On **.NET**, with [`eolent-dotnet`](https://github.com/eolent/eolent-dotnet), the reference implementation: install the templates and the command line, then create an application.

```bash
dotnet new install Eolent.Templates
dotnet tool install --global Eolent.Cli --prerelease
eolent new Tickets --web
```

[Getting started](https://github.com/eolent/eolent-dotnet/blob/main/docs/getting-started.md) continues from there, and the [ticket-tracker tutorial](https://github.com/eolent/eolent-dotnet/blob/main/docs/tutorial-ticket-tracker.md) builds a multi-tenant application on it. CI runs the commands of both pages on a generated application, against a local package feed.

On **Java**, with [`eolent-kotlin`](https://github.com/eolent/eolent-kotlin): Kotlin, Spring Boot and JDK 25, with PostgreSQL or MySQL, from the artifacts on Maven Central (group `com.eolentislabs.eolent`). Its [getting started](https://github.com/eolent/eolent-kotlin/blob/main/docs/getting-started.md) runs the sample host and builds an application.

To work with a coding agent on either backend, see [Using Eolent with Claude Code and other coding agents](docs/using-with-coding-agents.md); the [Eolent plugin for Claude Code](https://github.com/eolent/eolent-claude-plugin) creates an application on .NET or on Kotlin.

## Principles

- **Contract first.** The specification is the product. Implementations follow it and are checked by a conformance suite.
- **Explicit over magic.** Plain framework primitives, readable generated code, predictable module layout.
- **Modular monolith first.** Split into services only where there is a reason to.
- **AI-friendly by design.** Machine-readable manifests, agent-callable tooling, shipped agent context.
- **Standards-based.** OpenAPI, OIDC/JWT, RFC 9457 problem details, CloudEvents.

More detail: [docs/vision.md](docs/vision.md).

## Repositories

| Repository | Purpose | Status |
|---|---|---|
| `eolent/eolent` (this repo) | Specification, conformance suite, documentation, architecture decisions | Active |
| [`eolent/eolent-dotnet`](https://github.com/eolent/eolent-dotnet) | .NET: the C# reference implementation: kernel, platform modules, CLI and MCP server, templates (NuGet packages `Eolent.*`) | Alpha |
| [`eolent/eolent-react`](https://github.com/eolent/eolent-react) | React frontend kit for both backends (npm packages `@eolent/*`) | Alpha |
| [`eolent/eolent-kotlin`](https://github.com/eolent/eolent-kotlin) | Java: the Kotlin and Spring Boot implementation, PostgreSQL and MySQL: kernel, platform modules, CLI and MCP server (Maven Central group `com.eolentislabs.eolent`, [ADR 0014](docs/adr/0014-kotlin-spring-implementation.md)) | Alpha |
| `eolent/eolent-node` | Further implementation | Only once the specification is stable |

## Documentation

- [Vision and principles](docs/vision.md)
- [When to use Eolent, and when not to](docs/when-to-use.md)
- [Architecture](docs/architecture.md)
- [AI-friendliness](docs/ai-friendliness.md)
- [Using Eolent with Claude Code and other coding agents](docs/using-with-coding-agents.md)
- [Module author guide](docs/module-author-guide.md)
- [Tutorial: screens on an existing database](docs/tutorials/screens-on-an-existing-database.md) (not released yet)
- [Tutorial: records from a spreadsheet](docs/tutorials/importing-a-spreadsheet.md) (not released yet)
- [Using your company's sign-in and permission services](docs/company-sign-in-and-permission-services.md)
- [Security model: the framework's rules and how they are tested](docs/security-model.md)
- [Multi-language approach](docs/multi-language.md)
- [Trial: new screens on the tables of an existing application](docs/trials/existing-application-2026-12-30.md) with its [second](docs/trials/existing-application-second-run-2027-01.md) and [third run](docs/trials/existing-application-third-run-2027-01.md)
- [Roadmap](docs/roadmap.md)
- [What is free and what is commercial](docs/free-and-commercial.md)
- [Architecture decision records](docs/adr/)
- [Product requirements](docs/prd/)
- [Entity-relationship designs](docs/erd/)
- [Specification](spec/README.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security issue, see [SECURITY.md](SECURITY.md).

## License

Apache License 2.0. See [LICENSE](LICENSE).
