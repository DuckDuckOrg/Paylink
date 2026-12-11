# PayLink Architecture and Diagrams

# Estimation

| Quantity                       | Assumption                                                                                                                                              | Calculation                                | Result                                                                          |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------- | :------------------------------------------------------------------------------ |
| **Daily active users (DAU)**   | Moderate regional beta / sandbox traffic                                                                                                                | ~10,000 active customers & agents/day      | **10,000 DAU**                                                                  |
| **Daily payment volume**       | ~1.5 bills paid per active user per day                                                                                                                 | 10,000 × 1.5                               | **15,000 payments/day**                                                         |
| **Average payment throughput** | Spread across 24 hours (86,400 s)                                                                                                                       | 15,000 ÷ 86,400 s                          | **~0.17 TPS avg**                                                               |
| **Peak payment throughput**    | Month-end billing rush / load test target                                                                                                               | Sustained 1-minute peak burst (QA2)        | **100 TPS peak** (6,000 req/min)                                                |
| **Rows written per payment**   | Double-entry hold (2), charge (2), fee (2), commission (2 when agent), payment + history (2), audit (2), outbox (1), idempotency (1), retry state (0–1) | Sum of atomic commit inventory (C7)        | **~13–15 rows/payment**                                                         |
| **Ledger & audit write rate**  | ~14 rows per payment at peak                                                                                                                            | 100 TPS × 14 rows                          | **~1,400 writes/s peak**; ~84,000 rows in the 1-minute burst; ~210,000 rows/day |
| **API payload & bandwidth**    | ~2 KB request + ~2 KB response                                                                                                                          | 100 TPS × 4 KB × 8 bits                    | **~3.2 Mbps peak** plus biller calls                                            |
| **Database storage (1 year)**  | ~210,000 rows/day at ~0.4 KB average (1 KB upper bound)                                                                                                 | 210,000 × 0.4 KB × 365; upper bound × 1 KB | **~30 GB/year** (~77 GB at 1 KB/row) — exceeds the 5–10 GB free-tier assumption |
| **Notification volume**        | 2 alerts (SMS + push) per terminal event, plus 2 for NetCo submit/result; up to 4 attempts on failure                                                   | 15,000 × 2 + 1,500 × 2; worst case × 4     | **~33,000 alerts/day** (~220/s peak), ≤132,000 gateway calls/day worst case     |
| **NetCo hold exposure**        | ~10% of payments are batch; T+1/T+2 finality                                                                                                            | 1,500 × 500 EGP × 2 days                   | **~1.5M EGP peak held float**; max hold T+2, escalation at T+2                  |

These figures are a **beta-sizing estimate**, not a production capacity commitment. Re-measure with real traffic before promising an SLA.

| Number                                                                     | What kind of problem?                                                                                   | Architectural response                                                                                                                                                                                                         | Dominant pattern / style                                                    |
| :------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- |
| **100 TPS peak** (6,000 req/min)                                           | **A concurrency & lock-contention problem**, not a raw bandwidth problem (~3.2 Mbps)                    | Use fine-grained per-wallet locking, connection pooling, and non-blocking I/O so concurrent requests on different wallets execute in parallel without double-charging                                                          | Microservices with modular boundaries / Layered Clean Architecture          |
| **~1,400 writes/s peak** (ledger + audit + holds)                          | **A transactional write & consistency problem** on a single relational database                         | Keep hold/settle/fee/commission/audit/outbox/idempotency in short per-payment transactions; index by wallet, reference and due_at; per-wallet row lock; materialized balance is a rebuildable cache, never the source of truth | Append-Only Double-Entry Ledger (data pattern) + Modular service boundaries |
| **4 external billers** (3 live, 1 CSV batch) with slow/unreliable networks | **A latency & cascading-failure problem**. Blocking threads on a hanging biller stalls the whole server | Isolate each biller behind its own timeout (10 s live, none for NetCo), connection pool and circuit breaker; move `Unknown` timeouts and batch results to background workers                                                   | Ports & Adapters (Hexagonal) + Bulkhead Isolation                           |
| **~33,000 alerts/day** (~220/s peak SMS + push)                            | **An asynchronous side-effect problem**. Waiting on SMS/push gateways slows down payment completion     | Persist notification tasks in the producing service's outbox in its local transaction, dedup by `(event, channel)`, and dispatch with 3-retry exponential backoff workers                                                      | Transactional Outbox + Worker Queue                                         |
| **T+1/T+2 NetCo finality**                                                 | **A working-capital and customer-communication problem**: funds stay held for up to two days            | Explicit `PendingBatch` state, max hold T+2 with support escalation, notifications on submit and final result, and batch reconciliation against the result file                                                                | Scheduled Batch + Explicit State                                            |
| **~30–77 GB/year** append-only ledger & audit data                         | **A long-term storage growth problem** — the 5-10 GB free tier is insufficient                          | Provision ≥40 GB, keep a 90-day hot window (~7.5–19 GB), and move older compressed data to object storage while retaining 7-year audit records                                                                                 | Cold/Hot Tiered Storage                                                     |

# Utility Tree

## 1. Correctness

- **(H, H):** Concurrent payment requests on the same wallet or duplicate requests/callbacks with the same idempotency key produce zero double charges and zero negative balances (`QA1`, `FR-10`, `FR-14`).
- **(H, H):** Every balance change writes an immutable ledger entry; funds are held before calling an external biller and released automatically on failure (`FR-3`, `FR-5`, `FR-12`).
- **(H, M):** Payments strictly follow the lifecycle transitions defined in Section 2.5 and reject any illegal state transition under race conditions (`FR-11`).

## 2. Resilience & Reliability

- **(H, H):** An outage or timeout spike on one live biller (`ElectroCo`, `AquaCo`, `TopUpNet`) does not block or degrade payments to other billers or the `NetCo` batch flow (`QA3`).
- **(H, H):** Timed-out live biller calls transition to `Unknown` (1/5/15 min, then T+1 reconciliation) and NetCo calls to `PendingBatch` (T+2), resolving without colliding with late asynchronous callbacks (`QA7`, `FR-13`, `FR-14`).
- **(M, L):** Failed SMS and push notifications retry 3 times via background workers before being marked as undelivered (`FR-22`, `FR-23`).

## 3. Performance

- **(H, M):** The backend sustains 100 payments per second for 1 minute against mock billers without wallet lock contention bottlenecks (`QA2`).
- **(M, L):** Customers can view available/held balances and execute bill inquiries with fee calculation with low latency under peak load (`FR-3`, `FR-8`).

## 4. Modifiability & Operability

- **(H, M):** Adding a new biller with a new protocol (e.g., `GasCo`) touches only the Biller Integration module and configuration; `NetCo` is already required in the MVP (`QA4`, `FR-15`).
- **(M, L):** Admins can update service fees, promotion periods, and single/daily limits at runtime without redeploying (`FR-16`, `FR-24`).

## 5. Auditability & Risk Controls

- **(H, M):** 100% of money movements and admin actions atomically record `who`, `when`, and `why` in an immutable audit log (`QA5`, `FR-20`, `FR-25`).
- **(M, M):** Payments exceeding single or daily limits are rejected with a clear reason, and the 6th accepted payment in 60 seconds blocks the account for 10 minutes with durable state (`FR-18`, `FR-19`).

## 6. Testability & Cost Efficiency

- **(M, M):** Bounded retries, a 90-day hot window and compressed cold storage keep compute and storage within the provisioned 40+ GB quota rather than the insufficient 5–10 GB free tier (`QA8`).
- **(M, L):** Automated CI tests verify at least 70% line and 60% branch coverage on isolated domain logic without requiring live external billers (`QA6`).

## 7. Security, Operability and Recovery

- **(H, H):** 2FA, default-deny RBAC and step-up approvals protect money movements; PII access is audited (`QA9`, `FR-29`).
- **(H, M):** Ledger/audit replay reproduces balances after restore, with RPO ≤ 5 min and RTO ≤ 1 h (`QA10`, `C7`).
- **(M, M):** Payment references are traceable end-to-end and threshold alerts fire within 1 min (`QA11`).

# C4 Diagram Level 1

See [`c4/c4-l1-system-context.puml`](c4/c4-l1-system-context.puml).

# First-Level Decomposition

