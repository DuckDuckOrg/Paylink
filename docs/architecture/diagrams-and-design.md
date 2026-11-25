# PayLink Architecture and Diagrams

This document contains architecture diagrams and design artifacts moved from `docs/requirements.md` for Phase 1 packaging.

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

| Number                                                                     | What kind of problem?                                                                                   | Architectural response                                                                                                                                                                                                         | Dominant pattern / style                                          |
| :------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| **100 TPS peak** (6,000 req/min)                                           | **A concurrency & lock-contention problem**, not a raw bandwidth problem (~3.2 Mbps)                    | Use fine-grained per-wallet locking, connection pooling, and non-blocking I/O so concurrent requests on different wallets execute in parallel without double-charging                                                          | Modular Monolith / Layered Clean Architecture                     |
| **~1,400 writes/s peak** (ledger + audit + holds)                          | **A transactional write & consistency problem** on a single relational database                         | Keep hold/settle/fee/commission/audit/outbox/idempotency in short per-payment transactions; index by wallet, reference and due_at; per-wallet row lock; materialized balance is a rebuildable cache, never the source of truth | Append-Only Double-Entry Ledger (data pattern) + Modular Monolith |
| **4 external billers** (3 live, 1 CSV batch) with slow/unreliable networks | **A latency & cascading-failure problem**. Blocking threads on a hanging biller stalls the whole server | Isolate each biller behind its own timeout (10 s live, none for NetCo), connection pool and circuit breaker; move `Unknown` timeouts and batch results to background workers                                                   | Ports & Adapters (Hexagonal) + Bulkhead Isolation                 |
| **~33,000 alerts/day** (~220/s peak SMS + push)                            | **An asynchronous side-effect problem**. Waiting on SMS/push gateways slows down payment completion     | Persist notification tasks in an outbox inside the payment transaction, dedup by `(event, channel)`, and dispatch with 3-retry exponential backoff workers                                                                     | Transactional Outbox + Worker Queue                               |
| **T+1/T+2 NetCo finality**                                                 | **A working-capital and customer-communication problem**: funds stay held for up to two days            | Explicit `PendingBatch` state, max hold T+2 with support escalation, notifications on submit and final result, and batch reconciliation against the result file                                                                | Scheduled Batch + Explicit State                                  |
| **~30–77 GB/year** append-only ledger & audit data                         | **A long-term storage growth problem** — the 5–10 GB free tier is insufficient                          | Provision ≥40 GB, keep a 90-day hot window (~7.5–19 GB), and move older compressed data to object storage while retaining 7-year audit records                                                                                 | Cold/Hot Tiered Storage                                           |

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

| ID     | Subsystem                                  | Included Modules / Components                              | Responsibility                                                                                                                                                                                               | Dominant QA                            | FRs                                                                |
| :----- | :----------------------------------------- | :--------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- | :----------------------------------------------------------------- |
| **S1** | **Access & Security Gateway**              | API Gateway, Auth & RBAC, Webhook Ingress                  | Authenticates with 2FA, enforces default-deny RBAC, rate-limits traffic, and verifies signed callbacks (signature, nonce, timestamp)                                                                         | Security, Performance                  | FR-1, FR-14, FR-20, FR-21, FR-24, FR-29, FR-30                     |
| **S2** | **Account & Ledger Subsystem**             | Accounts and Wallet, Audit Trail                           | Manages customers, agents, KYC levels, wallets, double-entry ledger, two-phase holds/releases, top-ups, refunds, durable block state and `who/when/why` audit logs                                           | Correctness, Auditability, Performance | FR-1, FR-2, FR-3, FR-4, FR-5, FR-12, FR-21, FR-25, FR-27, FR-31    |
| **S3** | **Payment Orchestration Subsystem**        | Payment Processing, Fees and Commissions, Unknown Resolver | Drives the Section 2.5 state machine with compare-and-set, enforces durable idempotency, runs quoted inquiries, computes promotions/commissions, owns Unknown resolution and support lookup                  | Correctness, Performance, Reliability  | FR-8, FR-9, FR-10, FR-11, FR-13, FR-16, FR-17, FR-20, FR-24, FR-31 |
| **S4** | **Fraud & Risk Control Subsystem**         | Fraud Checks (Rule Chain)                                  | Executes a configurable Chain of Responsibility checking blocked accounts, atomic single/daily KYC limits, and velocity abuse (6th attempt in 60s → 10 min block)                                            | Correctness, Modifiability             | FR-18, FR-19, FR-24                                                |
| **S5** | **Biller Catalog & Integration Subsystem** | Biller Catalog, Biller Integration Hub                     | Manages runtime biller/service metadata and isolates biller protocols (`ElectroCo`, `AquaCo`, `TopUpNet`, `NetCo`) with per-biller circuit breakers/timeouts and async/batch listeners; no Unknown ownership | Modifiability, Resilience, Reliability | FR-6, FR-7, FR-14, FR-15                                           |
| **S6** | **Notification Subsystem**                 | Notifications, Transactional Outbox                        | Consumes completion/failure/batch/refund events, deduplicates per `(event, channel)`, and dispatches SMS and push only with 3-retry exponential backoff                                                      | Reliability, Cost efficiency           | FR-22, FR-23                                                       |
| **S7** | **Reconciliation & Reporting Subsystem**   | Reconciliation Engine, Admin Analytics                     | Performs nightly comparisons against settlement files for all four billers to flag discrepancies and aggregates daily totals (payments, fees, commissions, failures)                                         | Auditability, Correctness              | FR-26, FR-28                                                       |

# C4 Diagram Level 2

See [`c4/c4-l2-container.puml`](c4/c4-l2-container.puml).

# Traceability Matrix

## Subsystem → container mapping

