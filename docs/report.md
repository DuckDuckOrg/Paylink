# PayLink: Requirements, Architecture and Design

### Phase-1 Report — Advanced Software Engineering Project

| Document field     | Detail                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| Course             | Advanced Software Engineering                                                                  |
| Instructor         | Doctor Dosoky                                                                                  |
| Teaching assistant | TA Hager                                                                                       |
| Submitted by       | Ali Wael (20240354), Kevin Remon (20240431), Mohamed Ayman (20240481), Yossef Ayman (20240687) |
| Submission date    | 27 November 2026                                                                               |
| Document status    | Phase-1 submission                                                                             |
| Repository         | `https://github.com/DuckDuckOrg/Paylink`                                                       |

<!-- pagebreak -->

## Abstract

PayLink is a backend service for an Egyptian mobile-wallet and bill-payment platform that serves retail customers and authorised agents. The Phase-1 engineering specification covers wallet top-ups, bill inquiry and payment across four billers, fee and promotion calculation, agent commissions, transaction limits and fraud controls. Because the service holds monetary value, financial correctness is the dominant design constraint: the architecture must prevent double charges, lost funds and negative balances while preserving a complete and replayable audit trail. This report derives 31 functional requirements and 31 user stories from five business drivers, defines 11 measurable quality-attribute scenarios, proposes a seven-subsystem architecture documented with C4 and style views, specifies a domain model and a relational schema, and presents detailed behavioural designs for the payment lifecycle, a pay-a-bill interaction and a refund interaction. It also records the implementation status: the repository currently delivers seven independently deployable NestJS services, a shared platform library and a verified DevOps foundation, while every business route remains a `501` stub.

**Keywords:** software architecture, financial systems, double-entry ledger, idempotency, state machine, C4 model, quality attributes.

<!-- pagebreak -->

## Contents

