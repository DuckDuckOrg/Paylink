# ADR 0001 - Seven independently deployable services

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** PayLink backend team

## Context

The brief starts from a modular monolith and asks for a design that can evolve.
The repository must run on one developer machine and still demonstrate
independent deployability, per-subsystem data ownership and failure isolation.

## Decision

Ship seven NestJS services (S1-S7) from day one, each with its own package,
lockfile, Prisma schema, Dockerfile and runtime image, and share only
`@paylink/platform`. The monolith-first milestone is represented by the strict
feature-module boundaries inside each service; the split is the documented
evolution of that boundary, not a replacement for it.

## Consequences

- Positive: ownership, failure isolation and independent images are real, not
  diagram-only; one service can restart while Kafka retains its events.
- Positive: the assignment's Docker, CI and health requirements apply per
  service and are exercised continuously.
- Negative: more build time, more Compose wiring and more operational surface
  than a single app.
- Mitigation: one Postgres server, one Redis and one Kafka broker; a shared
  platform library; one repository and one migration convention.