| ID  | Subsystem                              | Realized by (Level 2 containers)                                             |
| --- | -------------------------------------- | ---------------------------------------------------------------------------- |
| S1  | Access & Security Gateway              | API Gateway                                                                  |
| S2  | Account & Ledger Subsystem             | PayLink Core Service (Accounts & Wallet, Audit Trail), Core Database         |
| S3  | Payment Orchestration Subsystem        | PayLink Core Service (Payment Processing, Fees & Commissions), Cache (Redis) |
| S4  | Fraud & Risk Control Subsystem         | PayLink Core Service (Fraud Checks), Cache (Redis)                           |
| S5  | Biller Catalog & Integration Subsystem | PayLink Core Service (Biller Catalog), Biller Integration Hub                |
| S6  | Notification Subsystem                 | Notification Worker, Message Broker (outbox)                                 |
| S7  | Reconciliation & Reporting Subsystem   | Reconciliation Service, Reconciliation Store                                 |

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
| FR-27 Refund                | ○   | ●   | ○   |     |     | ○   |     |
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

# PayLink Architectural Elements Catalog

One catalog per subsystem (S1 to S7 from the First-Level Decomposition), followed by shared infrastructure and external elements.

Types used: Server component, Module, Filter, Adapter, Worker, Data store, Message channel, External system.

---

## S1 - Access & Security Gateway

Realized by: API Gateway container.

| Element         | Type             | Responsibility                                                                                                                                | Provided Interface                                             | Required Interfaces                                                                                       |
| --------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| API Gateway     | Server component | Single entry point for the app, agent terminals, admin and support tools and for external callbacks; TLS termination, routing, rate limiting  | `route(request)`                                               | Auth & RBAC, Webhook Ingress, Core API, Report Generator, Admin Analytics                                 |
| Auth & RBAC     | Server component | Login, 2FA verification, token issue/validation/revocation, default-deny RBAC and step-up checks per Section 2.3                              | `authenticate(credentials, otp)`<br>`authorize(token, action)` | Accounts & Wallet (`getAccount`), Notification events (OTP delivery), Audit Trail                         |
| Webhook Ingress | Server component | Receives TopUpNet callbacks, verifies the signature over the exact raw body, nonce freshness and timestamp skew, inserts the durable `(biller_id, event_id)` intake row plus outbox event, returns `200` after intake and rejects malformed calls | `receiveCallback(rawBody, signature, nonce, timestamp)` | Auth & RBAC (key material), Core Database (durable `BILLER_EVENT` intake and nonce uniqueness), Outbox / Message Broker (async processing) |

---

## S2 - Account & Ledger Subsystem

Realized by: PayLink Core Service (Accounts & Wallet, Audit Trail modules), Core Database.

| Element             | Type    | Responsibility                                                                                                          | Provided Interface                                                                                                                                                                                                       | Required Interfaces                                                      |
| ------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Accounts & Wallet   | Module  | Customers, agents, KYC tier (Basic 5,000 / Verified 30,000 EGP), wallets, top-ups, durable block/unblock state, refunds | `register(customer)`<br>`upgradeTier(customerId)`<br>`getBalance(walletId)`<br>`getHistory(walletId)`<br>`topUp(walletId, source, amount)`<br>`blockAccount(id, reason)`<br>`unblockAccount(id)`<br>`refund(paymentRef)` | Ledger, Card Gateway Client, Audit Trail, Account tables (Core Database) |
| Ledger              | Module  | Immutable ledger entries; balances (available, held) derived from entries; two-phase hold, settle and release           | `postEntry(entry)`<br>`holdFunds(walletId, amount, ref)`<br>`settleHold(ref)`<br>`releaseHold(ref)`<br>`getBalances(walletId)`                                                                                           | Ledger tables (Core Database), Audit Trail                               |
| Card Gateway Client | Adapter | Calls the simulated card gateway for card top-ups                                                                       | `authorizeTopUp(card, amount)`                                                                                                                                                                                           | Simulated Card Gateway                                                   |
| Audit Trail         | Module  | Records who, when and why for every money movement and admin action; supports search                                    | `record(actor, action, reason, entity)`<br>`search(filter)`                                                                                                                                                              | Audit tables (Core Database)                                             |

---

## S3 - Payment Orchestration Subsystem

Realized by: PayLink Core Service (Payment Processing, Fees & Commissions modules), Cache (Redis).