| ID     | Subsystem                                  | Included Modules / Components                              | Responsibility                                                                                                                                                                                                                                     | Dominant QA                            | FRs                                                                       |
| :----- | :----------------------------------------- | :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- | :------------------------------------------------------------------------ |
| **S1** | **Access & Security Gateway**              | HTTP API, Auth & RBAC, Webhook Ingress                     | Authenticates with 2FA, enforces default-deny RBAC, rate-limits traffic, and verifies signed callbacks (signature, nonce, timestamp)                                                                                                               | Security, Performance                  | FR-1, FR-14, FR-20, FR-21, FR-24, FR-29, FR-30                            |
| **S2** | **Account & Ledger Subsystem**             | Accounts and Wallet, Audit Trail                           | Manages customers, agents, KYC levels, wallets, double-entry ledger, two-phase holds/releases, top-ups, manual block state and its own `who/when/why` audit rows; executes refund, hold, settle and release ledger steps keyed by `(sagaId, step)` | Correctness, Auditability, Performance | FR-1, FR-2, FR-3, FR-4, FR-5, FR-12, FR-21, FR-25, FR-31                  |
| **S3** | **Payment Orchestration Subsystem**        | Payment Processing, Fees and Commissions, Unknown Resolver | Drives the Section 2.5 state machine with compare-and-set, enforces durable idempotency, runs quoted inquiries, computes promotions/commissions, owns refunds, Unknown resolution and support lookup                                               | Correctness, Performance, Reliability  | FR-8, FR-9, FR-10, FR-11, FR-13, FR-16, FR-17, FR-20, FR-24, FR-27, FR-31 |
| **S4** | **Fraud & Risk Control Subsystem**         | Fraud Checks (Rule Chain)                                  | Executes a configurable Chain of Responsibility checking blocked accounts, atomic single/daily KYC limits, and velocity abuse (6th attempt in 60s → 10 min block)                                                                                  | Correctness, Modifiability             | FR-18, FR-19, FR-24                                                       |
| **S5** | **Biller Catalog & Integration Subsystem** | Biller Catalog, Biller Integration                         | Manages runtime biller/service metadata and isolates biller protocols (`ElectroCo`, `AquaCo`, `TopUpNet`, `NetCo`) with per-biller circuit breakers/timeouts and async/batch listeners; no Unknown ownership                                       | Modifiability, Resilience, Reliability | FR-6, FR-7, FR-14, FR-15                                                  |
| **S6** | **Notification Subsystem**                 | Notifications (event consumer)                             | Consumes completion/failure/batch/refund events, deduplicates per `(event, channel)`, and dispatches SMS and push only with 3-retry exponential backoff; does not own a shared outbox                                                              | Reliability, Cost efficiency           | FR-22, FR-23                                                              |
| **S7** | **Reconciliation & Reporting Subsystem**   | Reconciliation Engine, Admin Analytics                     | Performs nightly comparisons against settlement files for all four billers to flag discrepancies and aggregates daily totals (payments, fees, commissions, failures)                                                                               | Auditability, Correctness              | FR-26, FR-28                                                              |

# Consistency Model

No process commits another process's schema. There is no distributed
transaction.

| Boundary                  | Guarantee  | Mechanism                                                                                                                                                               |
| ------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One service write         | ACID       | One local transaction at `READ COMMITTED` with `FOR UPDATE` row locks and compare-and-set; `withTransactionRetry` retries `40001`, `40P01`, `55P03` and Prisma `P2034`. |
| Duplicate request         | One effect | Unique `(actor_type, actor, endpoint, key)` claim before work; stored response replays; different payload hash is `409`.                                                |
| Duplicate event           | One effect | `processed_event(event_id, consumer)` plus the unique business key; broker redelivery is ignored.                                                                       |
| Cross-service money       | Saga       | Step idempotent by `(saga_id, step)`, named compensation, `UNKNOWN` keeps the hold.                                                                                     |
| Notifications / analytics | Eventual   | Producing service's outbox plus consumer group, dedup by event id.                                                                                                      |

Money is never eventual. Audit rows are written by the owning service in its own
local transaction; S2 Audit Trail aggregates them read-only.

# C4 Diagram Level 2

See [`c4/c4-l2-container.puml`](c4/c4-l2-container.puml).

# Deployment View

The Level 2 diagram shows the seven deployable services, not logical modules.
Each app owns exactly one PostgreSQL schema and splits its code into feature
folders under `src/<feature>/` (controller, service, DTOs, entities, ports,
repositories, adapters, workers) plus one `<feature>.module.ts`. Every feature
is a normal Nest module; `app.module.ts` imports features only. Shared
infrastructure is not copied per service: it comes from `backend/platform`
(published to apps as `@paylink/platform`: bootstrap, cache, config, contracts,
database, health, http, common). See [`../deployment.md`](../deployment.md).

| Subsystem | Deployable app             | Feature folders (`src/`)                                         | Database schema   | Key tables                                                                                                                                                                                                                         |
| --------- | -------------------------- | ---------------------------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1        | `s1-access-security`       | `auth`, `auth-rbac`, `webhook-ingress`, `database`               | `s1_access`       | `user`, `session`, `account`, `verification`, `twoFactor`                                                                                                                                                                          |
| S2        | `s2-account-ledger`        | `account-ledger`, `audit-trail`, `database`                      | `s2_account`      | `Customer`, `Agent`, `StaffUser`, `AccountBlock`, `Wallet`, `WalletBalanceProjection`, `LedgerAccount`, `LedgerTransaction`, `LedgerLine`, `FundHold`, `HoldRelease`, `Settlement`, `AuditRecord`, `ProcessedEvent`, `OutboxEvent` |
| S3        | `s3-payment-orchestration` | `payments`, `fees-commissions`, `unknown-resolution`, `database` | `s3_payment`      | `Payment`, `PaymentStateHistory`, `PaymentRetry`, `IdempotencyRecord`, `Quote`, `FeeRule`, `Promotion`, `AgentCommission`, `RefundRequest`, `RefundRecord`, `SagaInstance`, `SagaStep`, `OutboxEvent`, `AuditRecord`               |
| S4        | `s4-fraud-risk`            | `fraud-checks`, `database`                                       | `s4_fraud`        | `LimitRule`, `DailyAllowance`, `VelocityBlock`                                                                                                                                                                                     |
| S5        | `s5-biller-integration`    | `biller-catalog`, `biller-integration`, `database`               | `s5_biller`       | `Biller`, `BillerService`, `ServiceInputField`, `BillerCall`, `BillerEvent`, `BatchFile`, `BatchItem`                                                                                                                              |
| S6        | `s6-notification`          | `notifications`, `outbox`, `messaging`, `database`               | `s6_notification` | `OutboxEvent`, `NotificationTask`, `NotificationDelivery`                                                                                                                                                                          |
| S7        | `s7-reconciliation`        | `reconciliation`, `admin-analytics`, `database`                  | `s7_recon`        | `SettlementRecord`, `ReconciliationRun`, `ReconciliationDiscrepancy`, `ReconProjection`, `ProcessedEvent`                                                                                                                          |

All seven share one PostgreSQL server, one Redis instance and one Kafka broker,
isolated by schema and key prefix. Each service has its own package, lockfile,
Prisma schema/migrations and Dockerfile, and builds its own runtime image.
Locally, one Docker Compose stack starts all seven plus infrastructure;
Portainer is an optional `tools` profile. Compose is the only orchestration. See
[`../deployment.md`](../deployment.md).

Consequences:

- Every service writes only its own schema. Audit rows are written by the service
  that owns the action; S2 Audit Trail aggregates them through a read port and
  writes none of them. Outbox rows live in the producing service's schema.
- S1 is the only public entry point and proxies path prefixes to S2–S7; refund
  routes always go to S3, the only refund owner.
- Apps never run migrations. Each service has its own migration job; Prisma
  takes a Postgres advisory lock, so concurrent jobs fail with `P1002`.
- A shared change belongs in `backend/platform`; an app must not import another
  app's source.

# Traceability Matrix

## Subsystem → container mapping

| ID  | Subsystem                              | Realized by                                                                 |
| --- | -------------------------------------- | --------------------------------------------------------------------------- |
| S1  | Access & Security Gateway              | `s1-access-security` (auth, auth-rbac, webhook ingress)                     |
| S2  | Account & Ledger Subsystem             | `s2-account-ledger` (account-ledger, audit-trail)                           |
| S3  | Payment Orchestration Subsystem        | `s3-payment-orchestration` (payments, fees-commissions, unknown-resolution) |
| S4  | Fraud & Risk Control Subsystem         | `s4-fraud-risk` (fraud-checks) + Cache (Redis)                              |
| S5  | Biller Catalog & Integration Subsystem | `s5-biller-integration` (biller-catalog, biller-integration)                |
| S6  | Notification Subsystem                 | `s6-notification` (notifications, outbox, messaging) + Kafka                |
| S7  | Reconciliation & Reporting Subsystem   | `s7-reconciliation` (reconciliation, admin-analytics)                       |

Legend: ● = the single primary owner for that FR (cross-cutting QAs may name one implementing owner), ○ = supporting role. The subsystem-to-container mapping above defines the ● owner.

## Matrix

