# ADR 0003 - Schema-per-service on one Postgres server

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** PayLink backend team

## Context

Each service owns its data, but the assignment and the developer laptop should
not need seven database servers. Reads across services must never join another
service's tables.

## Decision

Use one PostgreSQL server with one schema per service (`s1_access` ...
`s7_recon`). Each service has its own Prisma schema, migrations and database
role; only its repository layer talks to its schema. Cross-service reads go
through an internal HTTP port or an event-fed projection. Redis is limited to
cache, locks and rate limits; Kafka carries events.

## Consequences

- Positive: real ownership boundary without seven servers; one `devenv up`.
- Positive: a service can be given its own server later by moving its schema.
- Negative: shared server means shared failure domain and shared connection
  budget.
- Mitigation: PgBouncer, per-service connection limits and scoped database
  users in production; each app runs its own migrations and never another
  service's.