| Element               | Type             | Responsibility                                                                                                                                       | Provided Interface                                                                                                        | Required Interfaces                                                                                                                                        |
| --------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Payment Processing    | Module           | Orchestrates inquiry and payment: idempotency, fraud check, fee, hold, biller call, settle or release; consumes verified callback events in the state-change transaction; payment lookup for support | `inquire(billerId, serviceId, fields)`<br>`pay(request, idempotencyKey)`<br>`getPayment(ref)`<br>`searchPayments(filter)` | Idempotency Store, Fraud Check Pipeline, Fees & Commissions, Ledger, Biller Catalog, Biller Integration Hub, Payment State Machine, Payment tables, Outbox |
| Payment State Machine | Module           | Allows only the legal lifecycle transitions and rejects the rest, including under concurrent updates                                                 | `transition(payment, event)`                                                                                              | None (pure domain logic)                                                                                                                                   |
| Idempotency Store     | Data store       | Durable authoritative rows keyed by `(actor, endpoint, key)` with payload hash, `IN_FLIGHT`/`COMPLETED`/`CONFLICT`, stored response, and `retention_until` (compliance retention, not TTL); Redis is a non-authoritative cache | `claim(key, hash, retentionUntil)`<br>`get(key)`<br>`complete(key, status, response)` | Core Database (authoritative), Cache (fast path) |
| Unknown Resolver      | Worker           | Owns `Unknown` resolution: bounded re-queries at 1/5/15 min, then T+1 reconciliation; escalates `PendingBatch` at T+2                                | `scheduleRequery(paymentRef)`<br>`runDue()`                                                                               | Biller Integration Hub (`queryStatus`), Payment Processing (`applyResult`), Retry state (Core Database)                                                    |
| Fees & Commissions    | Module           | Versioned per-biller fee rules, promotion windows (no fee), 5-minute quote lock, 40% agent commission accrual and reversal                           | `quote(billerId, amount, date)`<br>`calculateCommission(fee, agentId)`<br>`editFeeRules(rules)`<br>`editPromotion(promo)` | Fee and promotion config (Core Database), Audit Trail                                                                                                      |
| Payment tables        | Data store       | Payments, lifecycle history, fee and commission records                                                                                              | SQL                                                                                                                       | Core Database                                                                                                                                              |
| Core API              | Server component | Entry point of the Core Service; routes wallet, catalog, payment, admin and support requests to the modules                                          | `handleRequest(request)`                                                                                                  | Accounts & Wallet, Payment Processing, Biller Catalog, Fees & Commissions, Fraud Check Pipeline                                                            |
| Async Result Listener | Worker           | Consumes durably stored callback events, applies them in the state-change transaction, and marks them `CONSUMED`/`IGNORED`/`DISCREPANCY` | `onEvent(eventId)` | Core Database (`BILLER_EVENT`), Payment Processing (`applyResult`), Message Broker |
| Core Scheduler        | Worker           | Timer that starts outbox polling and due Unknown re-queries                                                                                          | `tick()`                                                                                                                  | Outbox Relay (`publishPending`), Unknown Resolver (`runDue`)                                                                                               |

---

## S4 - Fraud & Risk Control Subsystem

Realized by: PayLink Core Service (Fraud Checks module), Cache (Redis).

| Element                    | Type   | Responsibility                                                                                             | Provided Interface                                | Required Interfaces                                                                                  |
| -------------------------- | ------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Fraud Check Pipeline       | Module | Runs the filters in order and returns allow or reject with a clear reason; filter list is configurable     | `check(paymentContext)`<br>`updateLimits(limits)` | Blocked Account Filter, Amount & Tier Limit Filter, Velocity Filter, Audit Trail                     |
| Blocked Account Filter     | Filter | Rejects payments from blocked accounts                                                                     | `apply(context)`                                  | Accounts & Wallet (`isBlocked`)                                                                      |
| Amount & Tier Limit Filter | Filter | Rejects payments outside 5 to 10,000 EGP, above the single-payment limit, or above the tier's daily limit  | `apply(context)`                                  | Accounts & Wallet (`getTier`), Payment Processing (`getDailyTotal`), Limit config (Core Database)    |
| Velocity Filter            | Filter | 6th accepted attempt in a rolling 60 s blocks for 10 min; idempotent retries excluded; block state durable | `apply(context)`                                  | Cache (counter cache), Accounts & Wallet (`blockAccount`), Core Database (authoritative block state) |

---

## S5 - Biller Catalog & Integration Subsystem

Realized by: PayLink Core Service (Biller Catalog module), Biller Integration Hub container.

| Element                | Type             | Responsibility                                                                                                                   | Provided Interface                                                                                                         | Required Interfaces                                                                      |
| ---------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Biller Catalog         | Module           | Billers, services, required input fields, enable/disable at runtime                                                              | `listBillers()`<br>`getFields(serviceId)`<br>`upsertBiller(biller)`<br>`disableBiller(billerId)`                           | Catalog tables (Core Database), Audit Trail                                              |
| Integration Hub Router | Server component | Selects the adapter for a biller and runs each call through its resilience guard                                                 | `inquire(billerId, fields)`<br>`pay(billerId, reference, amount)`<br>`queryStatus(reference)`<br>`handleCallback(payload)` | Biller Adapters, Resilience Guard                                                        |
| Resilience Guard       | Component        | Per-biller timeout (10 s, none for NetCo), connection pool and circuit breaker so one biller's outage does not affect the others | `execute(billerId, call)`                                                                                                  | None                                                                                     |
| ElectroCo Adapter      | Adapter          | Sends the request immediately over REST/JSON; returns the bill, or an error object for a wrong meter number                      | `inquire`, `pay`, `queryStatus`                                                                                            | ElectroCo REST API                                                                       |
| AquaCo Adapter         | Adapter          | Validates first, then pays the exact amount over SOAP-style XML                                                                  | `inquire`, `pay`, `queryStatus`                                                                                            | AquaCo XML API                                                                           |
| TopUpNet Adapter       | Adapter          | Non-blocking REST/JSON submission with a listener; final result by callback or `queryStatus`; consumes each event ID once        | `pay`, `queryStatus`, `handleCallback`                                                                                     | TopUpNet REST API, Core Database (consumed event IDs), Cache (fast path), Message Broker |
| NetCo Batch Adapter    | Adapter          | Collects the day's requests, sends one CSV file at cut-off, processes the next-day result file; T+2 escalation for missing files | `enqueue(payment)`<br>`submitBatch()`<br>`processResultFile(file)`                                                         | NetCo file exchange, Message Broker, Core Database (batch row state)                     |
| Batch Scheduler        | Worker           | Timer that starts the daily NetCo submission and the later result pickup                                                         | `tick()`                                                                                                                   | NetCo Batch Adapter (`submitBatch`, `processResultFile`)                                 |

---

## S6 - Notification Subsystem

Realized by: Notification Worker container, Message Broker (outbox events).

