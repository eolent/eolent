---
id: ADR-0025
rules:
  - id: ADR-0025-R1
    severity: error
    appliesTo: ['src/**/*.cs', 'src/**/*.kt']
    text: A private network may be allowed for an outgoing client only from the deployment's configuration, never from a setting, an entity, a manifest, a request or a webhook subscription, and loopback, link-local, unspecified and multicast addresses must stay refused whatever the configuration says.
---

# ADR 0025: Private networks for outgoing calls

- **Status:** Accepted. **Amends [ADR 0021](0021-webhooks-in-and-out.md) decision 5 and rule ADR-0021-R3** for outgoing clients that have an `AllowedNetworks` list, and only for them: every other client, and the webhooks module, keep the check of ADR 0021 unchanged.
- **Date:** 2026-12-10

## Context

[ADR 0021](0021-webhooks-in-and-out.md) decision 5 makes every outgoing call to an address that a tenant or an operator can set refuse private, loopback, link-local and unspecified addresses, and the only way round it is an exemption of exact `host:port` items that a production deployment must not configure. A company that integrates a system on its own private network (a source-code server, an on-premises ERP) then has two choices in Production: turn the check off for the client and lose every protection of it (pinning, `https`, the refusal of the cloud metadata address), or have no integration. The plan is [OUTGOING-PRIVATE-NETWORKS-PLAN.md](https://github.com/eolent/strategy/blob/main/OUTGOING-PRIVATE-NETWORKS-PLAN.md) in the strategy repository.

## Decision

1. **A client may list the private networks it can reach.** Per named outgoing client, the operator configures a list of CIDR ranges (`AllowedNetworks`). A call is allowed into a private address only when the resolved address lies in the client's list. A name that resolves to several addresses is allowed only when every address is public or allowed (a floor address anywhere refuses the whole answer), and the connection is pinned to the first allowed address, never to a refused one; the spec governs the detail. The check, the pinning of the address that passed, and the `https` requirement outside development all stay.
2. **A floor that no list can lower.** Loopback, link-local, unspecified and multicast addresses are refused whatever the list says, and so are the well-known cloud metadata addresses even where they fall inside a private class: `169.254.169.254`, `fd00:ec2::254` (inside `fc00::/7`), `100.100.100.200` (inside the shared range) and `192.0.0.192`.
3. **A list is checked at start-up.** A list entry that overlaps loopback, link-local, unspecified or multicast addresses, or that is not wholly inside a private class, stops the host and names the entry. An entry that merely contains one of the metadata addresses (`fc00::/7`, `100.64.0.0/10`) is accepted: those addresses are refused at request time. The *private classes* are defined once here: `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7` and the shared range `100.64.0.0/10`. The base check of ADR 0021 refuses all of them (the implementations' guard names the shared range among its refused classes), so a list entry is what lets a client reach one.
4. **Operator only.** The list comes from the deployment's configuration. No setting, entity, manifest, request or webhook subscription can add to it.
5. **The webhooks module does not use it.** Subscriber addresses are tenant data and keep the strict check. Allowing them is a separate decision.
6. **The exemption stays for tests.** `Exempt` is unchanged and still refused in Production.
7. **The host says so.** At start-up, each client with a list is logged once as a warning.

## Consequences

- [spec/events.md](../../spec/events.md) section 9 gains the rules above as its rules N1 to N5 (the floor and start-up refusal, the resolved address, pinning and `https`, operator-only configuration, the log line; the exemption for tests is only referred back to there, and stays as ADR 0021 left it), and the conformance suite keeps its check that a subscription to a private address is refused with no list configured.
- Both implementations add the option to their outgoing-client package and test the floor, the mapped IPv6 forms and the start-up refusal.
- A broad range such as `10.0.0.0/8` allows the whole company network, including services that trust the network. That is the operator's decision, and the documentation says so.

## Alternatives considered

- **Lift the Production ban on `Exempt`.** Rejected: it exempts a whole `host:port` from every check, `https` included, for every client.
- **Keep the check off for the client and document it.** Rejected: it leaves no floor at all.
- **A forwarding proxy in a public range.** Rejected: it moves the problem and adds a component.
