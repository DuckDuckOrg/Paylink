# ADR 0002 - Local ACID money, sagas across services

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** PayLink backend team

## Context

A payment touches the wallet ledger, fraud limits, the biller network and
notification. The wallet and the payment record live in different services, so
one database transaction cannot span them. Financial correctness is the
dominant quality attribute.

## Decision

Every money write is one local ACID transaction inside the owning service,
committed together with its history, audit, outbox and idempotency rows. A
cross-service money step is a saga step that is idempotent by `(sagaId, step)`
and names its compensation (for example hold funds -> release hold). A timeout
or unknown outcome keeps the hold instead of guessing. Events travel through
the transactional outbox; consumers deduplicate by `eventId` in their own
`processed_event` table.

## Consequences

- Positive: no document, comment or test can claim a distributed transaction;
  each service stays correct when another is down.
- Positive: duplicate requests and broker redelivery are safe by unique keys.
- Negative: the user may see `Unknown` or `PendingBatch` before finality.
- Mitigation: bounded re-query (1/5/15 min), manual support resolution with
  evidence, and reconciliation against settlement files.