| Element           | Type       | Responsibility                                                                                     | Provided Interface                                   | Required Interfaces                          |
| ----------------- | ---------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------- |
| Outbox Relay      | Worker     | Reads events written in the same transaction as the payment and publishes them to the broker       | `publishPending()`                                   | Outbox table (Core Database), Message Broker |
| Event Consumer    | Worker     | Consumes completed/failed/pending-batch/batch-result/refund events and creates deduplicated tasks  | `onEvent(event)`                                     | Message Broker, Notification Log (dedup key) |
| Template Renderer | Component  | Builds the SMS and push text for each event                                                        | `render(template, data)`                             | None                                         |
| SMS & Push Sender | Adapter    | Delivers the message through the gateway                                                           | `sendSms(phone, text)`<br>`sendPush(deviceId, text)` | SMS & Push Gateway                           |
| Retry Handler     | Component  | Retries a failed send 3 times with backoff, then marks it undelivered without losing payment state | `scheduleRetry(task)`<br>`markUndelivered(task)`     | Notification Log                             |
| Notification Log  | Data store | Delivery status of every notification task                                                         | SQL                                                  | Relational DB                                |

---

## S7 - Reconciliation & Reporting Subsystem

Realized by: Reconciliation Service container, Reconciliation Store.

| Element                  | Type       | Responsibility                                                                                                                                          | Provided Interface          | Required Interfaces                              |
| ------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------ |
| Settlement File Importer | Worker     | Ingests and parses daily settlement files                                                                                                               | `importFile(file)`          | Settlement Files, Reconciliation Store           |
| Reconciliation Engine    | Module     | Compares settlement lines with recorded payments and flags differences (missing, amount or status mismatch, e.g. Failed locally but listed in the file) | `reconcile(date, billerId)` | Payment tables (read-only), Reconciliation Store |
| Report Generator         | Module     | Produces the reconciliation report for support to review                                                                                                | `generateReport(date)`      | Reconciliation Store                             |
| Admin Analytics          | Module     | Daily totals: payments, fees earned, commissions paid, failures per biller                                                                              | `getDailyTotals(date)`      | Payment tables (read-only)                       |
| Reconciliation Store     | Data store | Settlement records, discrepancy reports, archived cold data                                                                                             | SQL / files                 | Relational DB / file store                       |
| Reconciliation Scheduler | Worker     | Timer that starts the nightly settlement import                                                                                                         | `tick()`                    | Settlement File Importer (`importFile`)          |

---

## Shared Infrastructure

| Element        | Type            | Responsibility                                                                                                                                    | Provided Interface                            | Required Interfaces |
| -------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------- |
| Message Broker | Message channel | Carries payment events, async biller results and Unknown re-query jobs                                                                            | `publish(topic, event)`<br>`subscribe(topic)` | None                |
| Cache          | Data store      | Non-authoritative cache of idempotency results, velocity counters, block flags and callback dedup IDs                                             | `get/put(key)`<br>`increment(key, ttl)`       | Redis               |
| Core Database  | Data store      | Ledger, wallets, payments, versioned catalog/config, audit log, outbox, durable idempotency, consumed event IDs, quotes, block state, retry state | SQL transactions                              | None                |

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

| Data                                                                     | Characteristics                                                                                                          | Store Type                                         | Rationale                                                                                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Accounts, wallets, KYC tier, authoritative block state                   | ACID; small hot rows; per-wallet row lock; materialized available/held projection is a rebuildable cache                 | Core Database (Relational DB, ACID)                | Supports 100 TPS without double-charge (QA1); authoritative block survives restarts; balances derived from ledger (FR-1..5, FR-21, C1, C9) |
| Ledger entries (hold, settle, release, top-up, refund, fee, commission)  | Append-only, immutable **double-entry** lines; exact decimal; ~13–15 rows/payment; indexed by wallet_id, ref, created_at | Core Database (Relational DB, ACID)                | FR-5/C1; ~1,400 writes/s peak; zero-sum invariant checked after every commit (FR-31); no in-place balance mutation                         |
| Payments, lifecycle history, quotes, fee/commission records              | ACID; state-machine constrained by compare-and-set; idempotent reference; support lookup by ref; refund_deadline; derived closed | Core Database (Relational DB, ACID)                | FR-8,9,11,13,16,17,20,27; written in the same transaction as ledger/audit/outbox/idempotency (C7)                                          |
| Biller catalog, services, input fields, versioned fee/promo/limit config | Low write, read-heavy; runtime editable; audited changes; effective-dated versions                                       | Core Database (Relational DB, ACID)                | FR-6,7,16,24,C4,C10; admin edits affect only later quotes; locked quotes keep their version                                                |
| Audit log (money movements + admin actions)                              | Append-only; immutable; who/when/why/reason; 7-year compliance retention                                                 | Core Database (Relational DB, ACID)                | FR-25,C5,QA5; 100% coverage; money audit in same atomic tx; older rows compressed to cold storage                                          |
| Outbox events                                                            | Transactional append/poll; at-least-once publish marker; restart-safe                                                    | Core Database (Relational DB, ACID)                | Payment commit publishes events reliably for notifications/async flows (QA7,QA8); consumers dedup by event ID                              |
| Unknown retry state                                                      | Small mutable rows; due-time indexed; bounded 3 attempts; T+1 / T+2 deadlines                                            | Core Database (Relational DB, ACID)                | FR-13,QA7; restart-safe; 1/5/15 min re-query; NetCo escalation at T+2; bounded retries (QA8)                                               |
| **Durable idempotency records**                                          | Unique `(actor, endpoint, key)`, payload hash, `IN_FLIGHT`/`COMPLETED`/`CONFLICT`, stored response, `retention_until` (compliance retention, never a TTL) | Core Database (Relational DB, ACID)                | FR-10,C8,QA1; authoritative across Redis loss; claimed before work; refund no-op explanations stored for replay |
| **Callback intake and consumed event IDs**                               | Unique `(biller_id, event_id)`, nonce, `event_at`, payload hash, status `RECEIVED`/`CONSUMED`/`IGNORED`/`DISCREPANCY`, received_at, consumed_at | Core Database (Relational DB, ACID)                | FR-14,FR-30,C8; row inserted once before `200`; financial effect only when consumed in the state-change transaction |
| **Quote and fee-rule versions**                                          | Short-lived quote rows with 5-minute validity and version IDs                                                            | Core Database (Relational DB, ACID)                | FR-8,16,24,C10; prevents an admin edit repricing an already-quoted payment                                                                 |
| **Velocity block state**                                                 | Durable per-account block with expiry; Redis caches the flag only                                                        | Core Database (Relational DB, ACID)                | FR-19; restart cannot silently unblock an account                                                                                          |
| Cached idempotency results, dedup IDs, velocity counters, block flags    | TTL / atomic increment; **non-authoritative**                                                                            | Cache (Redis)                                      | FR-10,14,19; fast path only; loss never changes financial outcome                                                                          |
| Async payment/OTP/retry jobs                                             | Durable queue; at-least-once delivery; decoupled producers/consumers                                                     | Message Broker (Queue/Event bus)                   | QA3,QA7,QA8; isolates biller/notification latency; carries outbox events, async biller results, retry triggers                             |
| NetCo batch rows and result files                                        | One row per collected payment with unique reference; file-level idempotency                                              | Core Database + file store                         | FR-13,15,22; T+1 result, T+2 escalation; duplicate batch rows ignored                                                                      |
| Settlement records, discrepancy reports                                  | Batch ingest; read-heavy reporting; reconciled against recorded payments for all four billers                            | Reconciliation Store (Relational DB/file store)    | FR-26,28; nightly import; read-only Core DB comparison; support/admin report queries                                                       |
| Archived ledger/audit/settled data (>90 days)                            | Cold, compressed; audit retained 7 years; hot window ~7.5–19 GB; ~30–77 GB/year total                                    | Object storage / Reconciliation Store archive tier | QA8; provision ≥40 GB — the 5–10 GB free tier is insufficient; active wallet history stays hot                                             |
| Notification delivery log                                                | Mutable status; dedup key `(event, channel)`; up to 4 attempts with backoff                                              | Notification Log (Relational DB)                   | FR-22,23; ~33k alerts/day, ~220/s peak; undelivered after 4 attempts; payment state never affected                                         |

