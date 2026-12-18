# ADR 0004 - Biller protocols behind one adapter port

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** PayLink backend team

## Context

ElectroCo (REST/JSON), AquaCo (SOAP XML), TopUpNet (async REST) and NetCo (CSV
batch) differ in protocol, but payment orchestration must not know any of them.
The ElectroCo change request later changes field names, money units and signing.

## Decision

S5 owns one `BillerAdapter` port with `inquire`, `pay` and `queryStatus`.
`BillerAdapterFactory` selects an adapter by biller key/protocol. Each adapter
converts to domain EGP at its boundary; S3 sees only the port. Mock billers in
`simulators/` speak the same protocols for local runs.

## Consequences

- Positive: a new biller is a new adapter and a factory entry, nothing else.
- Positive: ElectroCo v2 (piasters, new fields, request signing) is absorbed
  inside the ElectroCo adapter with no S3 or OpenAPI money-unit change.
- Negative: per-adapter contract tests are required because the shared port
  hides protocol differences.
- Mitigation: `backend/test/unit/s5-biller-adapters.spec.ts` exercises each
  adapter against an HTTP mock, including refusal and timeout paths.
