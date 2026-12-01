# Eolent

by [Eolentis Labs](https://eolentislabs.com)

Eolent is an open-source, modular application framework for building multi-tenant business applications. It combines a .NET reference backend with a React frontend kit, and it is built around a language-neutral contract so that other backends can follow; a Kotlin and Spring Boot backend is in progress.

> **Status: alpha.** The specification is a draft (`0.1`) and the code repositories are versioned `0.1.0-alpha.N` (the packages exist from the first publication): anything may change in any release, and every breaking change is recorded: for the specification in the changelog of [`spec/README.md`](spec/README.md), for the packages in the `CHANGELOG.md` of the code repository. The [stability policy](https://github.com/eolent/eolent-dotnet/blob/main/docs/stability.md) says what is promised and lists the known limitations. There has been no outside security review.

## What it is for

Line-of-business and SaaS applications that need the same foundations again and again:

- modules with explicit boundaries and a manifest that describes them
- multi-tenancy (shared database, schema per tenant, database per tenant)
- identity, roles and permissions
- audit logging, settings, features and localization
- background jobs and events
- an admin UI that is themeable and extensible

Eolent provides these once, in a form that humans and AI coding agents can both read, extend and verify.

## Try it

The reference implementation is [`eolent-dotnet`](https://github.com/eolent/eolent-dotnet): install the templates and the command line, then create an application. The commands work from the first published alpha, `0.1.0-alpha.1`; before that the packages are source only, in the code repositories.

```bash
dotnet new install Eolent.Templates
dotnet tool install --global Eolent.Cli --prerelease
eolent new Tickets --web
```

[Getting started](https://github.com/eolent/eolent-dotnet/blob/main/docs/getting-started.md) continues from there, and the [ticket-tracker tutorial](https://github.com/eolent/eolent-dotnet/blob/main/docs/tutorial-ticket-tracker.md) builds a multi-tenant application on it. CI runs the commands of both pages on a generated application, against a local package feed. To work with a coding agent, see [Using Eolent with Claude Code and other coding agents](docs/using-with-coding-agents.md).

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
| [`eolent/eolent-dotnet`](https://github.com/eolent/eolent-dotnet) | C# reference implementation: kernel, platform modules, CLI and MCP server, templates (NuGet packages `Eolent.*`) | Alpha |
| [`eolent/eolent-react`](https://github.com/eolent/eolent-react) | React frontend kit (npm packages `@eolent/*`) | Alpha |
| [`eolent/eolent-kotlin`](https://github.com/eolent/eolent-kotlin) | Kotlin and Spring Boot implementation, PostgreSQL and MySQL ([ADR 0014](docs/adr/0014-kotlin-spring-implementation.md)) | Pre-alpha |
| `eolent/eolent-node` | Further implementation | Only once the specification is stable |

## Documentation

- [Vision and principles](docs/vision.md)
- [Architecture](docs/architecture.md)
- [AI-friendliness](docs/ai-friendliness.md)
- [Using Eolent with Claude Code and other coding agents](docs/using-with-coding-agents.md)
- [Module author guide](docs/module-author-guide.md)
- [Multi-language approach](docs/multi-language.md)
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
