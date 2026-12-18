# PayLink: Requirements, Architecture and Design

### Phase Report — Advanced Software Engineering Project

| Document field     | Detail                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| Course             | Advanced Software Engineering                                                                  |
| Instructor         | Doctor Dosoky                                                                                  |
| Teaching assistant | TA Hager                                                                                       |
| Submitted by       | Ali Wael (20240354), Kevin Remon (20240431), Mohamed Ayman (20240481), Yossef Ayman (20240687) |
| Submission date    | 27 November 2026                                                                               |
| Last updated       | 18 December 2026 (Phase-2 delivery results)                                                    |
| Document status    | Phase-1 submission, updated with the Phase-2 summary                                           |
| Repository         | `https://github.com/DuckDuckOrg/Paylink`                                                       |

<!-- pagebreak -->

## Abstract

PayLink is a backend service for an Egyptian mobile-wallet and bill-payment platform serving retail customers and authorised agents. Because it holds monetary value, financial correctness is the dominant design constraint: no double charge, no lost funds, no negative balance, and a complete, replayable audit trail. This report derives the requirements from five business drivers, defines measurable quality-attribute scenarios, proposes a seven-subsystem architecture documented with C4 and style views, specifies the domain and relational models, and presents the payment, pay-a-bill and refund behaviours. It also records the implementation status: seven independently deployable NestJS services, a shared platform library and a verified DevOps foundation, with the payment, refund, notification and reconciliation paths implemented end to end. The Phase-2 update adds customer and wallet lookup operations, completes payment-result notifications on SMS and push, and records the measured test and coverage results.

**Keywords:** software architecture, financial systems, double-entry ledger, idempotency, state machine, C4 model, quality attributes.

<!-- pagebreak -->

## Contents