| FR / QA                     | S1  | S2  | S3  | S4  | S5  | S6  | S7  |
| --------------------------- | --- | --- | --- | --- | --- | --- | --- |
| FR-1 Register               | ○   | ●   |     |     |     |     |     |
| FR-2 Upgrade to verified    |     | ●   |     |     |     |     |     |
| FR-3 Balance & history      | ○   | ●   |     |     |     |     |     |
| FR-4 Top-up                 | ○   | ●   |     |     |     |     |     |
| FR-5 Ledger entries         |     | ●   |     |     |     |     |     |
| FR-6 Manage billers         | ○   |     |     |     | ●   |     |     |
| FR-7 Biller list & fields   | ○   |     |     |     | ●   |     |     |
| FR-8 Bill inquiry           | ○   |     | ●   |     | ○   |     |     |
| FR-9 Pay bill               | ○   | ○   | ●   | ○   | ○   |     |     |
| FR-10 Idempotency           |     |     | ●   |     |     |     |     |
| FR-11 Payment lifecycle     |     |     | ●   |     |     |     |     |
| FR-12 Hold & release        |     | ●   | ○   |     |     |     |     |
| FR-13 Unknown re-query      |     |     | ●   |     | ○   |     |     |
| FR-14 Async callbacks       | ●   |     | ○   |     | ○   |     |     |
| FR-15 Multiple billers      |     |     |     |     | ●   |     |     |
| FR-16 Fees & promotions     |     |     | ●   |     |     |     |     |
| FR-17 Agent commission      |     | ○   | ●   |     |     |     |     |
| FR-18 Limits                |     | ○   |     | ●   |     |     |     |
| FR-19 Velocity block        |     | ○   |     | ●   |     |     |     |
| FR-20 Support lookup        | ○   |     | ●   |     |     |     |     |
| FR-21 Block / unblock       | ○   | ●   |     | ○   |     |     |     |
| FR-22 SMS & push            |     |     | ○   |     |     | ●   |     |
| FR-23 Notification retry    |     |     |     |     |     | ●   |     |
| FR-24 Runtime config        | ○   |     | ●   | ○   |     |     |     |
| FR-25 Audit log             |     | ●   | ○   | ○   | ○   |     | ○   |
| FR-26 Reconciliation report |     | ○   |     |     |     |     | ●   |
| FR-27 Refund                | ○   | ○   | ●   |     |     | ○   |     |
| FR-28 Daily totals          | ○   |     | ○   |     |     |     | ●   |
| FR-29 2FA and RBAC          | ●   | ○   |     |     |     |     |     |
| FR-30 Webhook security      | ●   |     | ○   |     | ○   |     |     |
| FR-31 Atomic commit         |     | ●   | ○   |     |     |     |     |
| QA1 Correctness             |     | ●   | ○   | ○   |     |     |     |
| QA2 Throughput              | ○   | ○   | ●   |     |     |     |     |
| QA3 Fault isolation         |     |     | ○   |     | ●   |     |     |
| QA4 Modifiability           |     |     |     | ○   | ●   |     |     |
| QA5 Auditability            |     | ●   |     |     |     |     | ○   |
| QA6 Testability             |     | ●   | ○   | ○   |     |     |     |
| QA7 Reliability             |     |     | ●   |     | ○   | ○   | ○   |
| QA8 Cost efficiency         |     | ○   |     |     | ○   | ●   | ○   |
| QA9 Security & privacy      | ●   | ○   |     |     |     |     |     |
| QA10 Availability/recovery  | ●   | ○   |     |     |     |     | ○   |
| QA11 Observability          | ●   |     | ○   |     |     | ○   |     |
| QA12 Deployability          |     | ●   | ●   |     |     |     | ○   |

# PayLink Architectural Elements Catalog

One catalog per subsystem (S1 to S7 from the First-Level Decomposition), followed by shared infrastructure and external elements.

Types used: Server component, Module, Filter, Adapter, Worker, Data store, Message channel, External system.

---

## S1 - Access & Security Gateway

Realized by: `s1-access-security` (features `auth`, `auth-rbac`, `webhook-ingress`), schema `s1_access`.

| Element         | Type             | Responsibility                                                                                                                                                                                                                   | Provided Interface                                             | Required Interfaces                                                               |
| --------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| HTTP API        | Server component | Single public entry point for the app, agent terminals, admin and support tools and for external callbacks; routing, rate limiting                                                                                               | `route(request)`                                               | Auth & RBAC, Webhook Ingress, S2–S7 service APIs                                  |
| Auth & RBAC     | Server component | Login, 2FA verification, token issue/validation/revocation, default-deny RBAC and step-up checks per Section 2.3                                                                                                                 | `authenticate(credentials, otp)`<br>`authorize(token, action)` | Accounts & Wallet (`getAccount`), Notification events (OTP delivery), Audit Trail |
| Webhook Ingress | Server component | Receives TopUpNet callbacks, verifies the signature over the exact raw body, nonce freshness and timestamp skew, hands the envelope to the S5 intake port, and returns `200` only after the durable intake and outbox row commit | `receiveCallback(rawBody, signature, nonce, timestamp)`        | S5 Biller Integration (`s5_biller`: signing secret, intake and nonce uniqueness)  |

---

## S2 - Account & Ledger Subsystem

Realized by: `s2-account-ledger` (features `account-ledger`, `audit-trail`), schema `s2_account`.

| Element             | Type    | Responsibility                                                                                                                        | Provided Interface                                                                                                                                                                                                               | Required Interfaces                                                         |
| ------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Accounts & Wallet   | Module  | Customers, agents, KYC tier (Basic 5,000 / Verified 30,000 EGP), wallets, top-ups, durable block/unblock state, refund ledger credits | `register(customer)`<br>`upgradeTier(customerId)`<br>`getBalance(walletId)`<br>`getHistory(walletId)`<br>`topUp(walletId, source, amount)`<br>`blockAccount(id, reason)`<br>`unblockAccount(id)`<br>`creditRefund(sagaId, step)` | Ledger, Card Gateway Client, own audit table, account tables (`s2_account`) |
| Ledger              | Module  | Immutable ledger entries; balances (available, held) derived from entries; two-phase hold, settle and release                         | `postEntry(entry)`<br>`holdFunds(sagaId, step, walletId, amount)`<br>`settleHold(sagaId, step, ref)`<br>`releaseHold(sagaId, step, ref)`<br>`getBalances(walletId)`                                                              | Ledger tables (`s2_account`), Audit Trail                                   |
| Card Gateway Client | Adapter | Calls the simulated card gateway for card top-ups                                                                                     | `authorizeTopUp(card, amount)`                                                                                                                                                                                                   | Simulated Card Gateway                                                      |
| Audit Trail         | Module  | Aggregates audit rows for support search; each service writes its own audit row in its own schema                                     | `search(filter)`                                                                                                                                                                                                                 | Own audit table (`s2_account`); read ports of S1/S3/S4/S5/S7                |

---

## S3 - Payment Orchestration Subsystem

Realized by: `s3-payment-orchestration` (features `payments`, `fees-commissions`, `unknown-resolution`), schema `s3_payment`; Cache (Redis).

| Element               | Type             | Responsibility                                                                                                                                                                                                                                                                                   | Provided Interface                                                                                                        | Required Interfaces                                                                                                                                       |
| --------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Payment Processing    | Module           | Orchestrates inquiry and payment: idempotency, fraud check, fee, hold, biller call, settle or release; consumes verified callback events in the state-change transaction; payment lookup for support                                                                                             | `inquire(billerId, serviceId, fields)`<br>`pay(request, idempotencyKey)`<br>`getPayment(ref)`<br>`searchPayments(filter)` | Idempotency Store, S4 fraud check, Fees & Commissions, S2 Ledger, S5 Biller Catalog, S5 Biller Integration, Payment State Machine, Payment tables, Outbox |
| Payment State Machine | Module           | Allows only the legal lifecycle transitions and rejects the rest, including under concurrent updates                                                                                                                                                                                             | `transition(payment, event)`                                                                                              | None (pure domain logic)                                                                                                                                  |
| Idempotency Store     | Data store       | Durable authoritative rows keyed by `(actor_type, actor, endpoint, key)` with payload hash, `IN_FLIGHT`/`COMPLETED`, stored response, and `retention_until` (compliance retention, not TTL); a different payload hash is a `409` with no stored conflict row; Redis is a non-authoritative cache | `claim(key, hash, retentionUntil)`<br>`get(key)`<br>`complete(key, status, response)`                                     | PostgreSQL (owning service schema), Cache (fast path)                                                                                                     |
| Unknown Resolver      | Worker           | Owns `Unknown` resolution: bounded re-queries at 1/5/15 min, then T+1 reconciliation; escalates `PendingBatch` at T+2                                                                                                                                                                            | `scheduleRequery(paymentRef)`<br>`runDue()`                                                                               | S5 Biller Integration (`queryStatus`), Payment Processing (`applyResult`), Retry state (`s3_payment`)                                                     |
| Fees & Commissions    | Module           | Versioned per-biller fee rules, promotion windows (no fee), 5-minute quote lock, 40% agent commission accrual and reversal                                                                                                                                                                       | `quote(billerId, amount, date)`<br>`calculateCommission(fee, agentId)`<br>`editFeeRules(rules)`<br>`editPromotion(promo)` | Fee and promotion config (`s3_payment`), Audit Trail                                                                                                      |
| Payment tables        | Data store       | Payments, lifecycle history, fee and commission records in `s3_payment`                                                                                                                                                                                                                          | SQL                                                                                                                       | PostgreSQL (`s3_payment`)                                                                                                                                 |
| HTTP API              | Server component | Entry point of S3; routes inquiry, payment, refund, admin and support requests to the feature modules                                                                                                                                                                                            | `handleRequest(request)`                                                                                                  | Payment Processing, Fees & Commissions, Payment State Machine                                                                                             |
| Async Result Listener | Worker           | Consumes durably stored callback events, applies them in the state-change transaction, and marks them `CONSUMED`/`IGNORED`/`DISCREPANCY`                                                                                                                                                         | `onEvent(eventId)`                                                                                                        | S5 Biller Integration (`BILLER_EVENT`), Payment Processing (`applyResult`), Kafka                                                                         |
| Scheduler             | Worker           | Timer that starts outbox polling and due Unknown re-queries                                                                                                                                                                                                                                      | `tick()`                                                                                                                  | Outbox Relay (`publishPending`), Unknown Resolver (`runDue`)                                                                                              |

