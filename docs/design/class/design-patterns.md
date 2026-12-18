# Design Patterns, Why, and What They Cost

This document records the patterns the PayLink codebase actually uses, why each
was chosen, what it buys, what it costs, and the risk that comes with it. It is
the reasoning companion to
[`diagrams-and-design.md`](../../architecture/diagrams-and-design.md), which
describes the structure; here we describe the decisions.

A pattern is listed only if code in this repository implements it. The
"Where" column points at the owning service and feature.

## Summary

| Pattern                                 | Problem it solves                                             | Where                                                                    |
| --------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Schema-per-service                      | Independent data ownership on one server                      | `backend/apps/*/prisma`                                                  |
| Ports & Adapters + Repository           | Domain code independent of Prisma and HTTP                    | Every feature's `ports/`, `repositories/`, `adapters/`                   |
| API Gateway                             | One public entry point, routing by owner                      | `s1-access-security/src/gateway`                                         |
| Guard / default-deny RBAC               | Only allowed roles reach a route                              | `s1-access-security/src/auth-rbac`                                       |
| Documented state machine + CAS          | No illegal or lost payment transition                         | `s3-payment-orchestration/src/payments/payment-state-machine.service.ts` |
| Transactional Outbox                    | State change and event delivery never diverge                 | S3/S5/S6 outbox features                                                 |
| Outbox Relay worker                     | Publish without holding the business transaction              | `*/outbox/workers/outbox-relay-worker.worker.ts`                         |
| Idempotency key store                   | One effect for a retried request                              | `s3-payment-orchestration/src/payments/idempotency-store.service.ts`     |
| Idempotent consumer (`processed_event`) | Broker redelivery never doubles an effect                     | S2/S3/S6/S7 schemas                                                      |
| Saga with compensation                  | Money across services without a distributed transaction       | `s3-payment-orchestration/src/payments/saga-coordinator.service.ts`      |
| Event-fed projection                    | Read models without reading another service's tables          | `s7-reconciliation/src/admin-analytics`                                  |
| Circuit breaker + bounded retry         | A slow dependency cannot take the caller down                 | `backend/platform/src/http/resilient-http-client.ts`                     |
| Health degradation                      | Readiness tells the difference between cache and truth        | `backend/platform/src/health`                                            |
| Transaction retry                       | Deadlocks and serialization failures do not surface as errors | `backend/platform/src/database/with-transaction-retry.ts`                |

## 1. Schema-per-service (database per service, shared server)

Each of S1-S7 owns one PostgreSQL schema (`s1_access` ... `s7_recon`) and has its
own Prisma schema, migrations, package and image. One schema has exactly one
owning service.

**Why.** The seven subsystems must deploy independently (QA12) while the
assignment runs on one Postgres server. Schema ownership gives the data boundary
without seven database servers.

**Pros.** Clear ownership; a service can be moved to its own server later; no
cross-schema joins; migrations stay per service.

**Cons.** Cross-service questions become API calls or events; reporting needs a
projection; one server is still a shared failure domain.

**Risk.** A "temporary" cross-schema read silently couples the services.
**Mitigation.** Code review plus the contradiction test that reads schemas and
docs; AGENTS.md forbids cross-schema writes and reads of business tables.

## 2. Ports & Adapters (Hexagonal) with Repository

See also the class-level view in "Patterns inside the class diagrams" below.

A feature exposes abstract classes in `ports/` and `repositories/`; Prisma and
HTTP live only in `adapters/` and `repositories/*.repository.ts`. Services depend
on the abstract class.

**Why.** The domain must be testable without a database or a biller, and the
persistence choice must stay replaceable.

**Pros.** Unit tests use small fakes; Prisma is confined to repositories;
adapters can be swapped (Kafka vs in-memory, HTTP vs fake).

**Cons.** More files per feature; a one-method port can feel ceremonial.

**Risk.** Leaky abstractions (a Prisma type in a service signature).
**Mitigation.** Repository methods return domain types or Prisma model types
only in the repository; services take plain command objects.

## 3. API Gateway

`GatewayController` (`@All('*path')`) is the only public entry point. It maps a
path to its owning service through `route-table.ts` and forwards with
`ResilientHttpClient`.

**Why.** Clients get one base URL; routing follows ownership; the gateway can
authenticate once.

**Pros.** One place for auth, rate limiting and routing; services stay private.