# PayLink Connector Catalog

Every interaction between architectural elements, grouped by the subsystem (S1 to S7) of the element that initiates it. The IDs (C-01 ... C-84) are the labels on the arrows of the Level 3 component diagrams in `c4/c4-l3-s1-access-security-gateway.puml`, `c4/c4-l3-s2-s3-s4-core-service.puml`, `c4/c4-l3-s5-biller-catalog-integration.puml`, `c4/c4-l3-s6-notification.puml`, and `c4/c4-l3-s7-reconciliation-reporting.puml`.

## Connector types

| Type          | Meaning                                                        |
| ------------- | -------------------------------------------------------------- |
| Local call    | Synchronous call between elements inside the same container    |
| REST call     | Synchronous request/response between containers over HTTP/JSON |
| Message       | Asynchronous publish/consume through the Message Broker        |
| Data access   | Read/write to a database or the Redis cache                    |
| Webhook       | Asynchronous inbound callback from an external system          |
| External call | Call to an external system's own API or file exchange          |
| File drop     | Scheduled file exchange                                        |

---

## S1 - Access & Security Gateway

| ID   | Connector                     | Type       | From → To                                       | Protocol / Data                                                          | Notes                                                                                    |
| ---- | ----------------------------- | ---------- | ----------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| C-01 | Client request                | REST call  | Customer, Agent, Admin, Support → API Gateway   | HTTPS / JSON: all user requests                                          | TLS; single entry point                                                                  |
| C-02 | Authenticate and authorize    | Local call | API Gateway → Auth & RBAC                       | `authenticate`, `authorize`: credentials, OTP, token, action             | 2FA and role check before routing                                                        |
| C-03 | Account lookup                | REST call  | Auth & RBAC → Core API                          | `getAccount`: account, role, tier                                        | Used at login                                                                            |
| C-04 | OTP event                     | Message    | Auth & RBAC → Message Broker                    | OTP delivery event                                                       | Delivery handled by Notification, so login never waits on SMS                            |
| C-05 | Route to core                 | REST call  | API Gateway → Core API                          | HTTPS / JSON: wallet, catalog, inquiry, payment, admin, support requests | Only authorized requests pass                                                            |
| C-06 | Authorized reports and totals | REST call  | API Gateway → Report Generator, Admin Analytics | HTTPS / JSON: report and daily-total queries (admin/support)             | Auth & RBAC checked first (C-02); only authorized admin/support requests pass; read-only |
| C-07 | Biller callback               | Webhook    | TopUpNet → API Gateway                          | HTTPS: exact raw body + signature, nonce, timestamp headers             | The only way in for external callbacks; duplicates possible; ack after durable intake    |
| C-08 | Verify and persist callback   | Local call | Webhook Ingress → Auth & RBAC / Core Database   | Signature over raw body, timestamp skew, nonce; atomic `(biller_id,event_id)` insert + outbox | Rejects unsigned/replayed calls; one durable row per event; `200` before processing     |
| C-09 | Forward callback              | Message    | Webhook Ingress → Message Broker → Integration Hub Router | `handleCallback(eventId)`: durable intake reference                      | Async processing; financial effect applied once in the state-change transaction          |
| C-78 | Route callback                | Local call | API Gateway → Webhook Ingress                   | `receiveCallback(payload, signature)`                                    | Callbacks enter through the API Gateway, then reach Webhook Ingress                      |