---

## S4 - Fraud & Risk Control Subsystem

Realized by: `s4-fraud-risk` (feature `fraud-checks`), schema `s4_fraud`; Cache (Redis).

| Element                    | Type   | Responsibility                                                                                                                              | Provided Interface                                | Required Interfaces                                                                                    |
| -------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Fraud Check Pipeline       | Module | Runs the filters in order and returns allow or reject with a clear reason; filter list is configurable                                      | `check(paymentContext)`<br>`updateLimits(limits)` | Blocked Account Filter, Amount & Tier Limit Filter, Velocity Filter, Audit Trail                       |
| Blocked Account Filter     | Filter | Rejects payments from blocked accounts                                                                                                      | `apply(context)`                                  | Accounts & Wallet (`isBlocked`)                                                                        |
| Amount & Tier Limit Filter | Filter | Rejects a bill amount outside 5 to 10,000 EGP, above the single-payment limit, or above the tier's daily allowance counted as bill plus fee | `apply(context)`                                  | Accounts & Wallet (`getTier`), S3 quote total, own `DailyAllowance` counter (`s4_fraud`)               |
| Velocity Filter            | Filter | 6th accepted attempt in a rolling 60 s blocks for 10 min; idempotent retries excluded; block state durable in S4                            | `apply(context)`                                  | Cache (counter cache), own `VelocityBlock` (`s4_fraud`, authoritative), S2 read port for manual blocks |

---

## S5 - Biller Catalog & Integration Subsystem

Realized by: `s5-biller-integration` (features `biller-catalog`, `biller-integration`), schema `s5_biller`.

| Element                   | Type             | Responsibility                                                                                                                   | Provided Interface                                                                                                         | Required Interfaces                                                                       |
| ------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Biller Catalog            | Module           | Billers, services, required input fields, enable/disable at runtime                                                              | `listBillers()`<br>`getFields(serviceId)`<br>`upsertBiller(biller)`<br>`disableBiller(billerId)`                           | Catalog tables (`s5_biller`), Audit Trail                                                 |
| Biller Integration Router | Server component | Selects the adapter for a biller and runs each call through its resilience guard                                                 | `inquire(billerId, fields)`<br>`pay(billerId, reference, amount)`<br>`queryStatus(reference)`<br>`handleCallback(payload)` | Biller Adapters, Resilience Guard                                                         |
| Resilience Guard          | Component        | Per-biller timeout (10 s, none for NetCo), connection pool and circuit breaker so one biller's outage does not affect the others | `execute(billerId, call)`                                                                                                  | None                                                                                      |
| ElectroCo Adapter         | Adapter          | Sends the request immediately over REST/JSON; returns the bill, or an error object for a wrong meter number                      | `inquire`, `pay`, `queryStatus`                                                                                            | ElectroCo REST API                                                                        |
| AquaCo Adapter            | Adapter          | Validates first, then pays the exact amount over SOAP-style XML                                                                  | `inquire`, `pay`, `queryStatus`                                                                                            | AquaCo XML API                                                                            |
| TopUpNet Adapter          | Adapter          | Non-blocking REST/JSON submission with a listener; final result by callback or `queryStatus`; consumes each event ID once        | `pay`, `queryStatus`, `handleCallback`                                                                                     | TopUpNet REST API, PostgreSQL (`s5_biller`, consumed event IDs), Cache (fast path), Kafka |
| NetCo Batch Adapter       | Adapter          | Collects the day's requests, sends one CSV file at cut-off, processes the next-day result file; T+2 escalation for missing files | `enqueue(payment)`<br>`submitBatch()`<br>`processResultFile(file)`                                                         | NetCo file exchange, Kafka, PostgreSQL (`s5_biller`, batch row state)                     |
| Batch Scheduler           | Worker           | Timer that starts the daily NetCo submission and the later result pickup                                                         | `tick()`                                                                                                                   | NetCo Batch Adapter (`submitBatch`, `processResultFile`)                                  |

---

## S6 - Notification Subsystem

Realized by: `s6-notification` (features `notifications`, `outbox`, `messaging`), schema `s6_notification`; Kafka (outbox events).