**Cons.** An extra hop; the gateway must stay in step with OpenAPI.

**Risk.** Route drift between the table and the API documents.
**Mitigation.** `gateway.spec.ts` matches every documented path to its owner.

## 4. Guard and default-deny RBAC

Role checks happen at the gateway and are rechecked by the owning service
before money moves. Roles are defined in `docs/api/api-endpoints.md` §2.1.

**Why.** Defence in depth: a compromised gateway header is not enough to move
money, and a missing gateway rule is not silently open.

**Pros.** Deny by default; clear role matrix; step-up for sensitive actions.

**Cons.** The same rule lives in two places and must be kept aligned.

**Risk.** Role drift between docs and code.
**Mitigation.** The role matrix and the OpenAPI security metadata are checked
by the contradiction test.

## 5. Documented state machine with compare-and-set

The payment lifecycle is a table in `docs/requirements.md` §2.5, mirrored by
`payment-state-machine.service.ts`. Each transition is a CAS on
`(paymentRef, expectedState, expectedVersion)`.

**Why.** Money must never move on an illegal transition, and two workers must
not both win the same transition.

**Pros.** Every legal exit is explicit; lost updates are impossible; history is
auditable.

**Cons.** Every new state needs a table row, a diagram edge and code.

**Risk.** The table, diagram and code disagree.
**Mitigation.** Contradiction test compares the three; state history stores the
event name.

## 6. Transactional Outbox

A service writes `outbox_event` in the same local transaction as its business
row (payment state, callback intake, notification task). A relay publishes it
later.

**Why.** Writing to Kafka inside a database transaction cannot be atomic; a
crash between them loses or duplicates an event.

**Pros.** No lost event after a committed state change; at-least-once delivery;
the row is auditable.

**Cons.** A poller and a status column; consumers must deduplicate.

**Risk.** An outbox row that is never relayed (relay disabled or crashed).
**Mitigation.** Each producing service owns its relay; tests cover failure and
the FAILED-at-limit path; `sequence_no` preserves order.

## 7. Outbox Relay worker

`OutboxRelayWorker` polls the oldest pending rows, publishes to the topic, and
marks `PUBLISHED`; a failed publish increments `attempts` and eventually marks
`FAILED`.

**Why.** Delivery must be retryable and restart-safe.

**Pros.** Backoff by attempts; no lock held during the network call.

**Cons.** At-least-once, so duplicates are normal.

**Risk.** Two replicas publishing the same row.
**Mitigation.** Duplicate delivery is harmless because consumers deduplicate by
`eventId`; a lease can be added if throughput demands it.

## 8. Idempotency key store

`(actor_type, actor_id, endpoint, key)` is claimed by a unique insert with a
payload hash before work; the stored response completes in the same transaction
as the effect. A different hash is `409`.

**Why.** Clients and networks retry; a retried payment must not debit twice.

**Pros.** Deterministic replay; no check-then-act race; `retention_until` is a
compliance date, not a TTL.

**Cons.** A row per request; key scope must be designed carefully.

**Risk.** Redis-only dedup would lose the guarantee on eviction.
**Mitigation.** PostgreSQL is authoritative; Redis is a fast path only.

## 9. Idempotent consumer (`processed_event`)

A consumer claims `(event_id, consumer)` in the same transaction as its effect.

**Why.** Kafka delivers at least once.

**Pros.** One effect per event per consumer; independent consumer groups.

**Cons.** A table that grows; needs retention.

**Risk.** Claiming before the effect but committing separately.
**Mitigation.** Claim and effect share one transaction.

## 10. Saga with compensation

Cross-service money steps (hold, settle, release, refund) are coordinated by
`SagaCoordinator`, keyed by `(sagaId, step)`, with a named compensation per
step.

**Why.** There is no distributed transaction, and money cannot be left half
moved.

**Pros.** Resumable after a crash; each step idempotent; an `UNKNOWN` outcome
keeps the hold instead of guessing.

**Cons.** Not isolated: an intermediate state is visible; compensation must be
written and tested.

**Risk.** A step whose outcome is unknown is retried into a double effect.
**Mitigation.** The owning service keys the effect by `(sagaId, step)` and
returns the stored acknowledgement; tests cover crash after effect before ack.

## 11. Event-fed projection (CQRS read model)

