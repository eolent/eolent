# ADR 0040: Professional services may be offered before the first release

- **Status:** Accepted
- **Date:** 2026-12-27
- **Amends:** [ADR 0003](0003-free-and-commercial-boundary.md), whose decision says "No commercial offering is planned before the first release". That sentence now has one exception, professional services. Nothing else in ADR 0003 changes.

## Context

ADR 0003 lists support and consulting among the things that Eolentis Labs may offer, and says that no commercial offering is planned before the first release. Eolent is still in alpha, and companies that try it may want help from the people who write it: to start an application, to replace an old one, or to bring one into use. Paid work of this kind needs nothing that is not already open source, and it helps to fund the project.

Hosting, support plans and add-ons are different. They are products that customers rely on over time, so they keep waiting for the first release.

## Decision

1. **Eolentis Labs may offer professional services for Eolent before the first release.** Professional services are work that people do for one customer, agreed in advance: workshops and training, studies, migration help, building an application on Eolent, and setting one up.
2. **Everything else still waits for the first release:** hosting, support plans and service-level agreements, commercial add-ons, premium themes and starter applications. A starter application is a ready-made application offered to many customers. An application built under point 1 is made for one customer, who orders it.
3. **The alpha status does not change.** Buying services does not make Eolent more stable, and the offer says that Eolent is in alpha.

## Consequences

- **This narrows an earlier statement, and it is said here openly.** ADR 0028, ADR 0031, ADR 0033 and ADR 0036 repeat that no commercial offering exists yet and that none is planned before the first release. They were right on their dates. Since this ADR, the statement holds for everything except professional services.
- The boundary between free and commercial features does not move. No feature becomes commercial, the list of planned commercial add-ons is unchanged, and everything needed to build, run and secure an application stays free.
- [What is free and what is commercial](../free-and-commercial.md) says which offerings exist today and which are planned.