---

## S2 - Account & Ledger Subsystem

| ID   | Connector                   | Type          | From → To                                    | Protocol / Data                                             | Notes                                                                               |
| ---- | --------------------------- | ------------- | -------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| C-10 | Post ledger entry           | Local call    | Accounts & Wallet → Ledger                   | `postEntry`, `getBalances`                                  | Balances only through the ledger (FR-5)                                             |
| C-11 | Card top-up                 | Local call    | Accounts & Wallet → Card Gateway Client      | `authorizeTopUp(card, amount)`                              |                                                                                     |
| C-12 | Audit account actions       | Local call    | Accounts & Wallet → Audit Trail              | `record(actor, action, reason, entity)`                     | Who, when, why                                                                      |
| C-13 | Account storage             | Data access   | Accounts & Wallet → Core Database            | SQL: customers, agents, tiers, blocks                       |                                                                                     |
| C-14 | Audit money movement        | Local call    | Ledger → Audit Trail                         | `record(...)`                                               | 100% of movements (QA5), same transaction as ledger/payment/outbox/idempotency (C7) |
| C-15 | Ledger storage              | Data access   | Ledger → Core Database                       | SQL: append entries, read balances                          | Same transaction as the audit record                                                |
| C-16 | Card gateway call           | External call | Card Gateway Client → Simulated Card Gateway | HTTPS / JSON: card, amount                                  | Simulated in test and CI                                                            |
| C-17 | Audit storage               | Data access   | Audit Trail → Core Database                  | SQL: audit records                                          | Append-only                                                                         |
| C-18 | Wallet and account requests | Local call    | Core API → Accounts & Wallet                 | `register`, `topUp`, `getBalance`, `blockAccount`, `refund` |                                                                                     |

---

## S3 - Payment Orchestration Subsystem

| ID   | Connector                  | Type        | From → To                                   | Protocol / Data                                                        | Notes                                                                                       |
| ---- | -------------------------- | ----------- | ------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| C-19 | Payment requests           | Local call  | Core API → Payment Processing               | `inquire`, `pay`, `getPayment`, `searchPayments`                       |                                                                                             |
| C-20 | Idempotency check          | Local call  | Payment Processing → Idempotency Store      | `get(key)`, `put(key, result, hash)`                                   | Durable record inserted in the payment commit; same key returns the original result (FR-10) |
| C-21 | Fraud check                | Local call  | Payment Processing → Fraud Check Pipeline   | `check(paymentContext)`                                                | Before any hold                                                                             |
| C-22 | Fee calculation            | Local call  | Payment Processing → Fees & Commissions     | `calculateFee`, `calculateCommission`                                  |                                                                                             |
| C-23 | Resolve biller             | Local call  | Payment Processing → Biller Catalog         | biller, service, input fields                                          |                                                                                             |
| C-24 | Lifecycle transition       | Local call  | Payment Processing → Payment State Machine  | `transition(payment, event)`                                           | Illegal transitions rejected                                                                |
| C-25 | Hold, settle, release      | Local call  | Payment Processing → Ledger                 | `holdFunds`, `settleHold`, `releaseHold`, fee and commission entries   | Hold before biller call (FR-12); settle/release in a later atomic commit guarded by dedup   |
| C-26 | Biller inquiry and payment | REST call   | Payment Processing → Integration Hub Router | `inquire`, `pay`: unique reference, amount                             | 10 s timeout for live billers; NetCo exempt; isolated per biller                            |
| C-27 | Payment storage            | Data access | Payment Processing → Core Database          | SQL: payment, history, ledger, audit, outbox, idempotency, retry state | Single atomic commit (C7): no partial financial state                                       |
| C-28 | Idempotency storage        | Data access | Idempotency Store → Cache                   | Redis: cached key and response                                         | Cache only; Core DB record from C-20/C-27 is authoritative                                  |
| C-29 | Fee rules                  | Data access | Fees & Commissions → Core Database          | SQL: fee and promotion config                                          | Editable at runtime (FR-24)                                                                 |
| C-30 | Re-query status            | REST call   | Unknown Resolver → Integration Hub Router   | `queryStatus(reference)`                                               | After 1, 5 and 15 minutes                                                                   |
| C-31 | Apply re-query result      | Local call  | Unknown Resolver → Payment Processing       | `applyResult`                                                          |                                                                                             |
| C-32 | Due re-query tick          | Local call  | Scheduler → Unknown Resolver                | `runDue()`                                                             | Starts re-queries that are due; bounded retries (QA8)                                       |
| C-33 | Async biller result        | Message     | Message Broker → Async Result Listener      | TopUpNet and NetCo results                                             |                                                                                             |
| C-34 | Apply async result         | Local call  | Async Result Listener → Payment Processing  | `applyResult`                                                          | Duplicates ignored                                                                          |
| C-75 | Schedule re-query          | Local call  | Payment Processing → Unknown Resolver       | `scheduleRequery(paymentRef)`                                          | Called when a payment times out and becomes Unknown (FR-13)                                 |
| C-76 | Retry state                | Data access | Unknown Resolver → Core Database            | SQL: attempt number, next due time                                     | Survives restarts                                                                           |
| C-79 | Edit fees and promotions   | Local call  | Core API → Fees & Commissions               | `editFeeRules`, `editPromotion`                                        | Admin, no redeploy (FR-24)                                                                  |
| C-81 | Audit fee changes          | Local call  | Fees & Commissions → Audit Trail            | `record(...)`                                                          | Admin actions audited (FR-25)                                                               |

---

## S4 - Fraud & Risk Control Subsystem