S7 subscribes to the payment topic and appends to `s7_recon.recon_projection`,
deduplicated by `(eventId, consumer)`; analytics and reconciliation read only
that projection.

**Why.** Reporting must not read S3/S2 tables, and eventual consistency is
acceptable for analytics.

**Pros.** Hard read/write separation; the reader can be rebuilt by replay.

**Cons.** Lag; duplicate events; storage.

**Risk.** A stale or double-counted projection.
**Mitigation.** `asOf` and lag are exposed; the unique key and claim make
appends idempotent.

## 12. Circuit breaker with bounded retry

`ResilientHttpClient` applies a timeout, a bounded retry and a breaker per
dependency.

**Why.** One slow biller must not exhaust the payment service's connections.

**Pros.** Fail fast; no unbounded retries; caller keeps control.

**Cons.** Tuning thresholds; a false open blocks a healthy dependency.

**Risk.** Retrying a non-idempotent call.
**Mitigation.** Retries only for the configured safe methods; money steps are
idempotent by `(sagaId, step)`.

## 13. Health degradation

Readiness distinguishes the truth store from the cache: Postgres down is `503`;
Redis down is `200` with `cache: degraded`.

**Why.** A cache outage must not take the platform offline; a database outage
must.

**Pros.** Correct availability signal; no false 503 on Redis.

**Cons.** Callers must handle the degraded shape.

**Risk.** A path that needs Redis fails open and skips a security check.
**Mitigation.** Redis holds only counters and caches; durable checks use
Postgres.

## 14. Transaction retry

`withTransactionRetry` retries `40001`, `40P01`, `55P03` and Prisma `P2034`
with jitter and a cap.

**Why.** Under `READ COMMITTED` with row locks, deadlocks and lock timeouts are
expected, not exceptional.

**Pros.** Transparent recovery; one policy for every service.

**Cons.** A retried transaction must be safe to repeat.

**Risk.** Retrying a transaction with an external side effect inside it.
**Mitigation.** External calls are never inside the retried transaction; the
outbox row is.

## Patterns inside the class diagrams

The `.puml` files in this directory show the classes; these are the object-level
patterns those class relationships implement.

| Pattern                         | Where it appears                                                                    | Why                                                                | Cost / risk                                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Repository                      | Every `repositories/*.repository.ts`                                                | Keep Prisma behind a port; swap the store in tests                 | One extra class per aggregate; a leaky method signature couples the service to Prisma types            |
| Ports & Adapters                | `ports/` + `adapters/` (HTTP, Kafka, Redis, in-memory)                              | The domain never imports infrastructure                            | More files; adapters can drift from the port                                                           |
| Factory                         | `BillerAdapterFactory`, `OutboxEventFactory`, `AuditRecordFactory`                  | One place decides which concrete object is built                   | A factory that hides a switch becomes a god object; keep it to one family                              |
| Strategy                        | `BillerAdapter` implementations (ElectroCo, AquaCo, TopUpNet, NetCo), fraud filters | Biller-specific behavior without `if` chains in the pipeline       | The caller must pick correctly; a missing strategy fails at runtime, so the factory must be exhaustive |
| State                           | `PaymentStateMachine`, `PaymentState`                                               | An illegal transition is rejected by the object that owns the rule | The transition table can drift from the diagram; the contradiction test compares them                  |
| Observer / event-fed projection | S6 consumer, S7 `ReconProjectionConsumer`                                           | Producers do not know their consumers                              | Eventual consistency and duplicates; consumers must deduplicate by `eventId`                           |
| Unit of Work                    | `$transaction` inside repositories (block+audit, intake+outbox)                     | One aggregate change and its records commit together               | The transaction boundary must be in the repository, not the service, or a service leaks Prisma         |
| Facade / Gateway                | `GatewayService`, `BillerIntegrationRouter`                                         | One entry point hides several collaborators                        | The facade can grow into a bottleneck; keep it thin                                                    |
| Guard                           | Gateway authentication, `StaffPrincipal` checks                                     | Default-deny before the handler                                    | A missing decorator is silently open, so the default must be deny                                      |
| Value object                    | `Money`, `PaymentContext`, `FilterResult`                                           | No primitive obsession around amounts                              | More types; conversion at the boundary                                                                 |

Each of these follows the same rule as the service-level patterns: prefer the
smallest object that keeps one responsibility, and never let a pattern add a
second source of truth.

## What we deliberately do not use