1. [Introduction](#1-introduction)
2. [Requirements specification](#2-requirements-specification)
3. [Architecture](#3-architecture)
4. [Domain model](#4-domain-model)
5. [Data design](#5-data-design)
6. [Behavioural design](#6-behavioural-design)
7. [Implementation foundation](#7-implementation-foundation)
8. [AI-assisted workflow and design decisions](#8-ai-assisted-workflow-and-design-decisions)
9. [Conclusion](#9-conclusion)
10. [References](#references)
11. [Appendix A — Glossary](#appendix-a--glossary)

<!-- pagebreak -->

## 1. Introduction

This report documents the engineering specification of PayLink: the problem context and normative requirements, the architecture evaluated against measurable quality attributes, the domain and data models, the behavioural design, and the implementation foundation. The Phase-1 text is kept and the Phase-2 delivery summary is appended in §7.4 and §9. Section numbers cited inside requirement and user-story text refer to [`requirements.md`](requirements.md).

### 1.1 Project team

**Table 1.** Project team membership.

| ID       | Name          |
| -------- | ------------- |
| 20240354 | Ali Wael      |
| 20240431 | Kevin Remon   |
| 20240481 | Mohamed Ayman |
| 20240687 | Yossef Ayman  |

### 1.2 Deliverables index

**Table 2.** Deliverables reviewed in this report.

| ID         | Deliverable                                      |
| ---------- | ------------------------------------------------ |
| REQ        | Requirements specification                       |
| ARCH       | Architecture and design document                 |
| C4-L1      | C4 Level 1 — system context diagram              |
| C4-L2      | C4 Level 2 — container diagram                   |
| C4-L3      | C4 Level 3 — component diagrams                  |
| S1–S7      | Subsystem designs                                |
| DOM        | Domain class diagram                             |
| ER         | Entity–relationship diagram                      |
| UC         | Use-case diagram                                 |
| STM        | Payment lifecycle state diagram                  |
| SEQ-PAY    | Sequence diagram — pay a bill                    |
| SEQ-REFUND | Sequence diagram — refund of a completed payment |
| DEV        | Docker and Compose foundation                    |
| CI         | Path-filtered GitHub Actions workflow            |

<!-- pagebreak -->

## 2. Requirements specification

PayLink serves retail customers and authorised agents: wallet top-ups, bill inquiry and payment across four billers, fees and promotions, agent commissions, limits and fraud controls. The normative specification is [`requirements.md`](requirements.md); this section summarises it and traces it to the design.

### 2.1 Business drivers

**Table 3.** Business drivers and their architectural significance.

| ID  | Driver                                      | Why it matters                                                              |
| --- | ------------------------------------------- | --------------------------------------------------------------------------- |
| BD1 | Financial integrity & regulatory compliance | Double charges or lost funds destroy trust and trigger regulatory penalties |
| BD2 | Rapid biller onboarding                     | New utility companies must be integrated without risky core changes         |
| BD3 | Peak-load resilience                        | Month-end spikes must not halt the platform or cascade biller outages       |
| BD4 | Multi-channel reach (App + Agents)          | Serves both direct mobile users and cash-paying customers via agents        |
| BD5 | Fee & commission monetisation               | Revenue depends on accurate fees, commissions and promotions                |

### 2.2 Requirement coverage

**Table 4.** Requirement sets, priority distribution and authoritative source.

| Set                                      | Count | Priority split / focus                                                                                                                                               | Source                 |
| ---------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Functional requirements (FR-1 … FR-31)   | 31    | 22 Must, 8 Should, 1 Could                                                                                                                                           | `docs/requirements.md` |
| User stories (US-01 … US-31)             | 31    | 22 Must, 8 Should, 1 Could                                                                                                                                           | `docs/requirements.md` |
| Quality-attribute scenarios (QA1 … QA11) | 11    | Correctness, performance, resilience, modifiability, auditability, testability, reliability, cost, security, availability, observability                             | `docs/requirements.md` |
| Constraints (C1 … C10)                   | 10    | Ledger-only balances, strict state machine, two-phase hold, runtime config, audit, simulated providers, atomic commit, durable dedup, bounded holds, versioned rules | `docs/requirements.md` |

Key normative rules: exact `DECIMAL(14,2)` EGP amounts with half-up rounding; Egypt-local (`Africa/Cairo`) calendar days; globally unique payment references; scoped durable idempotency with payload hashes; balances derived from immutable ledger lines; and a compare-and-set payment state machine whose state, history, ledger, audit, outbox and idempotency commit atomically.

### 2.3 Biller contracts

**Table 5.** External biller protocols and finality conditions.

| Biller    | Protocol                | Finality                                                               |
| --------- | ----------------------- | ---------------------------------------------------------------------- |
| ElectroCo | REST/JSON               | Immediate response; final on success or refusal                        |
| AquaCo    | SOAP-style XML          | Validates account first; immediate final response                      |
| TopUpNet  | REST/JSON, non-blocking | Async submission; final by signed callback or `queryStatus(reference)` |
| NetCo     | CSV file batch          | No real-time inquiry; result file on a later day, T+2 maximum hold     |

### 2.4 Functional requirements

The 31 functional requirements are normative in [`requirements.md`](requirements.md) §2.4 and are not duplicated here. They cover accounts and wallets, top-ups, bill inquiry and payment, four biller integrations, fees and promotions, agent commission, limits and velocity, notifications, refunds, reconciliation, runtime configuration, audit, 2FA/RBAC, signed webhooks, idempotency and atomic per-service commits.

### 2.5 Non-functional requirements

Quality attributes are specified as measurable scenarios QA1–QA11 in [`requirements.md`](requirements.md) §2.5: correctness under concurrency, throughput (100 payments/s, p95 ≤ 500 ms), biller fault isolation, modifiability, auditability, testability (≥70% line coverage on domain modules), reliability of `Unknown`/batch/notification paths, cost efficiency, security and privacy, availability/recoverability (99.9%, RPO ≤ 5 min, RTO ≤ 1 h) and observability. Each scenario states its stimulus, environment and response measure.

### 2.6 User stories

The 31 user stories (US-01 … US-31) map one-to-one to FR-1 … FR-31, each in _As a … I want … so that …_ form with Given/When/Then acceptance criteria, in [`requirements.md`](requirements.md) §2.6.

<!-- pagebreak -->

## 3. Architecture

The complete design is in [`architecture/diagrams-and-design.md`](architecture/diagrams-and-design.md). C4 sources are in `architecture/c4/` and per-subsystem style views in `architecture/style/`.

### 3.1 Diagrams

**Table 6.** Diagram inventory and source files.

| ID    | Diagram                                                                 | Source                                |
| ----- | ----------------------------------------------------------------------- | ------------------------------------- |
| C4-L1 | System context — PayLink Backend                                        | `c4/c4-l1-system-context.puml`        |
| C4-L2 | Containers — the seven services, Kafka, Redis and one PostgreSQL server | `c4/c4-l2-container.puml`             |
| C4-L3 | Component views for S1, S2–S6 and S7                                    | `c4/c4-l3-*.puml`                     |
| S1–S7 | Subsystem style views with justification and trade-off tables           | `style/s1-*.puml` … `style/s7-*.puml` |

### 3.2 First-level decomposition

**Table 7.** First-level subsystems, responsibilities and dominant quality attributes.

| ID  | Subsystem                    | Responsibility                                                                                                       | Dominant QA                |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| S1  | Access & Security Gateway    | 2FA, default-deny RBAC, rate limiting, signed webhook intake                                                         | Security, performance      |
| S2  | Account & Ledger             | Accounts, wallets, double-entry ledger, holds, top-ups, refund ledger credits, audit, customer/wallet lookup         | Correctness, auditability  |
| S3  | Payment Orchestration        | State machine, idempotency, quotes, fees, commissions, Unknown resolution                                            | Correctness, reliability   |
| S4  | Fraud & Risk Control         | Blocked accounts, amount/tier limits, velocity rule                                                                  | Correctness, modifiability |
| S5  | Biller Catalog & Integration | Runtime catalog, four isolated adapters, per-biller circuit breakers                                                 | Modifiability, resilience  |
| S6  | Notification                 | Its transactional outbox, dedup per `(event, channel)`, SMS and push with backoff, UNKNOWN then final payment result | Reliability, cost          |
| S7  | Reconciliation & Reporting   | Nightly settlement comparison, discrepancy reports, daily totals                                                     | Auditability, correctness  |

Traceability from each FR/QA to an owning subsystem (●) and supporting subsystems (○) is in the design document; S2, S3 and S5 own most financial and integration requirements.

### 3.3 Load estimation and architectural response

**Table 8.** Estimated load measures and the corresponding architectural response.

| Measure                                | Result                    | Architectural response                                                   |
| -------------------------------------- | ------------------------- | ------------------------------------------------------------------------ |
| 100 TPS peak / ~0.17 TPS average       | 6,000 requests per minute | Fine-grained wallet locking, connection pooling, non-blocking I/O        |
| ~1,400 ledger/audit writes/s           | ~13–15 rows per payment   | Short ACID transactions, indexed lookups, rebuildable balance projection |
| Four billers, three live and one batch | 10 s live timeout         | Ports and adapters with bulkhead isolation and circuit breakers          |
| ~33,000 alerts/day                     | ~220/s peak               | Transactional outbox, worker queue, bounded retries                      |
| ~30–77 GB/year append-only data        | 90-day hot window         | Hot/cold tiered storage; provision ≥40 GB                                |

### 3.4 Architectural style fit

The rating scale denotes strength of fit: five filled circles indicate a dominant style, three a supporting style, and one a marginal style; open circles denote a poor fit.

**Table 9.** Fit of candidate architectural styles to each subsystem.

| Subsystem | Client–Server | Layered | Modular monolith | Microservice | Pipe & Filter | Messaging | Event driven | Hexagonal |
| --------- | ------------: | ------: | ---------------: | -----------: | ------------: | --------: | -----------: | --------: |
| S1        |         ●●●●● |   ●●●○○ |            ●●○○○ |        ●●○○○ |         ●○○○○ |     ●●○○○ |        ●○○○○ |     ●●○○○ |
| S2        |         ●●●○○ |   ●●●●○ |            ●●●●● |        ●●○○○ |         ●○○○○ |     ●○○○○ |        ●●○○○ |     ●●●○○ |
| S3        |         ●●●○○ |   ●●●●○ |            ●●●●● |        ●●○○○ |         ●○○○○ |     ●●●○○ |        ●●●○○ |     ●●●○○ |
| S4        |         ●●○○○ |   ●●●○○ |            ●●●○○ |        ●○○○○ |         ●●●●● |     ●○○○○ |        ●○○○○ |     ●●○○○ |
| S5        |         ●●●○○ |   ●●●○○ |            ●●●○○ |        ●●●○○ |         ●○○○○ |     ●●●○○ |        ●●○○○ |     ●●●●● |
| S6        |         ●●○○○ |   ●●○○○ |            ●●○○○ |        ●●●○○ |         ●○○○○ |     ●●●●● |        ●●●●● |     ●●●○○ |
| S7        |         ●●●○○ |   ●●●○○ |            ●●●●○ |        ●●○○○ |         ●●●○○ |     ●●○○○ |        ●●○○○ |     ●●○○○ |

### 3.5 Data-store selection

**Table 10.** Data categories, selected stores and selection rationale.

| Data                                      | Store                                          | Reason                                                                                    |
| ----------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Accounts, wallets, ledger and audit       | PostgreSQL `s2_account` (ACID)                 | Per-wallet locking and atomic state transitions                                           |
| Payments, quotes, fees and idempotency    | PostgreSQL `s3_payment` (ACID)                 | Compare-and-set, unique idempotency key, same-commit writes                               |
| Catalog, callback intake and batch state  | PostgreSQL `s5_biller` (ACID)                  | Unique `(biller_id, event_id)` is the authoritative dedup gate                            |
| Outbox, notification tasks and deliveries | PostgreSQL `s6_notification` (S6's own outbox) | Restart-safe publish, dedup per `(event, channel)`                                        |
| Limits and velocity block state           | PostgreSQL `s4_fraud`                          | Durable block survives restarts; Redis caches counters and flags                          |
| Async jobs and batch results              | Kafka                                          | Isolates biller and notification latency; events published through each producer's outbox |
| Settlement records and discrepancies      | PostgreSQL `s7_recon`                          | Nightly import and read-only comparison against recorded payments                         |

<!-- pagebreak -->

## 4. Domain model

The domain model is in [`design/domain-class.puml`](design/domain-class.puml) (`@startuml PayLink_Domain_Class_Diagram`), organised into Accounts and Wallets, Biller Catalog and Payment Processing. Controllers, DTOs and repositories are deliberately excluded.

**Table 11.** Domain areas with their entities and selected value objects.

| Domain area          | Entities                                                                          | Selected value objects                                                                                                     |
| -------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Accounts and Wallets | Account, Customer, Agent, Wallet, LedgerEntry, Hold, TopUp, Refund, AuditRecord   | Money, VerificationLevel, Limits, BlockStatus, ActorRole, WalletBalance, HoldStatus, TopUpSource, RefundKind               |
| Biller Catalog       | Biller, Service                                                                   | FeeRule, FeeTier, PromotionWindow, RequiredInputField                                                                      |
| Payment Processing   | Payment, PaymentTransition, NotificationTask, SettlementRecord, DiscrepancyReport | PaymentState, IdempotencyKey, RequerySchedule, CallbackResult, Commission, BillQuote, FieldValue, Discrepancy, DailyTotals |

Money is a `Money` value object, not a primitive; payment, ledger entry, hold, top-up and refund stay distinct; enums represent lifecycle states and verification tiers; composition/aggregation is used only where ownership is semantically justified.

<!-- pagebreak -->

## 5. Data design

The logical schema is in [`design/er.puml`](design/er.puml) (`@startuml PayLink_ER_Diagram`). It mirrors the seven Prisma schemas under `backend/apps/*/prisma/schema.prisma`, deployed into one PostgreSQL server as schemas `s1_access` through `s7_recon`.

**Table 12.** Logical schema areas and key tables.

| Area                          | Key tables                                                                                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and access           | User, Session, Account, Verification, Two Factor (`s1_access`); Customer, Agent, Staff User, Account Block (`s2_account`)                                  |
| Wallet and ledger             | Wallet, Wallet Balance Projection, Ledger Account, Ledger Transaction, Ledger Line, Fund Hold, Hold Release, Settlement, Agent Commission, Daily Allowance |
| Catalog and rules             | Biller, Biller Service, Service Input Field, Fee Rule, Promotion, Limit Rule, Quote                                                                        |
| Payment processing            | Payment, Payment State History, Payment Retry, Idempotency Record, Biller Call, Biller Event, Batch File, Batch Item                                       |
| Refund and reconciliation     | Refund Request, Refund Record, Settlement Record, Reconciliation Run, Reconciliation Discrepancy                                                           |
| Integration and observability | Audit Record, Outbox Event, Notification Task, Notification Delivery                                                                                       |

Invariants: EGP `DECIMAL(14,2)` only; balances derived from `LEDGER_LINE` rows with the projection as a rebuildable cache; `payment_ref` and `audit_id` on payment-linked financial rows; PostgreSQL unique constraints for idempotency and callback dedup; and one atomic commit for state, history, ledger, audit, outbox and idempotency.

<!-- pagebreak -->

## 6. Behavioural design

### 6.1 Use-case model

[`design/use-case.puml`](design/use-case.puml) (`@startuml use_case_diagram`) maps customers (basic and verified), retail agents, admin, support, finance operator, regulator and auditor, system operator, system integrator, developer, compliance officer, fraud analyst and external systems to the requirements and user stories of Section 2.

### 6.2 Payment lifecycle

[`design/state.puml`](design/state.puml) (`@startuml payment_state_machine`) realises the state machine of `requirements.md` §2.5 and FR-11. States: `Initiated`, `FundsHeld`, `SentToBiller`, `Unknown`, `PendingBatch`, `Completed`, `Failed`, `RefundRequested`, `Refunded`, `Rejected`. Transitions T1–T19 are guarded by compare-and-set; illegal transitions are rejected and audited. `T19` is the only dispatch-abort exit from `FundsHeld`, legal only before any external reference exists.

**Table 13.** Representative paths through the payment lifecycle.

| Case                | Path                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------ |
| Normal success      | T1 → T2 → T4 → T5 (hold, dispatch, settle, fee capture, commission)                        |
| Biller refusal      | T1 → T2 → T4 → T6 (release hold and write `RefundRecord(HOLD_RELEASE)`)                    |
| Live-biller timeout | T7 `Unknown`; re-query at 1/5/15 min (T9), then T10/T11 or T+1 escalation                  |
| NetCo batch         | T8 `PendingBatch`; result file gives T12/T13, missing file escalates at T+2 (T14)          |
| Dispatch aborted    | T1 → T2 → T19 (no external reference; release hold and write `RefundRecord(HOLD_RELEASE)`) |
| Refund              | T15 → `RefundRequested`; T17 approves or T18 returns the payment to `Completed`            |

A hold is never auto-released on silence. `Completed` is settled, not UML-final, and becomes operationally closed only after the refund deadline with no open request. `Failed` is settled once its hold release commits; a late capture after `Failed` is a reconciliation discrepancy, not a refund.

### 6.3 Sequence diagrams

**Table 14.** Sequence diagrams and the interactions they specify.

| ID         | Diagram                                         | Coverage                                                                                                                                                                                                                           |
| ---------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEQ-PAY    | `docs/design/seq-pay-a-bill.puml`               | Authentication and RBAC, durable idempotency and payload hash, fraud/limit checks, 5-minute quote, atomic Initiated and FundsHeld commits, four biller behaviours, timeout/Unknown, batch, settlement, hold release, notifications |
| SEQ-REFUND | `docs/design/seq-refund-completed-payment.puml` | Refund of a completed payment: refund window, support approval with step-up 2FA, refund saga across S3 and S2, retry by `(sagaId, step)`, rejection back to `Completed`                                                            |

<!-- pagebreak -->

## 7. Implementation foundation

### 7.1 Technology stack

**Table 15.** Runtime, framework, data, testing, quality and delivery choices.

| Area                 | Choice                                                        |
| -------------------- | ------------------------------------------------------------- |
| Runtime and language | Node.js 24.22.3, TypeScript 5.9                               |
| Framework            | NestJS 12, Joi validation                                     |
| Data                 | PostgreSQL 16, Prisma 6.19, Redis 8 with ioredis 5, Kafka 3.9 |
| Testing              | Jest 29, ts-jest, Supertest, `@nestjs/testing`                |
| Quality              | ESLint 9, Prettier 3                                          |
| Delivery             | Docker / Docker Compose, GitHub Actions                       |

### 7.2 Implementation status

**Table 16.** Implemented artefacts and their source locations.

| Area         | Current state                                                                                                                                                         | Source                                                                                                 |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Services     | Seven NestJS apps, one per subsystem, each with its own package, lockfile and Dockerfile                                                                              | `backend/apps/s1-access-security` … `s7-reconciliation`                                                |
| Feature code | Feature folders per app (`controller`, `service`, DTOs, entities, ports, repositories, adapters, workers); 46 documented operations implemented as RFC 7807 APIs      | `backend/apps/<service>/src/<feature>/`                                                                |
| Events       | Transactional outbox per producer; S3 publishes payment results to `paylink.payments` and `paylink.payment-results`; S6 consumes results and creates SMS + push tasks | `backend/apps/s3-payment-orchestration/src/outbox/`, `backend/apps/s6-notification/src/notifications/` |
| Shared code  | `@paylink/platform`: bootstrap, cache, config, contracts, database, health, http, common                                                                              | `backend/platform/`                                                                                    |
| Data         | Seven Prisma schemas and initial migrations, one per service                                                                                                          | `backend/apps/<service>/prisma/`                                                                       |
| Containers   | Multi-stage Dockerfile, production and hot-reload Compose files, profile-gated `shell` service                                                                        | `docker/`                                                                                              |
| CI           | `ci` gate plus path-filtered `lint`, `build`, `test` and `verify` jobs                                                                                                | `.github/workflows/ci.yml`                                                                             |
| Verification | Format, lint, build, migrations, service health, Kafka topics, unauthenticated 401 check, image smoke test                                                            | `scripts/verification/verify.sh`                                                                       |

The diagrams and requirements define the target behaviour; the repository delivers the seven-service implementation, the shared platform library and the DevOps foundation with the documented business routes implemented.

### 7.3 Verification procedure

Run from the profile-gated `shell` service, which has npm, the dependency tree, the source bind mount, Bash, the Docker CLI and the socket available:

```bash
docker compose -f docker/docker-compose.yml -f docker/docker-compose.override.yml \
  --profile tools run --rm shell
```

Then, inside the shell:

```bash
./scripts/verification/verify.sh
```

The script migrates every schema, waits for each service and for `http://127.0.0.1:3000/api/v1/health/ready`, lists the Kafka topics, asserts that `/api/v1/auth/me` returns an unauthenticated `401` problem+json response, and smoke-tests a standalone image.

### 7.4 Phase-2 delivery summary

Measured on 18 December 2026:

| Check                         | Result                                                        |
| ----------------------------- | ------------------------------------------------------------- |
| Unit + contract + boot suites | 121 suites passed, 18 integration suites skipped              |
| Tests in the unit run         | 1173 passed, 130 skipped (1303 collected)                     |
| Overall line coverage         | 71.91% (Jest global gate 68)                                  |
| Domain-folder line coverage   | 94.83% (gate 70, `backend/scripts/check-domain-coverage.mjs`) |
| Backend gate                  | `format:check`, `lint` and `build` pass                       |
| Frontend                      | `tsc --noEmit` and `vite build` pass                          |

Delivered in this phase:

- **S2 lookup operations.** `GET /customers` and `GET /wallets` return picker rows with masked phone numbers, opaque keyset cursors and agent scoping (an agent needs `customerId` and sees customer wallets only). Documented surface: 46 operations.
- **Payment notifications.** S3 publishes terminal outcomes to `paylink.payments` (S7 analytics) and `paylink.payment-results` (S6). The payload carries `state` and `customerId`. S6 creates one SMS and one push task per event, deduplicated per channel. `UNKNOWN` sends "sent to the biller, awaiting confirmation"; the later resolved event sends success or failure. The customer list is owner-scoped, so the owner field makes the tasks visible.
- **Admin configuration UX.** Fee and limit rules are edited by creating a new immutable version, promotions edit every field, money inputs use exact two-place EGP, step-up state is shown per form with expiry checks, badges keep the raw code in the tooltip, and lists distinguish empty from failed.
- **ElectroCo API v2.** Field-name translation, exact piaster conversion and HMAC signing stay inside the ElectroCo adapter (commit `53db5c5`).

Integration suites were not re-run in this phase; the last recorded run is 13 passed, 1 skipped.

<!-- pagebreak -->

## 8. AI-assisted workflow and design decisions

AI assistance was used throughout analysis and design. Every suggestion was reviewed against the financial-integrity constraints, and accepted, corrected and rejected outcomes are reflected in `requirements.md` and in the design-pattern write-ups.

The analysis resolved ambiguities A1–A17, recorded in `requirements.md`: the velocity boundary (sixth accepted attempt within 60 seconds), `queryStatus(reference)` for `Unknown` re-queries, refund semantics for failed payments, notification channels, idempotency placement in `s3_payment`, bounded holds, the 30-day Cairo-local refund window, callback acknowledgement versus financial effect, `retention_until` as compliance retention, locked-transaction balance projection reads, per-service outbox ordering, and audit traceability fields. Alternatives were compared against the financial-integrity constraints before adoption.

<!-- pagebreak -->

## 9. Conclusion

The project delivers a traceable requirements set, a seven-subsystem architecture evaluated against measurable quality attributes, domain and data models that preserve ledger-derived balances, scoped idempotency, bounded holds and atomic financial commits, and explicit behavioural models for the payment lifecycle and its critical interactions. Seven independently deployable services, a shared platform library and a reproducible container and CI foundation are in place, with 46 documented operations implemented.

The Phase-2 update closes the customer-facing gaps: customer and wallet lookup replaces raw UUID entry, payment results reach the customer on SMS and push with a first UNKNOWN message and a final resolved message, admin fee/limit/promotion configuration works through versioned writes, and ElectroCo API v2 is absorbed inside its adapter. The measured unit run is 121 suites and 1173 passing tests, with 71.91% overall line coverage and 94.83% domain-folder coverage. The principal remaining risk is the gap between the specified financial controls and their measured behaviour under load, addressed by ledger-invariant, concurrency and hard-case testing; integration suites were not re-run in this phase.

<!-- pagebreak -->

## References

[1] PayLink requirements specification. `requirements.md`.

[2] PayLink architecture and design document. `architecture/diagrams-and-design.md`.

[3] PayLink C4 diagram sources. `architecture/c4/`.

[4] PayLink subsystem style-view sources. `architecture/style/`.

[5] PayLink domain class diagram. `design/domain-class.puml`.

[6] PayLink entity–relationship diagram. `design/er.puml`.

[7] PayLink use-case, state and sequence diagram sources. `design/`.

[8] PlantUML documentation. `https://plantuml.com/`.

[9] C4 model documentation. `https://c4model.com/`.

<!-- pagebreak -->

## Appendix A — Glossary

- **2FA** — Two-factor authentication; required for all human roles and for sensitive actions through step-up verification.
- **Biller** — External utility or service provider integrated through an isolated adapter; ElectroCo, AquaCo, TopUpNet and NetCo.
- **C4** — A four-level model for communicating software architecture through context, container, component and code diagrams.
- **CAS** — Compare-and-set, the guarded update used to enforce legal payment-state transitions.
- **Schema** — One of `s1_access` … `s7_recon`; each is owned by exactly one service and holds that service's authoritative rows.
- **EGP** — Egyptian pound, the sole currency supported by the platform.
- **FR** — Functional requirement, numbered FR-1 to FR-31 in `requirements.md`.
- **HOLD_RELEASE** — A ledger reversal that returns held funds to available without creating a second credit.
- **Outbox** — A durable event log written in the same transaction as the domain effect to guarantee restart-safe publication.
- **QA** — Quality-attribute scenario, numbered QA1 to QA11 in `requirements.md`.
- **RBAC** — Role-based access control; authorisation is default-deny.
- **RPO / RTO** — Recovery point objective and recovery time objective; at most five minutes and one hour.
- **TPS** — Transactions per second; the peak design target is 100 payments per second.
- **T+x** — A settlement deadline measured as x days after the payment or file event.
- **US** — User story, numbered US-01 to US-31 in `requirements.md`.