| ID   | Connector              | Type        | From → To                                        | Protocol / Data                                   | Notes                                                                                                    |
| ---- | ---------------------- | ----------- | ------------------------------------------------ | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| C-35 | Run blocked check      | Local call  | Fraud Check Pipeline → Blocked Account Check     | `apply(context)`                                  | First in order                                                                                           |
| C-36 | Run limit check        | Local call  | Fraud Check Pipeline → Amount & Tier Limit Check | `apply(context)`                                  |                                                                                                          |
| C-37 | Run velocity check     | Local call  | Fraud Check Pipeline → Velocity Check            | `apply(context)`                                  |                                                                                                          |
| C-38 | Blocked status         | Local call  | Blocked Account Check → Accounts & Wallet        | `isBlocked`                                       |                                                                                                          |
| C-39 | Tier lookup            | Local call  | Amount & Tier Limit Check → Accounts & Wallet    | `getTier`                                         |                                                                                                          |
| C-40 | Daily total and limits | Data access | Amount & Tier Limit Check → Core Database        | SQL: atomic daily allowance counter, limit config | Locked per-customer counter, not a read-then-write query, so concurrent payments cannot exceed the limit |
| C-41 | Velocity counter       | Data access | Velocity Check → Cache                           | Redis: increment with 60 s expiry                 | 6th accepted attempt in rolling 60 s triggers the durable block; replays excluded                        |
| C-42 | Block account          | Local call  | Velocity Check → Accounts & Wallet               | `blockAccount`                                    | Persist block in Core DB for 10 min, audit log, Redis cache invalidated                                  |
| C-80 | Edit limits            | Local call  | Core API → Fraud Check Pipeline                  | `updateLimits(limits)`                            | Admin, no redeploy (FR-24)                                                                               |
| C-82 | Audit limit changes    | Local call  | Fraud Check Pipeline → Audit Trail               | `record(...)`                                     | Admin actions audited (FR-25)                                                                            |

---

## S5 - Biller Catalog & Integration Subsystem

| ID   | Connector             | Type          | From → To                                 | Protocol / Data                                             | Notes                                                                              |
| ---- | --------------------- | ------------- | ----------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| C-43 | Catalog requests      | Local call    | Core API → Biller Catalog                 | `listBillers`, `getFields`, `upsertBiller`, `disableBiller` |                                                                                    |
| C-44 | Catalog storage       | Data access   | Biller Catalog → Core Database            | SQL: billers, services, fields                              |                                                                                    |
| C-45 | Audit catalog changes | Local call    | Biller Catalog → Audit Trail              | `record(...)`                                               | Admin actions audited                                                              |
| C-46 | Guarded execution     | Local call    | Integration Hub Router → Resilience Guard | `execute(billerId, call)`                                   | Per-biller timeout and circuit breaker                                             |
| C-47 | ElectroCo dispatch    | Local call    | Router → ElectroCo Client                 | `inquire`, `pay`, `queryStatus`                             |                                                                                    |
| C-48 | AquaCo dispatch       | Local call    | Router → AquaCo Client                    | `inquire`, `pay`, `queryStatus`                             |                                                                                    |
| C-49 | TopUpNet dispatch     | Local call    | Router → TopUpNet Client                  | `pay`, `queryStatus`, `handleCallback`                      |                                                                                    |
| C-50 | NetCo dispatch        | Local call    | Router → NetCo Batch Client               | `enqueue(payment)`                                          |                                                                                    |
| C-51 | ElectroCo API         | External call | ElectroCo Client → ElectroCo              | REST/JSON: meter number, bill or error object               | Immediate response                                                                 |
| C-52 | AquaCo API            | External call | AquaCo Client → AquaCo                    | SOAP-style XML over HTTP: validate, then exact amount       |                                                                                    |
| C-53 | TopUpNet API          | External call | TopUpNet Client → TopUpNet                | REST/JSON, non-blocking                                     | Final result by callback                                                           |
| C-54 | Callback dedup        | Data access   | TopUpNet Client → Core Database / Cache   | Durable `(biller_id, event_id)`; Redis fast path               | Second "success" ignored across restarts; stale status checked against Section 2.5 |
| C-55 | TopUpNet result       | Message       | TopUpNet Client → Message Broker          | Final payment result                                        | Consumed by C-33                                                                   |
| C-56 | NetCo batch file      | File drop     | NetCo Batch Client → NetCo                | CSV: the day's requests at the scheduled time               | No timeout; result on a later day                                                  |
| C-57 | NetCo result          | Message       | NetCo Batch Client → Message Broker       | Batch result                                                | Consumed by C-33                                                                   |
| C-83 | Daily batch trigger   | Local call    | Batch Scheduler → NetCo Batch Client      | `submitBatch`, `processResultFile`                          | Starts the daily send and the later result pickup                                  |

---

## S6 - Notification Subsystem

| ID   | Connector           | Type          | From → To                              | Protocol / Data                                                               | Notes                                                      |
| ---- | ------------------- | ------------- | -------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- |
| C-58 | Read pending events | Data access   | Outbox Relay → Core Database           | SQL: unpublished outbox rows                                                  | Written in the payment transaction                         |
| C-59 | Publish events      | Message       | Outbox Relay → Message Broker          | Completion, failure, unknown, pending-batch, batch-result, refund, OTP events | No event lost (at-least-once); consumers dedup by event ID |
| C-60 | Consume event       | Message       | Message Broker → Event Consumer        | Payment and OTP events                                                        | Dedup per `(event, channel)`                               |
| C-61 | Render message      | Local call    | Event Consumer → Template Renderer     | `render(template, data)`                                                      |                                                            |
| C-62 | Record task         | Data access   | Event Consumer → Notification Log      | SQL: notification task with `(event, channel)` dedup key                      | Duplicate events create no second task                     |
| C-63 | Send message        | Local call    | Event Consumer → SMS & Push Sender     | `sendSms`, `sendPush`                                                         |                                                            |
| C-64 | Gateway call        | External call | SMS & Push Sender → SMS & Push Gateway | HTTPS / API: message                                                          | Provider may be down                                       |
| C-65 | Report failure      | Local call    | SMS & Push Sender → Retry Handler      | `scheduleRetry(task)`                                                         |                                                            |
| C-66 | Retry send          | Local call    | Retry Handler → SMS & Push Sender      | Re-send                                                                       | 4 attempts total (3 retries) with backoff                  |
| C-67 | Update status       | Data access   | Retry Handler → Notification Log       | SQL: delivered or undelivered                                                 | Payment state is never affected                            |
| C-77 | Poll outbox         | Local call    | Scheduler → Outbox Relay               | `publishPending()`                                                            | Timer in the Core Service starts each poll                 |