| Element           | Type       | Responsibility                                                                                          | Provided Interface                                   | Required Interfaces                              |
| ----------------- | ---------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------ |
| Outbox Relay      | Worker     | Reads events written by the producing service in its local transaction and publishes them to the broker | `publishPending()`                                   | Outbox table (producing service's schema), Kafka |
| Event Consumer    | Worker     | Consumes completed/failed/pending-batch/batch-result/refund events and creates deduplicated tasks       | `onEvent(event)`                                     | Kafka, Notification Log (dedup key)              |
| Template Renderer | Component  | Builds the SMS and push text for each event                                                             | `render(template, data)`                             | None                                             |
| SMS & Push Sender | Adapter    | Delivers the message through the gateway                                                                | `sendSms(phone, text)`<br>`sendPush(deviceId, text)` | SMS & Push Gateway                               |
| Retry Handler     | Component  | Retries a failed send 3 times with backoff, then marks it undelivered without losing payment state      | `scheduleRetry(task)`<br>`markUndelivered(task)`     | Notification Log                                 |
| Notification Log  | Data store | Delivery status of every task in `s6_notification`                                                      | SQL                                                  | PostgreSQL (`s6_notification`)                   |

---

## S7 - Reconciliation & Reporting Subsystem

Realized by: `s7-reconciliation` (features `reconciliation`, `admin-analytics`), schema `s7_recon`.

| Element                  | Type       | Responsibility                                                                                                                                                        | Provided Interface          | Required Interfaces                                         |
| ------------------------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ----------------------------------------------------------- |
| Settlement File Importer | Worker     | Ingests and parses daily settlement files                                                                                                                             | `importFile(file)`          | Settlement Files, PostgreSQL (s7_recon)                     |
| Reconciliation Engine    | Module     | Compares settlement lines with its event-fed `ReconProjection` and flags differences (missing, amount or status mismatch, e.g. Failed locally but listed in the file) | `reconcile(date, billerId)` | `ReconProjection` (`s7_recon`), PostgreSQL (`s7_recon`)     |
| Report Generator         | Module     | Produces the reconciliation report for support to review                                                                                                              | `generateReport(date)`      | PostgreSQL (s7_recon)                                       |
| Admin Analytics          | Module     | Daily totals: payments, fees earned, commissions paid, failures per biller, with `asOf` and projection lag                                                            | `getDailyTotals(date)`      | `ReconProjection` (`s7_recon`); never reads S3 or S2 tables |
| S7 data store            | Data store | Settlement records, runs and discrepancies in `s7_recon`                                                                                                              | SQL                         | PostgreSQL (s7_recon)                                       |
| Reconciliation Scheduler | Worker     | Timer that starts the nightly settlement import                                                                                                                       | `tick()`                    | Settlement File Importer (`importFile`)                     |

---

## Shared Infrastructure

| Element    | Type            | Responsibility                                                                                                                                    | Provided Interface                            | Required Interfaces |
| ---------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------- |
| Kafka      | Message channel | Carries payment events, async biller results and Unknown re-query jobs                                                                            | `publish(topic, event)`<br>`subscribe(topic)` | None                |
| Cache      | Data store      | Non-authoritative cache of idempotency results, velocity counters, block flags and callback dedup IDs                                             | `get/put(key)`<br>`increment(key, ttl)`       | Redis               |
| PostgreSQL | Data store      | Ledger, wallets, payments, versioned catalog/config, audit log, outbox, durable idempotency, consumed event IDs, quotes, block state, retry state | SQL transactions                              | None                |

---

## External Elements

| Element                | Type            | Responsibility                                       | Provided Interface                   | Required Interfaces       |
| ---------------------- | --------------- | ---------------------------------------------------- | ------------------------------------ | ------------------------- |
| Simulated Card Gateway | External system | Validates mock cards and processes simulated top-ups | `authorize(card, amount)`            | None                      |
| ElectroCo              | External system | Electricity biller                                   | REST/JSON: inquiry, payment, status  | None                      |
| AquaCo                 | External system | Water biller                                         | SOAP-style XML: validate, pay        | None                      |
| TopUpNet               | External system | Mobile top-up biller                                 | REST/JSON: payment; webhook callback | PayLink callback endpoint |
| NetCo                  | External system | Internet biller                                      | CSV batch exchange                   | None                      |
| SMS & Push Gateway     | External system | Delivers SMS and push messages                       | `send(message)`                      | None                      |
| Settlement Files       | External system | Daily listing of payments each biller received       | File drop                            | None                      |

---

## Notes

- Interface names are logical operations; each is called over REST or in-process depending on whether the element shares a container (see the Level 2 diagram).

# Data Store Design

One PostgreSQL server holds seven schemas, `s1_access` through `s7_recon`; each is
owned by exactly one service's Prisma schema and migration history. The table
below names the logical store each category lives in, and the owning schema is
fixed by the deployment table above. No service reads or writes another
service's tables: S7 builds its own event-fed projection, and S2 Audit Trail
aggregates audit rows through read ports without writing them.

| Data                                                                     | Characteristics                                                                                                                                                                                                     | Store Type                                   | Rationale                                                                                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Accounts, wallets, KYC tier, authoritative block state                   | ACID; small hot rows; per-wallet row lock; materialized available/held projection is a rebuildable cache                                                                                                            | PostgreSQL (s2_account)                      | Supports 100 TPS without double-charge (QA1); authoritative block survives restarts; balances derived from ledger (FR-1..5, FR-21, C1, C9) |
| Ledger entries (hold, settle, release, top-up, refund, fee, commission)  | Append-only, immutable **double-entry** lines; exact decimal; ~13–15 rows/payment; indexed by wallet_id, ref, created_at                                                                                            | PostgreSQL (s2_account)                      | FR-5/C1; ~1,400 writes/s peak; zero-sum invariant checked after every commit (FR-31); no in-place balance mutation                         |
| Payments, lifecycle history, quotes, fee/commission records              | ACID; state-machine constrained by compare-and-set; idempotent reference; support lookup by ref; refund_deadline; derived closed                                                                                    | PostgreSQL (s3_payment)                      | FR-8,9,11,13,16,17,20,27; written in S3's own local transaction with its history, audit, outbox and idempotency rows (C7)                  |
| Biller catalog, services, input fields, versioned fee/promo/limit config | Low write, read-heavy; runtime editable; audited changes; effective-dated versions                                                                                                                                  | PostgreSQL (s3_payment, s4_fraud, s5_biller) | FR-6,7,16,24,C4,C10; admin edits affect only later quotes; locked quotes keep their version                                                |
| Audit log (money movements + admin actions)                              | Append-only; immutable; who/when/why/reason; 7-year compliance retention                                                                                                                                            | PostgreSQL (owning service schema)           | FR-25,C5,QA5; 100% coverage; audit in the owner's local transaction; S2 aggregates read-only; older rows compressed to cold storage        |
| Outbox events                                                            | Transactional append/poll; at-least-once publish marker; restart-safe                                                                                                                                               | PostgreSQL (producing service schema)        | Payment commit publishes events reliably for notifications/async flows (QA7,QA8); consumers dedup by event ID                              |
| Unknown retry state                                                      | Small mutable rows; due-time indexed; bounded 3 attempts; T+1 / T+2 deadlines                                                                                                                                       | PostgreSQL (s3_payment)                      | FR-13,QA7; restart-safe; 1/5/15 min re-query; NetCo escalation at T+2; bounded retries (QA8)                                               |
| **Durable idempotency records**                                          | Unique `(actor_type, actor, endpoint, key)`, payload hash, `IN_FLIGHT`/`COMPLETED`, stored response, `retention_until` (compliance retention, never a TTL); hash mismatch returns `409` with no stored conflict row | PostgreSQL (owning service schema)           | FR-10,C8,QA1; authoritative across Redis loss; claimed before work; refund replays return the stored response                              |
| **Callback intake and consumed event IDs**                               | Unique `(biller_id, event_id)`, nonce, `event_at`, payload hash, status `RECEIVED`/`CONSUMED`/`IGNORED`/`DISCREPANCY`, received_at, consumed_at                                                                     | PostgreSQL (s5_biller)                       | FR-14,FR-30,C8; intake row inserted once before `200`; financial effect only in the consuming service's own state-change transaction       |
| **Quote and fee-rule versions**                                          | Short-lived quote rows with 5-minute validity and version IDs                                                                                                                                                       | PostgreSQL (s3_payment)                      | FR-8,16,24,C10; prevents an admin edit repricing an already-quoted payment                                                                 |
| **Velocity block state**                                                 | Durable per-account block with expiry; Redis caches the flag only                                                                                                                                                   | PostgreSQL (s4_fraud)                        | FR-19; restart cannot silently unblock an account                                                                                          |
| Cached idempotency results, dedup IDs, velocity counters, block flags    | TTL / atomic increment; **non-authoritative**                                                                                                                                                                       | Cache (Redis)                                | FR-10,14,19; fast path only; loss never changes financial outcome                                                                          |
| Async payment/OTP/retry jobs                                             | Durable queue; at-least-once delivery; decoupled producers/consumers                                                                                                                                                | Kafka                                        | QA3,QA7,QA8; isolates biller/notification latency; carries outbox events, async biller results, retry triggers                             |
| NetCo batch rows and result files                                        | One row per collected payment with unique reference; file-level idempotency                                                                                                                                         | PostgreSQL (`s5_biller`) + file store        | FR-13,15,22; T+1 result, T+2 escalation; duplicate batch rows ignored                                                                      |
| Settlement records, discrepancy reports                                  | Batch ingest; read-heavy reporting; reconciled against S7's own event-fed `ReconProjection` for all four billers                                                                                                    | PostgreSQL (s7_recon)                        | FR-26,28; nightly import; no cross-schema read; support/admin report queries with `asOf` and lag                                           |
| Archived ledger/audit/settled data (>90 days)                            | Cold, compressed; audit retained 7 years; hot window ~7.5–19 GB; ~30–77 GB/year total                                                                                                                               | Object storage / s7_recon archive tier       | QA8; provision ≥40 GB — the 5-10 GB free tier is insufficient; active wallet history stays hot                                             |
| Notification delivery log                                                | Mutable status; dedup key `(event, channel)`; up to 4 attempts with backoff                                                                                                                                         | PostgreSQL (`s6_notification`)               | FR-22,23; ~33k alerts/day, ~220/s peak; undelivered after 4 attempts; payment state never affected                                         |

# PayLink Connector Catalog

Every interaction between architectural elements, grouped by the subsystem (S1 to S7) of the element that initiates it. The IDs (C-01 ... C-84) are the labels on the arrows of the Level 3 component diagrams in `c4/c4-l3-s1-access-security-gateway.puml`, `c4/c4-l3-s2-s3-s4-core-services.puml`, `c4/c4-l3-s5-biller-integration.puml`, `c4/c4-l3-s6-notification.puml`, and `c4/c4-l3-s7-reconciliation-reporting.puml`.

## Connector types

| Type          | Meaning                                                        |
| ------------- | -------------------------------------------------------------- |
| Local call    | Synchronous call between elements inside the same container    |
| REST call     | Synchronous request/response between containers over HTTP/JSON |
| Message       | Asynchronous publish/consume through Kafka                     |
| Data access   | Read/write to a database or the Redis cache                    |
| Webhook       | Asynchronous inbound callback from an external system          |
| External call | Call to an external system's own API or file exchange          |
| File drop     | Scheduled file exchange                                        |

---

## S1 - Access & Security Gateway

| ID   | Connector                     | Type       | From → To                                          | Protocol / Data                                              | Notes                                                                                                                   |
| ---- | ----------------------------- | ---------- | -------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| C-01 | Client request                | REST call  | Customer, Agent, Admin, Support → S1 HTTP API      | HTTPS / JSON: all user requests                              | TLS; single entry point                                                                                                 |
| C-02 | Authenticate and authorize    | Local call | S1 HTTP API → Auth & RBAC                          | `authenticate`, `authorize`: credentials, OTP, token, action | 2FA and role check before routing                                                                                       |
| C-03 | Account lookup                | REST call  | Auth & RBAC → S2 Account & Ledger                  | `getAccount`: account, role, tier                            | Used at login                                                                                                           |
| C-04 | OTP event                     | Message    | Auth & RBAC → S1 Outbox → Kafka                    | OTP delivery event                                           | Delivery handled by Notification, so login never waits on SMS; published through S1's outbox                            |
| C-05 | Route to service              | REST call  | S1 HTTP API → S3 Payment Orchestration             | HTTPS / JSON: inquiry, payment, refund and admin requests    | Only authorized requests pass                                                                                           |
| C-06 | Authorized reports and totals | REST call  | S1 HTTP API → S7 Report Generator, Admin Analytics | HTTPS / JSON: report and daily-total queries (admin/support) | Auth & RBAC checked first (C-02); only authorized admin/support requests pass; read-only                                |
| C-07 | Biller callback               | Webhook    | TopUpNet → S1 HTTP API                             | HTTPS: exact raw body + signature, nonce, timestamp headers  | The only way in for external callbacks; duplicates possible; ack after durable intake                                   |
| C-08 | Verify signature              | Local call | Webhook Ingress → Auth & RBAC (key material)       | Signature over raw body, timestamp skew, nonce               | Rejects unsigned or replayed calls before any persistence                                                               |
| C-09 | Persist and forward callback  | REST call  | Webhook Ingress → S5 Biller Integration Router     | `handleCallback(envelope)`: verified raw body                | S5 inserts one durable `(biller_id,event_id)` row plus outbox before the `200`; result reaches S3 asynchronously (C-33) |
| C-78 | Route callback                | Local call | S1 HTTP API → Webhook Ingress                      | `receiveCallback(payload, signature)`                        | Callbacks enter through the S1 HTTP API, then reach Webhook Ingress                                                     |

---

## S2 - Account & Ledger Subsystem

| ID | Connector | Type | From → To | Protocol / Data | Notes |
| ----- | --------------------------- | ------------- | --------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| C-10 | Post ledger entry | Local call | Accounts & Wallet → Ledger | `postEntry`, `getBalances` | Balances only through the ledger (FR-5) |
| C-11 | Card top-up | Local call | Accounts & Wallet → Card Gateway Client | `authorizeTopUp(card, amount)` | |
| C-12 | Audit account actions | Local call | Accounts & Wallet → Audit Trail | `record(actor, action, reason, entity)` | Who, when, why |
| C-13 | Account storage | Data access | Accounts & Wallet → PostgreSQL (`s2_account`) | SQL: customers, agents, tiers, blocks | |
| C-14 | Audit money movement | Local call | Ledger → Audit Trail | `record(...)` | 100% of movements (QA5), same local transaction as the ledger effect (C7) |
| C-15 | Ledger storage | Data access | Ledger → PostgreSQL (`s2_account`) | SQL: append entries, read balances | Same transaction as the audit record |
| C-16 | Card gateway call | External call | Card Gateway Client → Simulated Card Gateway | HTTPS / JSON: card, amount | Simulated in test and CI |
| C-17 | Audit storage | Data access | Audit Trail → PostgreSQL (`s2_account`) | SQL: audit records | Append-only |
| C-18 | Wallet and account requests | Local call | HTTP API → Accounts & Wallet | `register`, `topUp`, `getBalance`, `blockAccount`, `creditRefund` | |
| C-18a | Refund request and decision | REST call | S1 HTTP API → S3 Payment Orchestration | `/payments/{paymentRef}/refunds`, `/refunds/{refundRequestId}/approve`, `/refunds/{refundRequestId}/reject` | S3 owns the refund lifecycle and outbox; S2 only posts the ledger credit |

---

## S3 - Payment Orchestration Subsystem

| ID   | Connector                  | Type        | From → To                                            | Protocol / Data                                                      | Notes                                                                                             |
| ---- | -------------------------- | ----------- | ---------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| C-19 | Payment requests           | Local call  | HTTP API → Payment Processing                        | `inquire`, `pay`, `getPayment`, `searchPayments`                     |                                                                                                   |
| C-20 | Idempotency check          | Local call  | Payment Processing → Idempotency Store               | `get(key)`, `put(key, result, hash)`                                 | Durable record inserted in the payment commit; same key returns the original result (FR-10)       |
| C-21 | Fraud check                | REST call   | Payment Processing → Fraud Check Pipeline            | `check(paymentContext)`                                              | Before any hold                                                                                   |
| C-22 | Fee calculation            | Local call  | Payment Processing → Fees & Commissions              | `calculateFee`, `calculateCommission`                                |                                                                                                   |
| C-23 | Resolve biller             | REST call   | Payment Processing → Biller Catalog                  | biller, service, input fields                                        |                                                                                                   |
| C-24 | Lifecycle transition       | Local call  | Payment Processing → Payment State Machine           | `transition(payment, event)`                                         | Illegal transitions rejected                                                                      |
| C-25 | Hold, settle, release      | REST call   | Payment Processing → Ledger                          | `holdFunds`, `settleHold`, `releaseHold`, fee and commission entries | Hold before biller call (FR-12); settle/release in a later atomic commit guarded by dedup         |
| C-26 | Biller inquiry and payment | REST call   | S3 Payment Processing → S5 Biller Integration Router | `inquire`, `pay`: unique reference, amount                           | 10 s timeout for live billers; NetCo exempt; isolated per biller                                  |
| C-27 | Payment storage            | Data access | Payment Processing → PostgreSQL (`s3_payment`)       | SQL: payment, history, idempotency, retry state, outbox              | One local commit in S3 (C7); ledger and audit commit in S2's own local transaction as a saga step |
| C-28 | Idempotency storage        | Data access | Idempotency Store → Cache                            | Redis: cached key and response                                       | Cache only; PostgreSQL record from C-20/C-27 is authoritative                                     |
| C-29 | Fee rules                  | Data access | Fees & Commissions → PostgreSQL (`s3_payment`)       | SQL: fee and promotion config                                        | Editable at runtime (FR-24)                                                                       |
| C-30 | Re-query status            | REST call   | S3 Unknown Resolver → S5 Biller Integration Router   | `queryStatus(reference)`                                             | After 1, 5 and 15 minutes                                                                         |
| C-31 | Apply re-query result      | Local call  | Unknown Resolver → Payment Processing                | `applyResult`                                                        |                                                                                                   |
| C-32 | Due re-query tick          | Local call  | Scheduler → Unknown Resolver                         | `runDue()`                                                           | Starts re-queries that are due; bounded retries (QA8)                                             |
| C-33 | Async biller result        | Message     | Kafka → Async Result Listener                        | TopUpNet and NetCo results                                           |                                                                                                   |
| C-34 | Apply async result         | Local call  | Async Result Listener → Payment Processing           | `applyResult`                                                        | Duplicates ignored                                                                                |
| C-75 | Schedule re-query          | Local call  | Payment Processing → Unknown Resolver                | `scheduleRequery(paymentRef)`                                        | Called when a payment times out and becomes Unknown (FR-13)                                       |
| C-76 | Retry state                | Data access | Unknown Resolver → PostgreSQL (`s3_payment`)         | SQL: attempt number, next due time                                   | Survives restarts                                                                                 |
| C-79 | Edit fees and promotions   | Local call  | HTTP API → Fees & Commissions                        | `editFeeRules`, `editPromotion`                                      | Admin, no redeploy (FR-24)                                                                        |
| C-81 | Audit fee changes          | Data access | Fees & Commissions → PostgreSQL (`s3_payment`)       | SQL: audit row in the same local transaction                         | Admin actions audited in S3's own schema (FR-25)                                                  |

---

## S4 - Fraud & Risk Control Subsystem

| ID   | Connector              | Type        | From → To                                           | Protocol / Data                                   | Notes                                                                                                                    |
| ---- | ---------------------- | ----------- | --------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| C-35 | Run blocked check      | Local call  | Fraud Check Pipeline → Blocked Account Check        | `apply(context)`                                  | First in order                                                                                                           |
| C-36 | Run limit check        | Local call  | Fraud Check Pipeline → Amount & Tier Limit Check    | `apply(context)`                                  |                                                                                                                          |
| C-37 | Run velocity check     | Local call  | Fraud Check Pipeline → Velocity Check               | `apply(context)`                                  |                                                                                                                          |
| C-38 | Blocked status         | REST call   | Blocked Account Check → Accounts & Wallet           | `isBlocked`                                       |                                                                                                                          |
| C-39 | Tier lookup            | REST call   | Amount & Tier Limit Check → Accounts & Wallet       | `getTier`                                         |                                                                                                                          |
| C-40 | Daily total and limits | Data access | Amount & Tier Limit Check → PostgreSQL (`s4_fraud`) | SQL: atomic daily allowance counter, limit config | Locked per-customer counter, not a read-then-write query, so concurrent payments cannot exceed the limit                 |
| C-41 | Velocity counter       | Data access | Velocity Check → Cache                              | Redis: increment with 60 s expiry                 | 6th accepted attempt in rolling 60 s triggers the durable block; replays excluded                                        |
| C-42 | Velocity block         | Data access | Velocity Check → PostgreSQL (`s4_fraud`)            | `VelocityBlock` insert                            | S4 persists its own 10-minute velocity block and S4 audit row; Redis holds only a cached flag. Manual blocks stay in S2. |
| C-80 | Edit limits            | Local call  | HTTP API → Fraud Check Pipeline                     | `updateLimits(limits)`                            | Admin, no redeploy (FR-24)                                                                                               |
| C-82 | Audit limit changes    | Data access | Fraud Check Pipeline → PostgreSQL (`s4_fraud`)      | SQL: audit row in the same local transaction      | Admin actions audited in S4's own schema (FR-25)                                                                         |

---

## S5 - Biller Catalog & Integration Subsystem

| ID   | Connector             | Type          | From → To                                          | Protocol / Data                                             | Notes                                                                              |
| ---- | --------------------- | ------------- | -------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| C-43 | Catalog requests      | REST call     | HTTP API → Biller Catalog                          | `listBillers`, `getFields`, `upsertBiller`, `disableBiller` |                                                                                    |
| C-44 | Catalog storage       | Data access   | Biller Catalog → PostgreSQL (`s5_biller`)          | SQL: billers, services, fields                              |                                                                                    |
| C-45 | Audit catalog changes | Data access   | Biller Catalog → PostgreSQL (`s5_biller`)          | SQL: audit row in the same local transaction                | Admin actions audited in S5's own schema                                           |
| C-46 | Guarded execution     | Local call    | Biller Integration Router → Resilience Guard       | `execute(billerId, call)`                                   | Per-biller timeout and circuit breaker                                             |
| C-47 | ElectroCo dispatch    | Local call    | Router → ElectroCo Client                          | `inquire`, `pay`, `queryStatus`                             |                                                                                    |
| C-48 | AquaCo dispatch       | Local call    | Router → AquaCo Client                             | `inquire`, `pay`, `queryStatus`                             |                                                                                    |
| C-49 | TopUpNet dispatch     | Local call    | Router → TopUpNet Client                           | `pay`, `queryStatus`, `handleCallback`                      |                                                                                    |
| C-50 | NetCo dispatch        | Local call    | Router → NetCo Batch Client                        | `enqueue(payment)`                                          |                                                                                    |
| C-51 | ElectroCo API         | External call | ElectroCo Client → ElectroCo                       | REST/JSON: meter number, bill or error object               | Immediate response                                                                 |
| C-52 | AquaCo API            | External call | AquaCo Client → AquaCo                             | SOAP-style XML over HTTP: validate, then exact amount       |                                                                                    |
| C-53 | TopUpNet API          | External call | TopUpNet Client → TopUpNet                         | REST/JSON, non-blocking                                     | Final result by callback                                                           |
| C-54 | Callback dedup        | Data access   | TopUpNet Client → PostgreSQL (`s5_biller`) / Cache | Durable `(biller_id, event_id)`; Redis fast path            | Second "success" ignored across restarts; stale status checked against Section 2.5 |
| C-55 | TopUpNet result       | Message       | TopUpNet Client → S5 Outbox → Kafka                | Final payment result                                        | Written in the intake transaction; relayed by S5's own outbox; consumed by C-33    |
| C-56 | NetCo batch file      | File drop     | NetCo Batch Client → NetCo                         | CSV: the day's requests at the scheduled time               | No timeout; result on a later day                                                  |
| C-57 | NetCo result          | Message       | NetCo Batch Client → S5 Outbox → Kafka             | Batch result                                                | Written with the batch result; relayed by S5's own outbox; consumed by C-33        |
| C-83 | Daily batch trigger   | Local call    | Batch Scheduler → NetCo Batch Client               | `submitBatch`, `processResultFile`                          | Starts the daily send and the later result pickup                                  |

---

## S6 - Notification Subsystem

| ID   | Connector           | Type          | From → To                                              | Protocol / Data                                                               | Notes                                                                                      |
| ---- | ------------------- | ------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| C-58 | Read pending events | Data access   | Outbox Relay → PostgreSQL (producing service's schema) | SQL: unpublished outbox rows                                                  | Each producing service relays its own outbox; rows are written in its business transaction |
| C-59 | Publish events      | Message       | Outbox Relay → Kafka                                   | Completion, failure, unknown, pending-batch, batch-result, refund, OTP events | No event lost (at-least-once); consumers dedup by event ID                                 |
| C-60 | Consume event       | Message       | Kafka → Event Consumer                                 | Payment and OTP events                                                        | Dedup per `(event, channel)`                                                               |
| C-61 | Render message      | Local call    | Event Consumer → Template Renderer                     | `render(template, data)`                                                      |                                                                                            |
| C-62 | Record task         | Data access   | Event Consumer → Notification Log                      | SQL: notification task with `(event, channel)` dedup key                      | Duplicate events create no second task                                                     |
| C-63 | Send message        | Local call    | Event Consumer → SMS & Push Sender                     | `sendSms`, `sendPush`                                                         |                                                                                            |
| C-64 | Gateway call        | External call | SMS & Push Sender → SMS & Push Gateway                 | HTTPS / API: message                                                          | Provider may be down                                                                       |
| C-65 | Report failure      | Local call    | SMS & Push Sender → Retry Handler                      | `scheduleRetry(task)`                                                         |                                                                                            |
| C-66 | Retry send          | Local call    | Retry Handler → SMS & Push Sender                      | Re-send                                                                       | 4 attempts total (3 retries) with backoff                                                  |
| C-67 | Update status       | Data access   | Retry Handler → Notification Log                       | SQL: delivered or undelivered                                                 | Payment state is never affected                                                            |
| C-77 | Poll outbox         | Local call    | Scheduler → Outbox Relay                               | `publishPending()`                                                            | Timer in S6 starts each poll                                                               |

---

## S7 - Reconciliation & Reporting Subsystem

| ID   | Connector              | Type        | From → To                                       | Protocol / Data                                       | Notes                                                 |
| ---- | ---------------------- | ----------- | ----------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------- |
| C-68 | Settlement file        | File drop   | Settlement Files → Settlement File Importer     | File: payments each biller received                   | Daily                                                 |
| C-69 | Store settlement data  | Data access | Importer → PostgreSQL (s7_recon)                | SQL / files                                           |                                                       |
| C-70 | Start reconciliation   | Local call  | Importer → Reconciliation Engine                | `reconcile(date, billerId)`                           |                                                       |
| C-71 | Read recorded payments | Data access | Reconciliation Engine → PostgreSQL (`s7_recon`) | SQL, read-only: event-fed `ReconProjection`           | Never reads S3 or S2 tables                           |
| C-72 | Store discrepancies    | Data access | Reconciliation Engine → PostgreSQL (s7_recon)   | SQL: flagged differences                              | For support to review                                 |
| C-73 | Report data            | Data access | Report Generator → PostgreSQL (s7_recon)        | SQL                                                   |                                                       |
| C-74 | Daily totals           | Data access | Admin Analytics → PostgreSQL (`s7_recon`)       | SQL, read-only: payments, fees, commissions, failures | Built from S7's own projection, never S3 or S2 tables |
| C-84 | Nightly run            | Local call  | Scheduler → Settlement File Importer            | `importFile`                                          | Starts the nightly import                             |

- [`c4/c4-l3-s1-access-security-gateway.puml`](c4/c4-l3-s1-access-security-gateway.puml)
- [`c4/c4-l3-s2-s3-s4-core-services.puml`](c4/c4-l3-s2-s3-s4-core-services.puml)
- [`c4/c4-l3-s5-biller-integration.puml`](c4/c4-l3-s5-biller-integration.puml)
- [`c4/c4-l3-s6-notification.puml`](c4/c4-l3-s6-notification.puml)
- [`c4/c4-l3-s7-reconciliation-reporting.puml`](c4/c4-l3-s7-reconciliation-reporting.puml)

# Style Fit Matrix

| Subsystem                         | Dominant QAs                           | Client-Server | Layered | Modular Monolithic | Microservice | Pipe & Filter | Messaging | Event Driven | Hexagonal + Modular Design |
| --------------------------------- | -------------------------------------- | ------------: | ------: | -----------------: | -----------: | ------------: | --------: | -----------: | -------------------------: |
| S1 - Access & Security Gateway    | Security, Performance                  |         ●●●●● |   ●●●○○ |              ●●○○○ |        ●●○○○ |         ●○○○○ |     ●●○○○ |        ●○○○○ |                      ●●○○○ |
| S2 - Account & Ledger             | Correctness, Auditability, Performance |         ●●●○○ |   ●●●●○ |              ●●●●● |        ●●○○○ |         ●○○○○ |     ●○○○○ |        ●●○○○ |                      ●●●○○ |
| S3 - Payment Orchestration        | Correctness, Performance, Reliability  |         ●●●○○ |   ●●●●○ |              ●●●●● |        ●●○○○ |         ●○○○○ |     ●●●○○ |        ●●●○○ |                      ●●●○○ |
| S4 - Fraud & Risk Control         | Correctness, Modifiability             |         ●●○○○ |   ●●●○○ |              ●●●○○ |        ●○○○○ |         ●●●●● |     ●○○○○ |        ●○○○○ |                      ●●○○○ |
| S5 - Biller Catalog & Integration | Modifiability, Resilience, Reliability |         ●●●○○ |   ●●●○○ |              ●●●○○ |        ●●●○○ |         ●○○○○ |     ●●●○○ |        ●●○○○ |                      ●●●●● |
| S6 - Notification                 | Reliability, Cost efficiency           |         ●●○○○ |   ●●○○○ |              ●●○○○ |        ●●●○○ |         ●○○○○ |     ●●●●● |        ●●●●● |                      ●●●○○ |
| S7 - Reconciliation & Reporting   | Auditability, Correctness              |         ●●●○○ |   ●●●○○ |              ●●●●○ |        ●●○○○ |         ●●●○○ |     ●●○○○ |        ●●○○○ |                      ●●○○○ |

# PayLink Subsystem Design Details

## S1 - Access & Security Gateway

### Justification Table

| Req                              | How Client-Server satisfies it                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1, FR-20, FR-21, FR-24, FR-29 | Single entry point authenticates with 2FA, enforces default-deny RBAC, and routes client/admin/support requests                                                                  |
| FR-14, FR-30, QA9                | Webhook Ingress verifies signature, nonce and timestamp, durably inserts the event + outbox and returns `200`; async processing consumes it once in the state-change transaction |
| QA2, BD3                         | Stateless gateway terminates TLS, rate limits and routes; scales horizontally at the edge                                                                                        |

### Trade-offs & mitigations

| Weakness                                   | Mitigation                                                             |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| Gateway is bottleneck/single failure point | Stateless instances, load balancing, health checks, short timeouts     |
| Extra network hop adds latency             | Thin gateway (auth/routing only), keep-alive/connection pooling        |
| Central authz misconfig can expose routes  | Default-deny RBAC, explicit route policies, C-06 admin/support scoping |

### Diagram

See [`style/s1-access-security-gateway.puml`](style/s1-access-security-gateway.puml).

## S2 - Account & Ledger Subsystem

### Justification Table

| Req                          | How Modular Monolith + Layered satisfies it                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1..4, FR-21, FR-27, FR-31 | Accounts & Wallet owns identity, tier, durable block state, top-ups and refund ledger credits; Payment Orchestration owns the refund lifecycle; in-process ledger calls |
| FR-5, FR-12, C1, C3          | Ledger enforces immutable double-entry lines and hold/settle/release; balances derived, zero-sum checked (FR-31)                                                        |
| FR-25, QA5                   | Audit Trail records who/when/why/reason in the same atomic transaction, retained 7 years                                                                                |
| QA1, QA2                     | In-process module calls + ACID DB allow per-wallet row locking and short transactions at 100 TPS                                                                        |

### Trade-offs & mitigations

| Weakness                          | Mitigation                                                                 |
| --------------------------------- | -------------------------------------------------------------------------- |
| Monolith module coupling can grow | Strict module boundaries/interfaces, no cross-module table writes          |
| Ledger append-only growth         | Hot indexes, materialized balance projection, archive >90d cold data (QA8) |
| Single DB write contention        | Per-wallet row lock, short tx, connection pooling, avoid full-ledger scans |

### Diagram

See [`style/s2-account-ledger.puml`](style/s2-account-ledger.puml).

## S3 - Payment Orchestration Subsystem

### Justification Table

| Req                      | How Modular Monolith + Layered satisfies it                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| FR-8, FR-9, FR-16, FR-17 | Payment Processing orchestrates quoted inquiry/pay, fee-version lock and commission in-process                        |
| FR-10, QA1               | Durable PostgreSQL idempotency is authoritative; the unique insert claims the key before work and Redis is cache only |
| FR-11, C2                | Payment State Machine uses compare-and-set for Section 2.5 transitions, including concurrent callbacks                |
| FR-12, FR-13, QA7        | Holds before biller call; Unknown Resolver owns 1/5/15 min re-queries, T+1 and T+2 escalation                         |
| FR-31, QA2               | One local ACID commit for payment/history/audit/outbox/idempotency/retry; ledger moves as an idempotent saga step     |

### Trade-offs & mitigations

| Weakness                           | Mitigation                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| Orchestrator can become god module | Keep domain rules in state machine/ledger/fees; orchestration only coordinates         |
| Sync biller calls risk latency     | 10s timeout, circuit breaker in S5 Biller Integration, Unknown async resolution        |
| Complex tx boundary                | Local ACID commit plus `(sagaId, step)` money steps; async via the outbox after commit |

### Diagram

See [`style/s3-payment-orchestration.puml`](style/s3-payment-orchestration.puml).

## S4 - Fraud & Risk Control Subsystem

### Justification Table

| Req                     | How Pipe & Filter satisfies it                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| FR-18                   | Amount & Tier Limit Filter rejects out-of-range and single/daily violations using an atomic per-customer counter |
| FR-19                   | Velocity Filter counts accepted attempts in a rolling 60 s; the 6th blocks for 10 min with durable state         |
| FR-21, blocked accounts | Blocked Account Filter rejects blocked users early in the pipeline                                               |
| FR-24, QA4              | Configurable filter chain/order allows runtime limit updates and new checks without changing orchestration       |

### Trade-offs & mitigations

| Weakness                                 | Mitigation                                                                        |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| Pipeline adds per-payment checks latency | Redis-cached velocity counter, atomic DB daily allowance, short-circuit on reject |
| Filter ordering bugs change behavior     | Fixed documented order, unit tests per filter + pipeline integration tests        |
| Shared state between filters             | Pass immutable context; writes only through explicit interfaces (block/counters)  |

### Diagram

See [`style/s4-fraud-risk-control.puml`](style/s4-fraud-risk-control.puml).

## S5 - Biller Catalog & Integration Subsystem

### Justification Table

| Req          | How Hexagonal + Modular satisfies it                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------- |
| FR-15        | Four billers each have an adapter (REST, SOAP XML, async callback, CSV batch); `GasCo` adds only an adapter |
| FR-6, FR-7   | Biller Catalog owns biller/service metadata and required input fields; runtime enable/disable               |
| QA3, QA4     | Ports/adapters isolate biller changes; Resilience Guard gives per-biller timeout/circuit breaker/bulkhead   |
| FR-14, FR-30 | Signed callbacks are verified at ingress and published once by durable event ID; S3 owns Unknown resolution |

### Trade-offs & mitigations

| Weakness                      | Mitigation                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------- |
| More adapter code/maintenance | Shared port interface, contract tests per adapter, mock billers in CI            |
| Async flows harder to trace   | Correlation/reference IDs, outbox/broker events, audit/payment history           |
| Batch biller delays finality  | Explicit pending/batch states, reconciliation, user notification on later result |

### Diagram

See [`style/s5-biller-integration.puml`](style/s5-biller-integration.puml).

## S6 - Notification Subsystem

### Justification Table

| Req        | How Messaging / Event Driven satisfies it                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| FR-22      | Consumes completed/failed/pending-batch/batch-result/refund (and OTP) events; dedups per `(event, channel)` and sends SMS/push |
| FR-23, QA7 | Retry Handler makes 4 attempts total (3 retries) with backoff, then marks undelivered without changing payment state           |
| QA8        | Async worker decouples slow SMS/push gateway from payment path; bounded retries control cost                                   |
| C-59/C-60  | Outbox + broker provide at-least-once delivery; notification log dedups and tracks task status                                 |

### Trade-offs & mitigations

| Weakness                          | Mitigation                                                                       |
| --------------------------------- | -------------------------------------------------------------------------------- |
| At-least-once can duplicate sends | Idempotent notification task IDs/provider dedup where possible; log status       |
| Eventual notification delay       | Fast broker polling/consumers, monitor lag, prioritize completion/failure events |
| External gateway outage           | 3 retries with backoff, undelivered status, ops alerting                         |

### Diagram

See [`style/s6-notification.puml`](style/s6-notification.puml).

## S7 - Reconciliation & Reporting Subsystem

### Justification Table

| Req   | How Modular Monolith + Batch Pipeline satisfies it                                                                                               |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-26 | File Importer ingests daily files for all four billers; Reconciliation Engine flags discrepancies including stale successes on released payments |
| FR-28 | Admin Analytics computes daily totals (payments, fees, commissions, failures per biller) from recorded data                                      |
| QA5   | Read-only comparison against PostgreSQL preserves auditability; discrepancy reports support review                                               |
| QA8   | Nightly batch and cold/archive store control cost; no hot-path impact on payment processing                                                      |

### Trade-offs & mitigations

| Weakness                                 | Mitigation                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| Batch detects issues late                | Near-real-time alerts for critical mismatches can be added later; daily report is baseline |
| Large settlement files strain import     | Stream/chunk import, idempotent file processing, indexed reconciliation keys               |
| Read-only reporting queries can be heavy | Indexed read queries, off-peak schedule, reporting projections if needed                   |

### Diagram

See [`style/s7-reconciliation-reporting.puml`](style/s7-reconciliation-reporting.puml).