- **Two-phase commit / distributed transactions**: unavailable and not needed;
  sagas with compensations cover cross-service money.
- **Redis as a message queue**: Redis is ephemeral; delivery comes from the
  outbox and Kafka.
- **Shared database tables across services**: ownership is per schema.
- **Event sourcing as the primary store**: state + history + audit is enough;
  full event sourcing would raise the cost without a requirement.

## Graded pattern catalogue (brief format)

The assignment asks for five patterns in the form problem / before / AI
suggestion / critique / final. The reasoning above is the long form; this is the
graded short form.

### 1. State machine with compare-and-set

- **Problem:** A payment must follow only the documented lifecycle, and two workers must not overwrite each other.
- **Before:** `payment.state = next; save()` - last writer wins, illegal transitions possible.
- **AI suggestion:** A boolean `isPaid` flag and ad-hoc `if` checks in the service.
- **Critique:** The flag cannot express `UNKNOWN`, `PENDINGBATCH` or `REFUNDREQUESTED`, and the checks would be duplicated in every caller.
- **Final:** `PaymentStateMachine` owns the legal transition table; `transitionPayment` does `UPDATE ... WHERE state = ? AND state_version = ?` and throws `409` when the compare-and-set fails.
- **Folder map:** `backend/apps/s3-payment-orchestration/src/payments/payment-state-machine.service.ts`, `payment-transaction-manager.service.ts`

### 2. Saga with compensation

- **Problem:** Hold money in S2, call the biller in S5, and commit the payment in S3 without a distributed transaction.
- **Before:** One long try/catch that calls the next service and hopes nothing fails in between.
- **AI suggestion:** "Use two-phase commit across the services."
- **Critique:** Postgres and the biller network cannot participate in one 2PC, and a timeout would leave money locked with no owner.
- **Final:** `SagaCoordinator` runs named steps; each step has an idempotency key `(sagaId, step)` and a named compensation (`HOLD_FUNDS` -> `RELEASE_HOLD`). A timeout keeps the hold and moves the payment to `UNKNOWN`.
- **Folder map:** `backend/apps/s3-payment-orchestration/src/payments/saga-coordinator.service.ts`, `pay-bill.service.ts`

### 3. Strategy for fee calculation

- **Problem:** Flat, percent-with-floor, tiered and zero fees, plus promotions, must change without editing the pay path.
- **Before:** A growing `switch (formulaType)` inside the payment service.
- **AI suggestion:** One `calculateFee(rule)` function with nested `if`s.
- **Critique:** Every new formula edits the money path, and promotion precedence gets buried in the branches.
- **Final:** `FeeCalculator` delegates to one strategy per formula; `PromotionPolicy` decides the override; `RoundingPolicy` is the single rounding authority.
- **Folder map:** `backend/apps/s3-payment-orchestration/src/fees-commissions/*-strategy.service.ts`, `fee-calculator.service.ts`

### 4. Transactional outbox with relay

- **Problem:** A committed payment must emit its result event even if Kafka is down at that instant.
- **Before:** `await broker.publish()` inside the business transaction; a broker error rolls back the payment or a crash loses the event.
- **AI suggestion:** Publish after commit and retry in memory.
- **Critique:** A crash between commit and publish still loses the event, and in-memory retries die with the process.
- **Final:** The event row is written in the same local transaction as the state change; `OutboxRelayWorker` publishes pending rows and marks them, so at-least-once delivery is safe because consumers dedupe by `eventId`.
- **Folder map:** `backend/apps/*/src/outbox/`, `backend/apps/*/src/*/outbox/workers/outbox-relay-worker.worker.ts`

### 5. Ports & Adapters with Repository

- **Problem:** Domain logic must not depend on Prisma, HTTP or any one biller protocol.
- **Before:** Services call Prisma and `fetch` directly; tests need a database and a live biller.
- **AI suggestion:** Inject the Prisma client everywhere and mock it in tests.
- **Critique:** Mocking Prisma leaks persistence into every test and does not isolate the biller protocol at all.
- **Final:** Each feature declares ports (`LedgerPort`, `BillerIntegrationPort`, repositories); Prisma and HTTP live in adapters. Tests provide fakes, production provides the real adapter, and S5 can change a biller without touching S3.
- **Folder map:** `backend/apps/<service>/src/<feature>/ports/`, `adapters/`, `repositories/`