1. [Introduction](#1-introduction)
   1. [Project team](#11-project-team)
   2. [Deliverables index](#12-deliverables-index)
2. [Requirements specification](#2-requirements-specification)
   1. [Business drivers](#21-business-drivers)
   2. [Requirement coverage](#22-requirement-coverage)
   3. [Biller contracts](#23-biller-contracts)
   4. [Functional requirements](#24-functional-requirements)
   5. [Non-functional requirements](#25-non-functional-requirements)
   6. [User stories](#26-user-stories)
3. [Architecture](#3-architecture)
   1. [Diagrams](#31-diagrams)
   2. [First-level decomposition](#32-first-level-decomposition)
   3. [Load estimation and architectural response](#33-load-estimation-and-architectural-response)
   4. [Architectural style fit](#34-architectural-style-fit)
   5. [Data-store selection](#35-data-store-selection)
4. [Domain model](#4-domain-model)
5. [Data design](#5-data-design)
6. [Behavioural design](#6-behavioural-design)
   1. [Use-case model](#61-use-case-model)
   2. [Payment lifecycle](#62-payment-lifecycle)
   3. [Sequence diagrams](#63-sequence-diagrams)
7. [Implementation foundation](#7-implementation-foundation)
   1. [Technology stack](#71-technology-stack)
   2. [Implementation status](#72-implementation-status)
   3. [Verification procedure](#73-verification-procedure)
8. [AI-assisted workflow and design decisions](#8-ai-assisted-workflow-and-design-decisions)
9. [Conclusion](#9-conclusion)
10. [References](#references)
11. [Appendix A — Glossary](#appendix-a--glossary)

<!-- pagebreak -->

### List of tables

1. Project team membership
2. Deliverables index
3. Business drivers
4. Requirement coverage
5. Biller contracts
6. Functional requirements
7. Quality-attribute scenarios
8. User stories
9. Diagram inventory
10. First-level decomposition
11. Load estimation and architectural response
12. Architectural style fit
13. Data-store selection
14. Domain-model areas
15. Logical schema areas
16. Representative lifecycle paths
17. Sequence diagrams
18. Technology stack
19. Implementation status

<!-- pagebreak -->

## 1. Introduction

This report documents the Phase-1 engineering specification of PayLink. It states the problem context and normative requirements, evaluates the architecture against measurable quality attributes, specifies the domain and data models, describes the behavioural design, and records the implementation foundation delivered so far. Section 2 presents the requirements, Section 3 the architecture, Sections 4 and 5 the static models, Section 6 the behavioural models, Section 7 the implementation foundation, Section 8 the AI-assisted workflow, and Section 9 concludes the report. Section numbers cited inside the requirement and user-story tables refer to `requirements.md`.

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

Repository: `https://github.com/DuckDuckOrg/Paylink`

<!-- pagebreak -->

## 2. Requirements specification

PayLink is a backend service for an Egyptian mobile-wallet and bill-payment platform serving retail customers and authorised agents. Its scope includes wallet top-ups, bill inquiry and payment across four billers, fee and promotion calculation, agent commissions, transaction limits and fraud controls. Because the service manages monetary value, financial correctness is the primary design constraint: the system must prevent double charges, loss of funds and negative balances while preserving a complete and replayable audit trail. The normative specification is [`requirements.md`](requirements.md); this section summarises its scope and traces it to the design that follows.

### 2.1 Business drivers

**Table 3.** Business drivers and their architectural significance.

| ID  | Driver                                      | Why it matters                                                                |
| --- | ------------------------------------------- | ----------------------------------------------------------------------------- |
| BD1 | Financial integrity & regulatory compliance | Double charges or lost funds destroy trust and trigger regulatory penalties   |
| BD2 | Rapid biller onboarding                     | New utility companies must be integrated without risky core changes           |
| BD3 | Peak-load resilience                        | Month-end traffic spikes must not halt the platform or cascade biller outages |
| BD4 | Multi-channel reach (App + Agents)          | Serves both direct mobile users and cash-paying customers via agents          |
| BD5 | Fee & commission monetisation               | Revenue depends on accurate fees, commissions and promotions                  |

<!-- pagebreak -->

### 2.2 Requirement coverage

**Table 4.** Requirement sets, priority distribution and authoritative source.

| Set                                      | Count | Priority split                                                                                                                                                       | Source                 |
| ---------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Functional requirements (FR-1 … FR-31)   | 31    | 22 Must, 8 Should, 1 Could                                                                                                                                           | `docs/requirements.md` |
| User stories (US-01 … US-31)             | 31    | 22 Must, 8 Should, 1 Could                                                                                                                                           | `docs/requirements.md` |
| Quality-attribute scenarios (QA1 … QA11) | 11    | Correctness, performance, resilience, modifiability, auditability, testability, reliability, cost, security, availability, observability                             | `docs/requirements.md` |
| Constraints (C1 … C10)                   | 10    | Ledger-only balances, strict state machine, two-phase hold, runtime config, audit, simulated providers, atomic commit, durable dedup, bounded holds, versioned rules | `docs/requirements.md` |

Key normative rules: exact `DECIMAL(14,2)` EGP amounts with half-up rounding; Egypt-local (`Africa/Cairo`) calendar days; globally unique payment references; scoped durable idempotency with payload hashes; balances derived from immutable ledger lines; and a compare-and-set payment state machine with payment state, history, ledger, audit, outbox and idempotency committed atomically.

<!-- pagebreak -->

### 2.3 Biller contracts

**Table 5.** External biller protocols and finality conditions.

| Biller    | Protocol                | Finality                                                               |
| --------- | ----------------------- | ---------------------------------------------------------------------- |
| ElectroCo | REST/JSON               | Immediate response; final on success or refusal                        |
| AquaCo    | SOAP-style XML          | Validates account first; immediate final response                      |
| TopUpNet  | REST/JSON, non-blocking | Async submission; final by signed callback or `queryStatus(reference)` |
| NetCo     | CSV file batch          | No real-time inquiry; result file on a later day, T+2 maximum hold     |

### 2.4 Functional requirements

**Table 6.** Functional requirements and assigned priorities.

| ID    | Requirement                                                                                                                                                                                                                                                                                                                                                                                     | Priority |
| :---- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------- |
| FR-1  | A customer can register and has a basic verification level                                                                                                                                                                                                                                                                                                                                      | Must     |
| FR-2  | A customer can be upgraded to verified, which raises limits                                                                                                                                                                                                                                                                                                                                     | Should   |
| FR-3  | A customer can view wallet balance (available and held) and transaction history                                                                                                                                                                                                                                                                                                                 | Must     |
| FR-4  | A customer can top up by simulated card or authorized agent cash; the source is charged or the agent float debited, and an immutable top-up ledger entry is created atomically                                                                                                                                                                                                                  | Must     |
| FR-5  | Every balance change creates immutable double-entry ledger lines; available and held are derived from the ledger and any projection is a rebuildable cache                                                                                                                                                                                                                                      | Must     |
| FR-6  | An admin can add, edit and disable billers and services                                                                                                                                                                                                                                                                                                                                         | Must     |
| FR-7  | A customer can see the list of billers and the input fields each requires                                                                                                                                                                                                                                                                                                                       | Must     |
| FR-8  | A customer can inquire about a bill and see amount, fee, total, fee-rule version and a 5-minute quote without moving funds                                                                                                                                                                                                                                                                      | Must     |
| FR-9  | A customer can pay a bill from the wallet                                                                                                                                                                                                                                                                                                                                                       | Must     |
| FR-10 | A repeated request with the same scoped idempotency key returns the original stored result for payments, refunds, support decisions and no-op explanations; the record is claimed by a unique insert in the owning schema, completed in the same local transaction as the domain effect, retained per `retention_until` (never a TTL), with Redis only as a cache                               | Must     |
| FR-11 | A payment follows the Section 2.5 state machine and no other transitions; transitions use compare-and-set and write state history                                                                                                                                                                                                                                                               | Must     |
| FR-12 | Funds are held with double-entry lines before the biller call, settled on success, and released on failure with a `RefundRecord(type=HOLD_RELEASE)` — never a second credit                                                                                                                                                                                                                     | Must     |
| FR-13 | A live-biller timeout becomes `Unknown` with bounded re-queries at 1, 5 and 15 minutes then T+1 reconciliation; NetCo becomes `PendingBatch` with T+2 maximum hold and support escalation                                                                                                                                                                                                       | Must     |
| FR-14 | The system verifies TopUpNet callbacks over the exact raw body (signature, nonce, timestamp), durably inserts `(biller_id, event_id)` before acknowledging with `200`, and consumes the event in the same transaction as the legal state change; duplicate, replayed or out-of-order events cause no second financial effect                                                                    | Must     |
| FR-15 | The system supports four billers with distinct formats: ElectroCo (REST/JSON), AquaCo (SOAP/XML), TopUpNet (async REST/callback) and NetCo (CSV batch), each behind an isolated adapter                                                                                                                                                                                                         | Must     |
| FR-16 | Fees follow Section 2.6 including promotion windows, and the quoted fee version is locked at inquiry                                                                                                                                                                                                                                                                                            | Must     |
| FR-17 | An agent can pay on behalf of a customer and accrues 40% of the collected service fee as commission, reversed on refund                                                                                                                                                                                                                                                                         | Should   |
| FR-18 | Payments outside 5–10,000 EGP, above the single-payment cap or above the tier daily limit are rejected before hold with a clear reason; daily allowance is enforced atomically                                                                                                                                                                                                                  | Must     |
| FR-19 | The 6th accepted payment attempt within a rolling 60 seconds blocks the account for 10 minutes; the block is durable and idempotent retries are excluded                                                                                                                                                                                                                                        | Should   |
| FR-20 | A support employee can search a payment by reference and see its full history                                                                                                                                                                                                                                                                                                                   | Must     |
| FR-21 | A support employee can block and unblock an account with a reason                                                                                                                                                                                                                                                                                                                               | Should   |
| FR-22 | A customer receives both SMS and push on completion, failure, TopUpNet pending, NetCo batch submission, NetCo final result and refund; notifications are deduplicated per `(event, channel)`                                                                                                                                                                                                    | Must     |
| FR-23 | A failed notification is retried 3 times (4 attempts total) with exponential backoff then marked undelivered, without changing payment state                                                                                                                                                                                                                                                    | Should   |
| FR-24 | An admin can edit fee, promotion and limit values at runtime; changes are versioned and affect only quotes created after the change                                                                                                                                                                                                                                                             | Must     |
| FR-25 | Every money movement and admin action writes an immutable audit record with who, when, why and reason in the same local transaction as the change it records, in the owning service's schema; audit is retained for 7 years                                                                                                                                                                     | Must     |
| FR-26 | The system produces a daily reconciliation report from settlement files for all four billers                                                                                                                                                                                                                                                                                                    | Should   |
| FR-27 | A customer can request a refund of a completed payment within the refund window (support-approved reversal of principal, fee and commission); only `Completed` payments are refundable; a failed payment is settled by hold release and a late capture after `Failed` is a reconciliation discrepancy, not a second credit; a rejected request may be resubmitted while the window remains open | Must     |
| FR-28 | An admin can view daily totals: payments, fees earned, commissions paid, failures per biller                                                                                                                                                                                                                                                                                                    | Could    |
| FR-29 | Human actors authenticate with 2FA and are authorized by default-deny RBAC per Section 2.3; sensitive actions require step-up 2FA                                                                                                                                                                                                                                                               | Must     |
| FR-30 | Webhooks are accepted only with a valid signature over the timestamp, nonce and raw body, a fresh timestamp and an unused nonce; `200` means durable intake only, not financial completion; duplicates, replays and out-of-order callbacks cannot change settled state                                                                                                                          | Must     |
| FR-31 | Each service commits the records it owns atomically in one local transaction: payment state, history, ledger lines, audit, outbox, idempotency record and retry state. Cross-service steps are saga steps with a named compensation; ledger zero-sum invariants hold after every service commit                                                                                                 | Must     |

<!-- pagebreak -->

### 2.5 Non-functional requirements

Non-functional requirements are expressed as quality-attribute scenarios. Each scenario specifies a stimulus, an environment or condition, and a measurable response.

**Table 7.** Quality-attribute scenarios and response measures.

| ID       | Quality Attribute                 | Scenario                                                                                                                                                                                          | Response Measure                                                                                                                                                                                                                        |
| :------- | :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **QA1**  | **Correctness**                   | ≥20 concurrent requests hit one wallet where funds cover only some of them; duplicate payment/refund requests arrive with the same key; identical callbacks arrive concurrently and are reordered | Zero double charges, zero negative balances and zero duplicate biller submissions; exactly one callback row per `(biller_id,event_id)`; ledger zero-sum invariants hold after every test                                                |
| **QA2**  | **Performance (throughput)**      | Customers and agents submit payment requests under peak load against the mock billers, spread over ≥50 wallets                                                                                    | 100 payments/s sustained for 60 s; p95 ≤ 500 ms and p99 ≤ 2 s for the accept/hold decision; error rate < 0.1% excluding injected biller failures                                                                                        |
| **QA3**  | **Resilience (fault isolation)**  | One external biller returns 5xx or times out for 60 s while payments to other billers continue                                                                                                    | ≥99% of payments to healthy billers are still accepted; per-biller circuit breaker opens within 3 consecutive failures; no thread-pool or connection-pool exhaustion                                                                    |
| **QA4**  | **Modifiability**                 | Engineering onboards a new biller with a new protocol/format (e.g. `GasCo`)                                                                                                                       | Change touches only the `biller-integration` feature and configuration; no other app changes; the new adapter passes contract tests                                                                                                     |
| **QA5**  | **Auditability**                  | Any balance-changing transaction (top-up, hold, settlement, release, refund, commission) occurs                                                                                                   | 100% of money movements and admin actions have an audit record with who/when/why/reason in the same transaction; daily replay of audit ↔ ledger shows zero gaps                                                                         |
| **QA6**  | **Testability**                   | Automated test suite runs against core payment, ledger, fee, limit and fraud rules in CI                                                                                                          | ≥70% line and ≥60% branch coverage on those domain modules; 100% coverage of ledger invariant checks; no live biller or gateway required                                                                                                |
| **QA7**  | **Reliability**                   | A live biller call times out leaving `Unknown`, NetCo result file is late, or an SMS/push send fails                                                                                              | `Unknown` re-queried at 1/5/15 min and resolved or escalated by T+1; `PendingBatch` final by T+2; ≥99% of injected timeouts resolve within 24 h; notifications make ≤4 attempts then mark undelivered without changing payment state    |
| **QA8**  | **Cost efficiency**               | Traffic fluctuates between off-peak days and month-end surges; retries and batch billers are active                                                                                               | Retries bounded at 3 per `Unknown` payment and 3 per notification; NetCo sends 1 file/day/biller; infrastructure sized for 100 TPS peak, not sustained 24 h; hot store ≤90 days; alert when monthly gateway spend reaches 80% of budget |
| **QA9**  | **Security & privacy**            | Human actors log in and sensitive admin/support actions are attempted                                                                                                                             | 2FA enforced for all human roles; TLS 1.2+ in transit and PII encrypted at rest; no card PAN stored; secrets in a vault and rotatable without redeploy; PII access audited; high/critical findings = 0                                  |
| **QA10** | **Availability & recoverability** | Database or biller integration is restored after a simulated failure                                                                                                                              | 99.9% monthly availability; RPO ≤ 5 min and RTO ≤ 1 h; monthly restore drill passes; replay from ledger/audit reproduces every balance exactly                                                                                          |
| **QA11** | **Observability**                 | An operator investigates a failed or delayed payment                                                                                                                                              | Any payment reference is traceable across S1 → owning service → S5 → Kafka; metrics exist for TPS, oldest hold, `Unknown` count, biller error rate and notification lag; alerts fire within 1 min of a threshold breach                 |

<!-- pagebreak -->

### 2.6 User stories

**Table 8.** User stories in _As a … I want … so that …_ form with Given/When/Then acceptance criteria. Each story is traceable to a functional requirement.

| ID        | Story Title                                   | Priority & Ref   | User Story                                                                                                                                                                                                           | Acceptance Criteria (Given / When / Then)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :-------- | :-------------------------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **US-01** | Register account                              | Must (`FR-1`)    | **As a** customer, **I want** to register an account, **so that** I can access PayLink wallet services.                                                                                                              | **Given** I provide valid registration details<br>**When** I submit the registration request<br>**Then** a customer account is created with the Basic verification level and I can authenticate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **US-02** | Upgrade verification tier                     | Should (`FR-2`)  | **As a** Basic customer, **I want** my account upgraded to the Verified tier, **so that** I receive higher single and daily transaction limits.                                                                      | **Given** I have an active Basic account and meet the verification criteria<br>**When** my verification is approved<br>**Then** my account tier updates to Verified and my single and daily limits reflect the Verified tier limits.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **US-03** | View balance and history                      | Must (`FR-3`)    | **As a** customer, **I want** to view my available balance, held balance, and transaction history, **so that** I can track my funds accurately.                                                                      | **Given** I am authenticated<br>**When** I request my wallet balance and transaction history<br>**Then** I see my available and held balances computed from the ledger along with a chronological list of transactions.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **US-04** | Top up wallet                                 | Must (`FR-4`)    | **As a** customer or agent-assisted customer, **I want** to top up my wallet via simulated card or agent cash, **so that** I have funds to pay bills.                                                                | **Given** I have an active wallet and a valid top-up source<br>**When** I submit a top-up request<br>**Then** the source is authorized (card) or the agent float is debited, a double-entry top-up ledger line is recorded atomically with audit, and my available balance increases only after that confirmation.                                                                                                                                                                                                                                                                                                                                                     |
| **US-05** | Ledger-backed balance changes                 | Must (`FR-5`)    | **As a** regulator or auditor, **I want** every balance change recorded as an immutable ledger entry, **so that** all wallet balances are fully traceable.                                                           | **Given** any wallet-affecting operation occurs<br>**When** the financial step completes<br>**Then** immutable double-entry ledger lines are written, available and held balances are derived strictly from those lines, and any materialized projection is rebuildable and never authoritative.                                                                                                                                                                                                                                                                                                                                                                       |
| **US-06** | Manage billers and services                   | Must (`FR-6`)    | **As an** admin, **I want** to add, edit, and disable billers and services, **so that** I can control available payment targets without redeploying.                                                                 | **Given** I am an authenticated admin<br>**When** I create, update, or disable a biller or service<br>**Then** the catalog changes take effect immediately at runtime and the action is recorded in the audit log.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **US-07** | View biller catalog and input fields          | Must (`FR-7`)    | **As a** customer, **I want** to view active billers and their required input fields, **so that** I can submit valid bill inquiries.                                                                                 | **Given** enabled billers and services exist in the catalog<br>**When** I view the biller catalog<br>**Then** I see all active billers, their services, and the required input fields for each service.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **US-08** | Bill inquiry before payment                   | Must (`FR-8`)    | **As a** customer, **I want** to run a bill inquiry and preview the bill amount, fee, and total before paying, **so that** I can confirm the exact cost.                                                             | **Given** I provide valid input fields for an active biller service<br>**When** I submit a bill inquiry<br>**Then** the system retrieves the bill amount, calculates the fee from Section 2.6, and returns amount, fee, total, fee-rule version and a 5-minute quote without deducting funds.                                                                                                                                                                                                                                                                                                                                                                          |
| **US-09** | Pay bill from wallet                          | Must (`FR-9`)    | **As a** customer, **I want** to pay a bill from my wallet balance, **so that** I can settle bills digitally without waiting in queues.                                                                              | **Given** I have an active account, sufficient available balance, and a valid payment request<br>**When** I confirm the payment<br>**Then** the system processes the payment through the payment lifecycle and returns its resolved or pending status.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **US-10** | Idempotent payment request                    | Must (`FR-10`)   | **As a** customer, **I want** repeated payment requests with the same idempotency key to return the original result, **so that** network retries never double-charge me.                                             | **Given** a payment request with idempotency key $K$ has already been processed<br>**When** I submit a duplicate request with the same key $K$<br>**Then** the system returns the original stored response from the durable idempotency record and performs no duplicate ledger or biller operations; the same key with a different payload is rejected.                                                                                                                                                                                                                                                                                                               |
| **US-11** | Enforce payment lifecycle                     | Must (`FR-11`)   | **As a** system operator, **I want** payments restricted strictly to legal lifecycle transitions, **so that** payment states remain consistent under all conditions.                                                 | **Given** a payment is in a specific lifecycle state<br>**When** an internal or external event triggers a state transition<br>**Then** only transitions defined in the Section 2.5 state machine succeed and any illegal transition is rejected and logged.                                                                                                                                                                                                                                                                                                                                                                                                            |
| **US-12** | Hold funds before biller call                 | Must (`FR-12`)   | **As a** customer, **I want** funds placed on hold before the external biller is called and released automatically on failure, **so that** I am never charged for an unfulfilled payment.                            | **Given** I initiate a valid bill payment<br>**When** the system prepares to call the external biller<br>**Then** the quoted total is placed on hold with double-entry lines first, settled on biller success, or released back to available with a `RefundRecord(HOLD_RELEASE)` audit record on biller failure — never a second credit.                                                                                                                                                                                                                                                                                                                               |
| **US-13** | Resolve unknown biller timeout                | Must (`FR-13`)   | **As an** operations team member, **I want** timed-out biller calls marked `Unknown` and automatically re-queried, **so that** uncertain payment outcomes are resolved safely.                                       | **Given** an external biller request times out<br>**When** the timeout occurs<br>**Then** a live-biller timeout transitions the payment to `Unknown` with funds held and bounded re-queries at 1, 5 and 15 minutes before T+1 reconciliation; a NetCo payment transitions to `PendingBatch` and is escalated at T+2 if no result file arrives.                                                                                                                                                                                                                                                                                                                         |
| **US-14** | Handle async callbacks idempotently           | Must (`FR-14`)   | **As a** system integrator, **I want** asynchronous callbacks from TopUpNet verified and deduplicated, **so that** repeated callbacks never trigger duplicate financial effects.                                     | **Given** TopUpNet sends a signed payment status callback<br>**When** the same callback is delivered twice, concurrently or after a stale status<br>**Then** the first delivery is durably stored once and acknowledged with `200`, the financial effect is applied asynchronously in one state-change transaction that marks the event consumed, and duplicates/replays return `200` without a second effect (a stale success on a released payment is flagged as a reconciliation discrepancy).                                                                                                                                                                      |
| **US-15** | Support multiple biller formats               | Must (`FR-15`)   | **As a** developer, **I want** four billers with distinct protocols and formats supported behind isolated adapters, **so that** new billers can be onboarded without altering core payment logic.                    | **Given** adapters are configured for ElectroCo (REST/JSON), AquaCo (SOAP/XML), TopUpNet (async REST/callback) and NetCo (CSV batch)<br>**When** inquiries or payments are executed for each biller<br>**Then** each biller communicates through its dedicated adapter and resilience guard without modifying core orchestration logic, and adding a fifth biller (e.g. `GasCo`) touches only the integration module and configuration.                                                                                                                                                                                                                                |
| **US-16** | Calculate fees and promotions                 | Must (`FR-16`)   | **As a** customer, **I want** service fees calculated according to biller rules and active promotion periods, **so that** I am charged the exact promotional or standard total.                                      | **Given** a biller has a configured fee rule and an optional active promotion period<br>**When** I run a bill inquiry or execute a payment<br>**Then** the system applies the exact Section 2.6 formula with half-up rounding, uses zero fee during an active promotion for that biller, and locks the fee-rule version in the quote.                                                                                                                                                                                                                                                                                                                                  |
| **US-17** | Agent-assisted payment and commission         | Should (`FR-17`) | **As a** retail agent, **I want** to pay bills on behalf of customers and earn commission, **so that** I am compensated for assisted transactions.                                                                   | **Given** I am an authorized retail agent submitting a payment on behalf of a customer<br>**When** the payment completes successfully<br>**Then** a commission equal to 40% of the collected service fee is accrued to the agent payable ledger account and audit log, and reversed if the payment is refunded.                                                                                                                                                                                                                                                                                                                                                        |
| **US-18** | Enforce payment limits                        | Must (`FR-18`)   | **As a** compliance officer, **I want** payments exceeding single-payment or tier daily limits rejected with a clear reason, **so that** regulatory and KYC limits are enforced.                                     | **Given** a customer has configured minimum, maximum, single-payment, and tier daily limits<br>**When** a payment attempt exceeds any applicable limit<br>**Then** the payment is rejected before placing a hold, no funds are captured, a clear rejection reason is returned, and the daily allowance is checked with an atomic per-customer counter.                                                                                                                                                                                                                                                                                                                 |
| **US-19** | Velocity blocking                             | Should (`FR-19`) | **As a** fraud analyst, **I want** the 6th accepted payment attempt within 60 seconds to block the account for 10 minutes, **so that** automated abuse is contained immediately.                                     | **Given** an account has already made 5 accepted payment attempts within the past 60 seconds<br>**When** a 6th accepted attempt arrives within that window<br>**Then** the 6th attempt is rejected and the account is blocked for 10 minutes with durable block state, a clear reason and an audit record; idempotent retries and already-rejected attempts do not count toward the threshold.                                                                                                                                                                                                                                                                         |
| **US-20** | Support payment lookup                        | Must (`FR-20`)   | **As a** support employee, **I want** to search any payment by reference and inspect its complete history, **so that** I can investigate and resolve customer inquiries quickly.                                     | **Given** I am an authenticated support employee<br>**When** I search for a payment by its unique reference<br>**Then** I view the payment details, full lifecycle state transitions, ledger entries, and associated audit records.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **US-21** | Block and unblock account                     | Should (`FR-21`) | **As a** support employee, **I want** to manually block and unblock customer accounts with a documented reason, **so that** I can respond to fraud alerts or resolved disputes.                                      | **Given** I am an authenticated support employee<br>**When** I block or unblock an account and provide a reason<br>**Then** the account status updates immediately, subsequent payment attempts are blocked or permitted accordingly, and the action is audit logged.                                                                                                                                                                                                                                                                                                                                                                                                  |
| **US-22** | Payment notifications                         | Must (`FR-22`)   | **As a** customer, **I want** to receive both SMS and push notifications when a payment completes or fails, **so that** I am immediately informed of the outcome.                                                    | **Given** a payment reaches `Completed`, `Failed`, `PendingBatch`, a NetCo final result or `Refunded`<br>**When** the outcome event is published<br>**Then** S6 Notification dispatches both an SMS and a push notification, deduplicated per `(event, channel)`.                                                                                                                                                                                                                                                                                                                                                                                                      |
| **US-23** | Notification retry and undelivered status     | Should (`FR-23`) | **As an** operations team member, **I want** failed notifications retried up to 3 times before being marked undelivered, **so that** transient gateway failures are recovered without affecting payment state.       | **Given** an SMS or push notification fails to send through the external gateway<br>**When** the retry handler processes the failure<br>**Then** the system makes up to 3 retries (4 attempts total) with exponential backoff and marks the task undelivered if all fail, without altering payment state.                                                                                                                                                                                                                                                                                                                                                              |
| **US-24** | Runtime configuration                         | Should (`FR-24`) | **As an** admin, **I want** to update service fees, promotion periods, and transaction limits at runtime without redeploying, **so that** business rules can adapt safely and immediately.                           | **Given** I am an authenticated admin<br>**When** I update fee rules, promotion windows, or single/daily limits<br>**Then** the changes are versioned, apply only to quotes created after the change without service redeployment, and are audit logged; existing locked quotes keep their original fee.                                                                                                                                                                                                                                                                                                                                                               |
| **US-25** | Audit log for money/admin actions             | Must (`FR-25`)   | **As a** regulator or auditor, **I want** every money movement and administrative action recorded in an immutable audit log with actor, timestamp, and reason, **so that** the system maintains 100% accountability. | **Given** any money movement or administrative configuration/account action occurs<br>**When** the transaction is committed<br>**Then** an immutable audit record is stored in the same transaction capturing who performed the action, when it occurred, what entity changed, and why, with append-only retention of 7 years.                                                                                                                                                                                                                                                                                                                                         |
| **US-26** | Daily reconciliation report                   | Should (`FR-26`) | **As a** support or finance operator, **I want** a daily reconciliation report generated from external biller settlement files, **so that** missing or mismatched transactions are detected.                         | **Given** a biller's daily settlement file is ingested<br>**When** the nightly reconciliation job runs<br>**Then** the system compares settlement records against recorded payments, flags any discrepancies without mutating balances automatically, and generates a reviewable report.                                                                                                                                                                                                                                                                                                                                                                               |
| **US-27** | Refund payment (completed or captured failed) | Should (`FR-27`) | **As a** customer, **I want** to request a refund for a completed payment subject to support approval, **so that** erroneous settled charges can be reversed cleanly.                                                | **Given** I have a completed payment eligible for refund<br>**When** I submit a refund request and an authorized support employee approves it<br>**Then** a support-approved reversing entry credits my available balance and reverses the fee and agent commission, the payment moves to `Refunded`, and an audit record and notification are written; if the payment had merely failed with released funds, the response states that no captured charge exists and only a `RefundRecord(HOLD_RELEASE)` is created — no second credit; a repeated request with the same idempotency key returns the same stored result, including the no-captured-charge explanation. |
| **US-28** | Daily admin totals                            | Could (`FR-28`)  | **As an** admin, **I want** to view daily aggregated totals for payments, fees earned, commissions paid, and failures per biller, **so that** I can monitor platform performance and revenue.                        | **Given** I am an authenticated admin<br>**When** I request the daily summary for a specific date<br>**Then** I see total payment volume, fees earned, agent commissions paid, and failure counts broken down per biller.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **US-29** | Authenticate with 2FA and RBAC                | Must (`FR-29`)   | **As a** customer, agent, admin or support employee, **I want** to log in with 2FA and access only my permitted actions, **so that** accounts and financial controls cannot be abused.                               | **Given** I have valid credentials and a current OTP<br>**When** I authenticate and request an action outside my role<br>**Then** a token is issued only after successful 2FA, the action is allowed or denied by default-deny RBAC, sensitive actions require step-up 2FA, and every failure is audit logged.                                                                                                                                                                                                                                                                                                                                                         |
| **US-30** | Verify and order webhooks                     | Must (`FR-30`)   | **As a** system integrator, **I want** every callback verified and ordered, **so that** replayed or stale status updates cannot change a settled payment.                                                            | **Given** TopUpNet sends a callback with signature, nonce and timestamp<br>**When** the same nonce is replayed, the signature is invalid, or an older status arrives after the payment advanced<br>**Then** the callback is acknowledged only after durable intake, processed once if legal, and invalid/replayed/stale deliveries are audited and ignored without changing money; a stale success on a released payment is flagged as a reconciliation discrepancy.                                                                                                                                                                                                   |
| **US-31** | Atomic financial commit                       | Must (`FR-31`)   | **As a** regulator, **I want** each payment commit to include all financial records, **so that** no partial or unbalanced state can exist after a crash.                                                             | **Given** a payment reaches a state transition with a ledger effect<br>**When** the transaction commits<br>**Then** payment state, state history, ledger lines, audit, outbox, idempotency record and retry state are all committed together; after a simulated crash/restart, replay shows zero-sum ledger balances and no duplicate effects.                                                                                                                                                                                                                                                                                                                         |

<!-- pagebreak -->

## 3. Architecture

The complete engineering design is documented in [`architecture/diagrams-and-design.md`](architecture/diagrams-and-design.md). C4 sources reside in `architecture/c4/` and per-subsystem style views in `architecture/style/`. Section 3.1 identifies the diagrams; the following subsections present the decomposition, load estimates, style evaluation and storage decisions.

### 3.1 Diagrams

**Table 9.** Diagram inventory and source files.

| ID    | Diagram                                                                 | Source                                |
| ----- | ----------------------------------------------------------------------- | ------------------------------------- |
| C4-L1 | System context — PayLink Backend                                        | `c4/c4-l1-system-context.puml`        |
| C4-L2 | Containers — the seven services, Kafka, Redis and one PostgreSQL server | `c4/c4-l2-container.puml`             |
| C4-L3 | Component views for S1, S2–S6 and S7                                    | `c4/c4-l3-*.puml`                     |
| S1–S7 | Subsystem style views with justification and trade-off tables           | `style/s1-*.puml` … `style/s7-*.puml` |

<!-- pagebreak -->

### 3.2 First-level decomposition

**Table 10.** First-level subsystems, responsibilities and dominant quality attributes.

| ID  | Subsystem                    | Responsibility                                                                       | Dominant QA                |
| --- | ---------------------------- | ------------------------------------------------------------------------------------ | -------------------------- |
| S1  | Access & Security Gateway    | 2FA, default-deny RBAC, rate limiting, signed webhook intake                         | Security, performance      |
| S2  | Account & Ledger             | Accounts, wallets, double-entry ledger, holds, top-ups, refund ledger credits, audit | Correctness, auditability  |
| S3  | Payment Orchestration        | State machine, idempotency, quotes, fees, commissions, Unknown resolution            | Correctness, reliability   |
| S4  | Fraud & Risk Control         | Blocked accounts, amount/tier limits, velocity rule                                  | Correctness, modifiability |
| S5  | Biller Catalog & Integration | Runtime catalog, four isolated adapters, per-biller circuit breakers                 | Modifiability, resilience  |
| S6  | Notification                 | Its transactional outbox, dedup per `(event, channel)`, SMS and push with backoff    | Reliability, cost          |
| S7  | Reconciliation & Reporting   | Nightly settlement comparison, discrepancy reports, daily totals                     | Auditability, correctness  |

Traceability from each FR/QA to an owning subsystem (●) and supporting subsystems (○) is recorded in the design document; S2, S3 and S5 own most financial and integration requirements.

### 3.3 Load estimation and architectural response

**Table 11.** Estimated load measures and the corresponding architectural response.

| Measure                                | Result                    | Architectural response                                                   |
| -------------------------------------- | ------------------------- | ------------------------------------------------------------------------ |
| 100 TPS peak / ~0.17 TPS average       | 6,000 requests per minute | Fine-grained wallet locking, connection pooling, non-blocking I/O        |
| ~1,400 ledger/audit writes/s           | ~13–15 rows per payment   | Short ACID transactions, indexed lookups, rebuildable balance projection |
| Four billers, three live and one batch | 10 s live timeout         | Ports and adapters with bulkhead isolation and circuit breakers          |
| ~33,000 alerts/day                     | ~220/s peak               | Transactional outbox, worker queue, bounded retries                      |
| ~30–77 GB/year append-only data        | 90-day hot window         | Hot/cold tiered storage; provision ≥40 GB                                |

<!-- pagebreak -->

### 3.4 Architectural style fit

The rating scale denotes strength of fit: five filled circles indicate a dominant style, three a supporting style, and one a marginal style; open circles denote a poor fit.

**Table 12.** Fit of candidate architectural styles to each subsystem.

| Subsystem | Client–Server | Layered | Modular monolith | Microservice | Pipe & Filter | Messaging | Event driven | Hexagonal |
| --------- | ------------: | ------: | ---------------: | -----------: | ------------: | --------: | -----------: | --------: |
| S1        |         ●●●●● |   ●●●○○ |            ●●○○○ |        ●●○○○ |         ●○○○○ |     ●●○○○ |        ●○○○○ |     ●●○○○ |
| S2        |         ●●●○○ |   ●●●●○ |            ●●●●● |        ●●○○○ |         ●○○○○ |     ●○○○○ |        ●●○○○ |     ●●●○○ |
| S3        |         ●●●○○ |   ●●●●○ |            ●●●●● |        ●●○○○ |         ●○○○○ |     ●●●○○ |        ●●●○○ |     ●●●○○ |
| S4        |         ●●○○○ |   ●●●○○ |            ●●●○○ |        ●○○○○ |         ●●●●● |     ●○○○○ |        ●○○○○ |     ●●○○○ |
| S5        |         ●●●○○ |   ●●●○○ |            ●●●○○ |        ●●●○○ |         ●○○○○ |     ●●●○○ |        ●●○○○ |     ●●●●● |
| S6        |         ●●○○○ |   ●●○○○ |            ●●○○○ |        ●●●○○ |         ●○○○○ |     ●●●●● |        ●●●●● |     ●●●○○ |
| S7        |         ●●●○○ |   ●●●○○ |            ●●●●○ |        ●●○○○ |         ●●●○○ |     ●●○○○ |        ●●○○○ |     ●●○○○ |

<!-- pagebreak -->

### 3.5 Data-store selection

**Table 13.** Data categories, selected stores and selection rationale.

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

The domain model is specified in [`design/domain-class.puml`](design/domain-class.puml) (`@startuml PayLink_Domain_Class_Diagram`) and is organised into Accounts and Wallets, Biller Catalog, and Payment Processing. Implementation-level classes such as controllers, DTOs and repositories are deliberately excluded so that the model remains at the problem-domain level.

**Table 14.** Domain areas with their entities and selected value objects.

| Domain area          | Entities                                                                          | Selected value objects                                                                                                     |
| -------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Accounts and Wallets | Account, Customer, Agent, Wallet, LedgerEntry, Hold, TopUp, Refund, AuditRecord   | Money, VerificationLevel, Limits, BlockStatus, ActorRole, WalletBalance, HoldStatus, TopUpSource, RefundKind               |
| Biller Catalog       | Biller, Service                                                                   | FeeRule, FeeTier, PromotionWindow, RequiredInputField                                                                      |
| Payment Processing   | Payment, PaymentTransition, NotificationTask, SettlementRecord, DiscrepancyReport | PaymentState, IdempotencyKey, RequerySchedule, CallbackResult, Commission, BillQuote, FieldValue, Discrepancy, DailyTotals |

Modelling decisions follow the normative rules: money is a `Money` value object rather than a primitive; payment, ledger entry, hold, top-up and refund remain distinct concepts; enums represent lifecycle states and verification tiers; and composition/aggregation is used only where ownership is semantically justified.

<!-- pagebreak -->

## 5. Data design

The logical schema is specified in [`design/er.puml`](design/er.puml) (`@startuml PayLink_ER_Diagram`). It mirrors the seven Prisma schemas under `backend/apps/*/prisma/schema.prisma`, one per service, deployed into one PostgreSQL server as schemas `s1_access` through `s7_recon`.

**Table 15.** Logical schema areas and key tables.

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

This section specifies the behavioural design through a use-case model, a payment lifecycle state machine and two detailed interaction sequences. The specifications constrain all later implementation work on the payment and refund paths.

### 6.1 Use-case model

[`design/use-case.puml`](design/use-case.puml) (`@startuml use_case_diagram`) maps the actors — customers (basic and verified), retail agents, admin, support, finance operator, regulator and auditor, system operator, system integrator, developer, compliance officer, fraud analyst and external systems — to the functional requirements and user stories of Section 2.

### 6.2 Payment lifecycle

[`design/state.puml`](design/state.puml) (`@startuml payment_state_machine`) realises the payment state machine specified in Section 2.5 of `requirements.md` and required by FR-11. States: `Initiated`, `FundsHeld`, `SentToBiller`, `Unknown`, `PendingBatch`, `Completed`, `Failed`, `RefundRequested`, `Refunded`, `Rejected`. Transitions T1–T19 are guarded by compare-and-set; illegal transitions are rejected and audited. `T19` is the only dispatch-abort exit from `FundsHeld`; it is legal only before any external reference exists.

**Table 16.** Representative paths through the payment lifecycle.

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

**Table 17.** Sequence diagrams and the interactions they specify.

| ID         | Diagram                                         | Coverage                                                                                                                                                                                                                           |
| ---------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEQ-PAY    | `docs/design/seq-pay-a-bill.puml`               | Authentication and RBAC, durable idempotency and payload hash, fraud/limit checks, 5-minute quote, atomic Initiated and FundsHeld commits, four biller behaviours, timeout/Unknown, batch, settlement, hold release, notifications |
| SEQ-REFUND | `docs/design/seq-refund-completed-payment.puml` | Refund of a completed payment: refund window, support approval with step-up 2FA, refund saga across S3 and S2, retry by `(sagaId, step)`, rejection back to `Completed`                                                            |

<!-- pagebreak -->

## 7. Implementation foundation

This section records the selected delivery technology, the artefacts currently implemented and the procedure used to verify them. It distinguishes the target design from the present state of the repository.

### 7.1 Technology stack

**Table 18.** Runtime, framework, data, testing, quality and delivery choices.

| Area                 | Choice                                                        |
| -------------------- | ------------------------------------------------------------- |
| Runtime and language | Node.js 24.22.3, TypeScript 5.9                               |
| Framework            | NestJS 12, Joi validation                                     |
| Data                 | PostgreSQL 16, Prisma 6.19, Redis 8 with ioredis 5, Kafka 3.9 |
| Testing              | Jest 29, ts-jest, Supertest, `@nestjs/testing`                |
| Quality              | ESLint 9, Prettier 3                                          |
| Delivery             | Docker / Docker Compose, GitHub Actions                       |

<!-- pagebreak -->

### 7.2 Implementation status

**Table 19.** Implemented artefacts and their source locations.

| Area         | Current state                                                                                                                                       | Source                                                  |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Services     | Seven NestJS apps, one per subsystem, each with its own package, lockfile and Dockerfile                                                            | `backend/apps/s1-access-security` … `s7-reconciliation` |
| Feature code | Feature folders per app (`controller`, `service`, DTOs, entities, ports, repositories, adapters, workers); business routes are RFC 7807 `501` stubs | `backend/apps/<service>/src/<feature>/`                 |
| Shared code  | `@paylink/platform`: bootstrap, cache, config, contracts, database, health, http, common                                                            | `backend/platform/`                                     |
| Data         | Seven Prisma schemas and initial migrations, one per service                                                                                        | `backend/apps/<service>/prisma/`                        |
| Containers   | Multi-stage Dockerfile, production and hot-reload Compose files, profile-gated `shell` service                                                      | `docker/`                                               |
| CI           | `ci` gate plus path-filtered `lint`, `build`, `test` and `verify` jobs                                                                              | `.github/workflows/ci.yml`                              |
| Verification | Format, lint, build, migrations, service health, Kafka topics, stub check, image smoke test                                                         | `scripts/verification/verify.sh`                        |

This separation is deliberate: the diagrams and requirements define the target behaviour, whereas the repository currently delivers the seven-service skeleton, the shared platform library and the DevOps foundation, with every business route still returning `501`.

### 7.3 Verification procedure

Run verification from the profile-gated `shell` service, which already has npm, the dependency tree, the source bind mount, Bash, the Docker CLI and the socket available. From the repository root:

```bash
docker compose -f docker/docker-compose.yml -f docker/docker-compose.override.yml \
  --profile tools run --rm shell
```

Then, inside the shell:

```bash
./scripts/verification/verify.sh
```

The script migrates every schema, waits for each service and for `http://127.0.0.1:3000/api/v1/health/ready`, lists the Kafka topics, asserts that `/api/v1/auth/me` is a `501` problem+json stub, and smoke-tests a standalone image.

<!-- pagebreak -->

## 8. AI-assisted workflow and design decisions

AI assistance was used throughout the analysis and design work. Every suggestion was reviewed against the financial-integrity constraints, and the accepted, corrected and rejected outcomes are reflected in the decisions recorded in Section 8.1 and in `requirements.md`.

The analysis resolved ambiguities A1–A17, recorded in `requirements.md`: the velocity boundary (the sixth accepted attempt within 60 seconds), `queryStatus(reference)` for `Unknown` re-queries, refund semantics for failed payments, notification channels, idempotency placement in `s3_payment`, bounded holds, the 30-day Cairo-local refund window, callback acknowledgement versus financial effect, `retention_until` as compliance retention, locked-transaction balance projection reads, per-service outbox ordering, and audit traceability fields. These decisions were reviewed rather than accepted uncritically: alternatives were compared against the financial-integrity constraints before being adopted.

<!-- pagebreak -->

## 9. Conclusion

Phase 1 establishes a complete engineering baseline for PayLink. The requirements set is enumerated and traceable to 31 user stories and 11 measurable quality-attribute scenarios. The proposed architecture decomposes the system into seven subsystems, evaluates candidate styles, selects stores according to consistency and retention needs, and documents the result at three C4 levels plus subsystem style views. The domain and data models preserve the normative rules of ledger-derived balances, scoped durable idempotency, bounded holds and atomic financial commits; the behavioural models make the payment lifecycle and its critical interactions explicit. The delivered repository provides seven independently deployable services, a shared platform library and a reproducible container and continuous-integration foundation, with every business route still a `501` stub against which the target design can be implemented and verified in Phase 2. The principal risk remains the gap between the specified financial controls and their implementation, which will be closed through incremental delivery supported by ledger-invariant and concurrency testing.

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
- **Biller** — External utility or service provider integrated through an isolated adapter; ElectroCo, AquaCo, TopUpNet and NetCo in this design.
- **C4** — A four-level model for communicating software architecture through context, container, component and code diagrams.
- **CAS** — Compare-and-set, the guarded update used to enforce legal payment-state transitions.
- **Schema** — One of `s1_access` … `s7_recon`; each is owned by exactly one service and holds that service's authoritative rows.
- **EGP** — Egyptian pound, the sole currency supported by the platform.
- **FR** — Functional requirement, numbered FR-1 to FR-31 in `requirements.md`.
- **HOLD_RELEASE** — A ledger reversal that returns held funds to available without creating a second credit.
- **Outbox** — A durable event log written in the same transaction as the domain effect to guarantee restart-safe publication.
- **QA** — Quality-attribute scenario, numbered QA1 to QA11 in `requirements.md`.
- **RBAC** — Role-based access control; authorisation is default-deny.
- **RPO / RTO** — Recovery point objective and recovery time objective; the target values are at most five minutes and one hour respectively.
- **TPS** — Transactions per second; the peak design target is 100 payments per second.
- **T+x** — A settlement deadline measured as x days after the payment or file event.
- **US** — User story, numbered US-01 to US-31 in `requirements.md`.