---

## S7 - Reconciliation & Reporting Subsystem

| ID   | Connector              | Type        | From → To                                    | Protocol / Data                                       | Notes                     |
| ---- | ---------------------- | ----------- | -------------------------------------------- | ----------------------------------------------------- | ------------------------- |
| C-68 | Settlement file        | File drop   | Settlement Files → Settlement File Importer  | File: payments each biller received                   | Daily                     |
| C-69 | Store settlement data  | Data access | Importer → Reconciliation Store              | SQL / files                                           |                           |
| C-70 | Start reconciliation   | Local call  | Importer → Reconciliation Engine             | `reconcile(date, billerId)`                           |                           |
| C-71 | Read recorded payments | Data access | Reconciliation Engine → Core Database        | SQL, read-only                                        | Never changes payments    |
| C-72 | Store discrepancies    | Data access | Reconciliation Engine → Reconciliation Store | SQL: flagged differences                              | For support to review     |
| C-73 | Report data            | Data access | Report Generator → Reconciliation Store      | SQL                                                   |                           |
| C-74 | Daily totals           | Data access | Admin Analytics → Core Database              | SQL, read-only: payments, fees, commissions, failures |                           |
| C-84 | Nightly run            | Local call  | Scheduler → Settlement File Importer         | `importFile`                                          | Starts the nightly import |

- [`c4/c4-l3-s1-access-security-gateway.puml`](c4/c4-l3-s1-access-security-gateway.puml)
- [`c4/c4-l3-s2-s3-s4-core-service.puml`](c4/c4-l3-s2-s3-s4-core-service.puml)
- [`c4/c4-l3-s5-biller-catalog-integration.puml`](c4/c4-l3-s5-biller-catalog-integration.puml)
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

| Req                              | How Client-Server satisfies it                                                                                  |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| FR-1, FR-20, FR-21, FR-24, FR-29 | Single entry point authenticates with 2FA, enforces default-deny RBAC, and routes client/admin/support requests |
| FR-14, FR-30, QA9                | Webhook Ingress verifies signature, nonce and timestamp, durably inserts the event + outbox and returns `200`; async processing consumes it once in the state-change transaction |
| QA2, BD3                         | Stateless gateway terminates TLS, rate limits and routes; scales horizontally at the edge                       |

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

| Req                          | How Modular Monolith + Layered satisfies it                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| FR-1..4, FR-21, FR-27, FR-31 | Accounts & Wallet owns identity, tier, durable block state, top-ups and refunds; in-process ledger calls         |
| FR-5, FR-12, C1, C3          | Ledger enforces immutable double-entry lines and hold/settle/release; balances derived, zero-sum checked (FR-31) |
| FR-25, QA5                   | Audit Trail records who/when/why/reason in the same atomic transaction, retained 7 years                         |
| QA1, QA2                     | In-process module calls + ACID DB allow per-wallet row locking and short transactions at 100 TPS                 |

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

| Req                      | How Modular Monolith + Layered satisfies it                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| FR-8, FR-9, FR-16, FR-17 | Payment Processing orchestrates quoted inquiry/pay, fee-version lock and commission in-process         |
| FR-10, QA1               | Durable Core DB idempotency is authoritative; the unique insert claims the key before work and Redis is cache only |
| FR-11, C2                | Payment State Machine uses compare-and-set for Section 2.5 transitions, including concurrent callbacks |
| FR-12, FR-13, QA7        | Holds before biller call; Unknown Resolver owns 1/5/15 min re-queries, T+1 and T+2 escalation          |
| FR-31, QA2               | Single ACID tx for payment/history/ledger/audit/outbox/idempotency/retry at 100 TPS                    |

### Trade-offs & mitigations

| Weakness                           | Mitigation                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| Orchestrator can become god module | Keep domain rules in state machine/ledger/fees; orchestration only coordinates |
| Sync biller calls risk latency     | 10s timeout, circuit breaker in Integration Hub, Unknown async resolution      |
| Complex tx boundary                | Single ACID tx for payment/history/ledger/audit/outbox; async after commit     |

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

See [`style/s5-biller-catalog-integration.puml`](style/s5-biller-catalog-integration.puml).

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
| QA5   | Read-only comparison against Core DB preserves auditability; discrepancy reports support review                                                  |
| QA8   | Nightly batch and cold/archive store control cost; no hot-path impact on payment processing                                                      |

### Trade-offs & mitigations

| Weakness                             | Mitigation                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| Batch detects issues late            | Near-real-time alerts for critical mismatches can be added later; daily report is baseline |
| Large settlement files strain import | Stream/chunk import, idempotent file processing, indexed reconciliation keys               |
| Read-only core queries can be heavy  | Indexed read queries, off-peak schedule, reporting projections if needed                   |

### Diagram

See [`style/s7-reconciliation-reporting.puml`](style/s7-reconciliation-reporting.puml).
