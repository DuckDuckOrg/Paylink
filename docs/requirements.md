# Problem Summary

PayLink is a backend for an Egyptian wallet and bill-payment platform used by mobile customers and retail agents. It must let users top up wallets, inquire about bills, and pay multiple biller types while charging fees, paying agent commissions, and supporting promotions. Because the platform holds real money, the core problem is not only building payment flows but guaranteeing financial correctness: no double charges, no lost funds, no negative balances, and a complete audit trail. The system must also stay reliable during month-end peaks, isolate failing billers, and allow new billers or business rules to be added without risky core changes.

# Business Drivers

| ID  | Business Driver                             | Why it matters                                                                                                                        |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| BD1 | Financial integrity & regulatory compliance | Holding customer money means double charges or lost funds destroy trust, lose money, and trigger regulatory penalties                 |
| BD2 | Rapid biller onboarding                     | PayLink must easily integrate new utility companies and services without risking core payment logic                                   |
| BD3 | Peak-load resilience                        | Millions pay bills at month-end; the system must handle traffic spikes and survive single-biller outages without halting the platform |
| BD4 | Multi-channel reach (App + Agents)          | Serving both direct mobile users and cash-paying customers via local shop agents maximizes market coverage across Egypt               |
| BD5 | Fee & commission monetisation               | Revenue depends on accurately charging service fees per payment and paying commissions to agents while supporting promotions          |

# Stakeholders

| Stakeholder                  | Primary Concerns                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Customers (basic / verified) | Zero double charges, no lost funds, fast payments, clear fees & balance, instant SMS/push alerts               |
| Retail agents                | Fast cash top-ups and assisted payments, accurate commission payouts, clear failure handling                   |
| Billers                      | Fast, accurate payment delivery in their expected format, no duplicate submissions, clean daily reconciliation |
| Management / Business        | Zero financial loss, regulatory compliance, month-end peak stability, fast onboarding of new billers           |
| Admins                       | Runtime updates to billers, fees, promotions, and limits without redeploying; daily financial totals           |
| Customer support             | Full payment lifecycle lookup by reference, account block/unblock, refund approvals                            |
| Regulators & auditors        | 100% audit trail (who, when, why), ledger-backed fund integrity, KYC & transaction limits                      |
| Developers                   | Clean biller adapter isolation, fault isolation per biller, high domain testability (>=70% CI coverage)        |

# Domain Rules

This section is the normative source for the rules referenced by the requirements, constraints and diagrams. If another section or design file disagrees with this section, this section wins.

## 2.1 Actors and role permissions

| Role                            | Allowed actions                                                                                                                                                                | Explicitly forbidden                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Customer (Basic / Verified)     | Register, 2FA login, view own wallet and history, top up own wallet by simulated card, inquire and pay own bills, request refund of own payment, read own notifications        | Acting for another customer, admin/config actions, direct balance edits                                       |
| Retail agent                    | All customer actions for an assisted payment, accept cash top-up into a named customer wallet (debits the agent's float account), pay on behalf of a customer, earn commission | Viewing another customer's full history outside an active assisted payment, approving refunds, editing config |
| Admin                           | Add/edit/disable billers, services and input fields; edit fee, promotion and limit config; view daily totals                                                                   | Initiating payments, approving refunds, moving funds, unblocking accounts without support role                |
| Support employee                | Search any payment by reference and view full history, block/unblock with reason, approve or reject refund requests                                                            | Editing fee/limit config, moving funds directly, disabling billers                                            |
| System worker                   | Internal state transitions, retries, outbox publication, settlement, notification dispatch                                                                                     | Any action without a durable audit actor `system:<worker>` and a causing payment/event reference              |
| Auditor / regulator (read-only) | Read audit log, reconciliation reports and daily totals                                                                                                                        | Any mutation                                                                                                  |

Authorization is default-deny: a permission exists only if listed above. Sensitive actions (refund approval, fee/limit changes, block/unblock of another account) require step-up 2FA.

## 2.2 Money, time and identity conventions

- Currency is **EGP**, stored as `DECIMAL(14,2)` exact decimals; floating point is never used for money.
- Rounding is **half-up to 2 decimal places**, applied once when the quote is created. The same rounded total is used for inquiry, hold, settlement, refund and audit.
- A "day" is the Egypt local calendar day (`Africa/Cairo`, EET/EEST). Daily limits, promotion windows, batch cut-off and reconciliation dates all use this timezone.
- A **payment reference** is globally unique, generated when the request is accepted, and reused in every biller call, callback, ledger line, audit record and support lookup.
- An **idempotency key** is scoped to `(actor_id, endpoint, key)` and bound to a payload hash. Reuse of the same key with a different payload is rejected with a clear conflict reason; it never silently overwrites the original result.
- `available = credits − debits − active holds` and `held = sum of active holds`, both derived from ledger lines. A materialized balance projection is a rebuildable cache and is never the source of truth.

## 2.3 Authentication and session rules (FR-29)

- All human actors authenticate with credentials **plus 2FA**; OTP delivery uses the Notification Subsystem so login never blocks on the SMS gateway.
- Tokens have a bounded lifetime, can be refreshed and are revoked on block/unblock, role change or logout. Failed logins, OTP failures, privilege changes and step-up approvals are audit logged.
- Role checks are enforced at the API Gateway and rechecked in the Core Service before any money movement.

## 2.4 Biller contracts (FR-15)

All four billers are required in the MVP. Adding another biller (for example `GasCo`) must touch only the Biller Integration module and configuration (QA4).

| Biller    | Protocol                | Inquiry                                                       | Payment and finality                                                                             | Timeout / status query                                                | Notifications                                     |
| --------- | ----------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------- |
| ElectroCo | REST/JSON               | Returns bill for a valid meter number, error object otherwise | Immediate payment response; final on success/refusal                                             | 10 s; `queryStatus(reference)`                                        | Completion or failure                             |
| AquaCo    | SOAP-style XML          | Validates account first                                       | Pays the exact validated amount; immediate final                                                 | 10 s; `queryStatus(reference)`                                        | Completion or failure                             |
| TopUpNet  | REST/JSON, non-blocking | Returns amount/fee/total                                      | Submission is async; final by signed callback or `queryStatus(reference)`                        | 10 s submission timeout; callback + re-query                          | Pending on submission, then completion or failure |
| NetCo     | CSV file batch          | No real-time biller inquiry; amount comes from the request    | Collected during the day, one file at cut-off, result file on a later day; no real-time finality | No real-time timeout; file result is authoritative; escalation at T+2 | Batch submitted, then final result                |

## 2.5 Payment lifecycle (FR-11)

Every payment is in exactly one state. Transitions are compare-and-set on `(payment_reference, expected_state)`; an illegal or concurrent transition is rejected and audit logged. Each accepted transition writes state history, audit record and outbox event in the **same atomic transaction** as its ledger effect.

| State             | Meaning                                                                | Funds                                                                                         |
| ----------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `Initiated`       | Request accepted; idempotency record written; fee quote/version locked | None moved                                                                                    |
| `FundsHeld`       | Hold ledger lines posted                                               | Available reduced, held increased by the quoted total                                         |
| `SentToBiller`    | Unique reference dispatched to the adapter                             | Held                                                                                          |
| `Unknown`         | Live biller gave no authoritative answer within 10 s                   | Held; bounded re-queries at +1, +5, +15 min                                                   |
| `PendingBatch`    | NetCo request queued for the daily file; no real-time timeout          | Held until result file or T+2 escalation                                                      |
| `Completed`       | Biller success confirmed                                               | Hold settled to clearing; fee captured; commission accrued                                    |
| `Failed`          | Biller refusal, validation error or reconciliation confirms no payment | Hold released; `RefundRecord(type=HOLD_RELEASE)` written; terminal unless funds were captured |
| `RefundRequested` | Refund awaiting support approval                                       | Unchanged                                                                                     |
| `Refunded`        | Reversing entries posted                                               | Principal, fee and commission reversed                                                        |
| `Rejected`        | Fraud, limit, quote or funds check failed before hold                  | None moved; terminal                                                                          |

| ID  | From              | Event                             | Guard                                                                          | To                   | Effect                                                                             |
| --- | ----------------- | --------------------------------- | ------------------------------------------------------------------------------ | -------------------- | ---------------------------------------------------------------------------------- |
| T1  | —                 | Payment accepted                  | Durable idempotency record inserted atomically; quote valid                    | `Initiated`          | Payment row + history + audit + outbox                                             |
| T2  | `Initiated`       | Fraud/quote/funds checks pass     | Allow decision; available ≥ quoted total; quote not expired                    | `FundsHeld`          | Double-entry hold lines; daily allowance reserved                                  |
| T3  | `Initiated`       | Check fails or funds insufficient | Any guard fails                                                                | `Rejected`           | Rejection reason returned; audit logged; no ledger line                            |
| T4  | `FundsHeld`       | Adapter dispatch                  | Reference generated and stored                                                 | `SentToBiller`       | Bill call after hold commit                                                        |
| T5  | `SentToBiller`    | Success confirmed                 | Success response, valid callback or status query                               | `Completed`          | Settle hold, capture fee, accrue commission; notify                                |
| T6  | `SentToBiller`    | Explicit refusal/error            | Biller decline                                                                 | `Failed`             | Release hold + `RefundRecord(HOLD_RELEASE)`; notify                                |
| T7  | `SentToBiller`    | Timeout                           | Live biller only (10 s)                                                        | `Unknown`            | Schedule 3 bounded re-queries; funds stay held                                     |
| T8  | `SentToBiller`    | NetCo enqueued                    | Biller is NetCo                                                                | `PendingBatch`       | Schedule T+1 result pickup; funds stay held                                        |
| T9  | `Unknown`         | Re-query due                      | Attempt < 3; CAS prevents concurrent workers                                   | `Unknown`            | `queryStatus(reference)`; attempt + next-due persisted                             |
| T10 | `Unknown`         | Success found                     | Re-query, callback or settlement file                                          | `Completed`          | Settle as T5; mark callback event consumed                                         |
| T11 | `Unknown`         | Refusal or no payment by T+1      | Reconciliation/support decision                                                | `Failed`             | Release as T6                                                                      |
| T12 | `PendingBatch`    | Result file says success          | Batch row matched by unique reference                                          | `Completed`          | Settle as T5                                                                       |
| T13 | `PendingBatch`    | Result file says failure          | Batch row matched                                                              | `Failed`             | Release as T6                                                                      |
| T14 | `PendingBatch`    | No result file by T+2             | Max hold reached                                                               | `Unknown`            | Support escalation; funds remain held, never silently released                     |
| T15 | `Completed`       | Refund requested                  | Within refund window; no existing open refund                                  | `RefundRequested`    | Refund request record; audit                                                       |
| T16 | `Failed`          | Refund requested                  | Only if funds were actually captured (late success or reconciliation mismatch) | `RefundRequested`    | Discrepancy record; otherwise respond "hold already released" and create no credit |
| T17 | `RefundRequested` | Support approves                  | Unique approval id; actor is support                                           | `Refunded`           | Reverse principal, fee and commission; notify; audit                               |
| T18 | `RefundRequested` | Support rejects                   | Actor is support                                                               | Prior terminal state | No money movement; notify; audit                                                   |

Ordering rule: a callback or batch row is applied only if its event ID is not already consumed **and** the transition is legal from the current state. A stale `success` arriving after a released `Failed` payment must not settle funds; it produces a reconciliation discrepancy for support (FR-26). Terminal states are `Rejected`, `Completed`, `Failed` and `Refunded`, except for the explicit refund paths above.

Maximum hold: live billers resolve by T+1 after the three re-queries; NetCo by T+2 business days. Unresolved holds are escalated to support with an audit record, never auto-released.

## 2.6 Fees, limits, promotion and commission (FR-16, FR-18, FR-24)

| Biller / case                   | Service fee                                                                |
| ------------------------------- | -------------------------------------------------------------------------- |
| ElectroCo, AquaCo               | 2.50 EGP flat                                                              |
| TopUpNet                        | `max(0.015 × payment amount, 1.00)` EGP                                    |
| NetCo                           | 2.00 EGP when amount ≤ 200 EGP; otherwise 4.00 EGP                         |
| Active promotion for the biller | 0.00 EGP for the whole `[start, end]` window (Egypt local time, inclusive) |
| Total charged                   | Bill amount + service fee, rounded once at quote time                      |

- Inquiry creates a **quote** containing amount, fee, total, fee-rule version and promotion ID. The quote is valid for 5 minutes (configurable). A payment must use the quoted version or re-quote with explicit customer confirmation; admin edits (FR-24) affect only quotes created after the change.
- Payment value limits: minimum 5.00 EGP, maximum 10,000.00 EGP per payment for all tiers. Tier daily allowances: Basic 5,000.00 EGP, Verified 30,000.00 EGP. A daily allowance is consumed when a hold is placed (including `Held`, `Unknown` and `PendingBatch`) and restored only by a release or refund, computed from ledger lines. It is enforced with an atomically locked per-customer counter, not a read-then-write query.
- Velocity rule (FR-19): the **6th** accepted payment attempt within a rolling 60 seconds blocks the account for 10 minutes. Idempotent retries and already-rejected attempts are excluded. The block is persisted in Core DB; Redis only caches it.
- Agent commission (FR-17): 40% of the collected service fee is accrued to the agent payable ledger account on `Completed`, reversed on refund. A zero-fee promotion yields zero commission.
- All figures are exact decimals; no floating point. Rounding mode is half-up to 2 decimal places.

# Functional Requirements

| ID    | Requirement                                                                                                                                                                                                                                                         | Priority |
| :---- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------- |
| FR-1  | A customer can register and has a basic verification level                                                                                                                                                                                                          | Must     |
| FR-2  | A customer can be upgraded to verified, which raises limits                                                                                                                                                                                                         | Should   |
| FR-3  | A customer can view wallet balance (available and held) and transaction history                                                                                                                                                                                     | Must     |
| FR-4  | A customer can top up by simulated card or authorized agent cash; the source is charged or the agent float debited, and an immutable top-up ledger entry is created atomically                                                                                      | Must     |
| FR-5  | Every balance change creates immutable double-entry ledger lines; available and held are derived from the ledger and any projection is a rebuildable cache                                                                                                          | Must     |
| FR-6  | An admin can add, edit and disable billers and services                                                                                                                                                                                                             | Must     |
| FR-7  | A customer can see the list of billers and the input fields each requires                                                                                                                                                                                           | Must     |
| FR-8  | A customer can inquire about a bill and see amount, fee, total, fee-rule version and a 5-minute quote without moving funds                                                                                                                                          | Must     |
| FR-9  | A customer can pay a bill from the wallet                                                                                                                                                                                                                           | Must     |
| FR-10 | A repeated request with the same scoped idempotency key returns the original result; the record is durable in Core DB and atomic with the payment commit, with Redis only as a cache                                                                                | Must     |
| FR-11 | A payment follows the Section 2.5 state machine and no other transitions; transitions use compare-and-set and write state history                                                                                                                                   | Must     |
| FR-12 | Funds are held with double-entry lines before the biller call, settled on success, and released on failure with a `RefundRecord(type=HOLD_RELEASE)` — never a second credit                                                                                         | Must     |
| FR-13 | A live-biller timeout becomes `Unknown` with bounded re-queries at 1, 5 and 15 minutes then T+1 reconciliation; NetCo becomes `PendingBatch` with T+2 maximum hold and support escalation                                                                           | Must     |
| FR-14 | The system accepts signed TopUpNet callbacks, verifies signature, nonce and timestamp, deduplicates by durable `(biller, event_id)`, and applies Section 2.5 ordering rules                                                                                         | Must     |
| FR-15 | The system supports four billers with distinct formats: ElectroCo (REST/JSON), AquaCo (SOAP/XML), TopUpNet (async REST/callback) and NetCo (CSV batch), each behind an isolated adapter                                                                             | Must     |
| FR-16 | Fees follow Section 2.6 including promotion windows, and the quoted fee version is locked at inquiry                                                                                                                                                                | Must     |
| FR-17 | An agent can pay on behalf of a customer and accrues 40% of the collected service fee as commission, reversed on refund                                                                                                                                             | Should   |
| FR-18 | Payments outside 5–10,000 EGP, above the single-payment cap or above the tier daily limit are rejected before hold with a clear reason; daily allowance is enforced atomically                                                                                      | Must     |
| FR-19 | The 6th accepted payment attempt within a rolling 60 seconds blocks the account for 10 minutes; the block is durable and idempotent retries are excluded                                                                                                            | Should   |
| FR-20 | A support employee can search a payment by reference and see its full history                                                                                                                                                                                       | Must     |
| FR-21 | A support employee can block and unblock an account with a reason                                                                                                                                                                                                   | Should   |
| FR-22 | A customer receives both SMS and push on completion, failure, NetCo batch submission, NetCo final result and refund; notifications are deduplicated per `(event, channel)`                                                                                          | Must     |
| FR-23 | A failed notification is retried 3 times (4 attempts total) with exponential backoff then marked undelivered, without changing payment state                                                                                                                        | Should   |
| FR-24 | An admin can edit fee, promotion and limit values at runtime; changes are versioned and affect only quotes created after the change                                                                                                                                 | Should   |
| FR-25 | Every money movement and admin action writes an immutable audit record with who, when, why and reason in the same transaction; audit is retained for 7 years                                                                                                        | Must     |
| FR-26 | The system produces a daily reconciliation report from settlement files for all four billers                                                                                                                                                                        | Should   |
| FR-27 | A customer can request a refund of a completed payment (support-approved reversal of principal, fee and commission); a failed payment is refunded only if funds were actually captured, otherwise it produces a hold release plus audit record and no second credit | Should   |
| FR-28 | An admin can view daily totals: payments, fees earned, commissions paid, failures per biller                                                                                                                                                                        | Could    |
| FR-29 | Human actors authenticate with 2FA and are authorized by default-deny RBAC per Section 2.3; sensitive actions require step-up 2FA                                                                                                                                   | Must     |
| FR-30 | Webhooks are accepted only with a valid signature, nonce and timestamp; replayed or out-of-order callbacks cannot change settled state                                                                                                                              | Must     |
| FR-31 | Payment state, history, ledger lines, audit, outbox, idempotency record and retry state commit atomically; ledger zero-sum invariants hold after every commit                                                                                                       | Must     |

# User Stories

| ID        | Story Title                                   | Priority & Ref   | User Story                                                                                                                                                                                                           | Acceptance Criteria (Given / When / Then)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| :-------- | :-------------------------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **US-01** | Register account                              | Must (`FR-1`)    | **As a** customer, **I want** to register an account, **so that** I can access PayLink wallet services.                                                                                                              | **Given** I provide valid registration details<br>**When** I submit the registration request<br>**Then** a customer account is created with the Basic verification level and I can authenticate.                                                                                                                                                                                                                                                                                                                                        |
| **US-02** | Upgrade verification tier                     | Should (`FR-2`)  | **As a** Basic customer, **I want** my account upgraded to the Verified tier, **so that** I receive higher single and daily transaction limits.                                                                      | **Given** I have an active Basic account and meet the verification criteria<br>**When** my verification is approved<br>**Then** my account tier updates to Verified and my single and daily limits reflect the Verified tier limits.                                                                                                                                                                                                                                                                                                    |
| **US-03** | View balance and history                      | Must (`FR-3`)    | **As a** customer, **I want** to view my available balance, held balance, and transaction history, **so that** I can track my funds accurately.                                                                      | **Given** I am authenticated<br>**When** I request my wallet balance and transaction history<br>**Then** I see my available and held balances computed from the ledger along with a chronological list of transactions.                                                                                                                                                                                                                                                                                                                 |
| **US-04** | Top up wallet                                 | Must (`FR-4`)    | **As a** customer or agent-assisted customer, **I want** to top up my wallet via simulated card or agent cash, **so that** I have funds to pay bills.                                                                | **Given** I have an active wallet and a valid top-up source<br>**When** I submit a top-up request<br>**Then** the source is authorized (card) or the agent float is debited, a double-entry top-up ledger line is recorded atomically with audit, and my available balance increases only after that confirmation.                                                                                                                                                                                                                      |
| **US-05** | Ledger-backed balance changes                 | Must (`FR-5`)    | **As a** regulator or auditor, **I want** every balance change recorded as an immutable ledger entry, **so that** all wallet balances are fully traceable.                                                           | **Given** any wallet-affecting operation occurs<br>**When** the financial step completes<br>**Then** immutable double-entry ledger lines are written, available and held balances are derived strictly from those lines, and any materialized projection is rebuildable and never authoritative.                                                                                                                                                                                                                                        |
| **US-06** | Manage billers and services                   | Must (`FR-6`)    | **As an** admin, **I want** to add, edit, and disable billers and services, **so that** I can control available payment targets without redeploying.                                                                 | **Given** I am an authenticated admin<br>**When** I create, update, or disable a biller or service<br>**Then** the catalog changes take effect immediately at runtime and the action is recorded in the audit log.                                                                                                                                                                                                                                                                                                                      |
| **US-07** | View biller catalog and input fields          | Must (`FR-7`)    | **As a** customer, **I want** to view active billers and their required input fields, **so that** I can submit valid bill inquiries.                                                                                 | **Given** enabled billers and services exist in the catalog<br>**When** I view the biller catalog<br>**Then** I see all active billers, their services, and the required input fields for each service.                                                                                                                                                                                                                                                                                                                                 |
| **US-08** | Bill inquiry before payment                   | Must (`FR-8`)    | **As a** customer, **I want** to run a bill inquiry and preview the bill amount, fee, and total before paying, **so that** I can confirm the exact cost.                                                             | **Given** I provide valid input fields for an active biller service<br>**When** I submit a bill inquiry<br>**Then** the system retrieves the bill amount, calculates the fee from Section 2.6, and returns amount, fee, total, fee-rule version and a 5-minute quote without deducting funds.                                                                                                                                                                                                                                           |
| **US-09** | Pay bill from wallet                          | Must (`FR-9`)    | **As a** customer, **I want** to pay a bill from my wallet balance, **so that** I can settle bills digitally without waiting in queues.                                                                              | **Given** I have an active account, sufficient available balance, and a valid payment request<br>**When** I confirm the payment<br>**Then** the system processes the payment through the payment lifecycle and returns its resolved or pending status.                                                                                                                                                                                                                                                                                  |
| **US-10** | Idempotent payment request                    | Must (`FR-10`)   | **As a** customer, **I want** repeated payment requests with the same idempotency key to return the original result, **so that** network retries never double-charge me.                                             | **Given** a payment request with idempotency key $K$ has already been processed<br>**When** I submit a duplicate request with the same key $K$<br>**Then** the system returns the original stored response from the durable idempotency record and performs no duplicate ledger or biller operations; the same key with a different payload is rejected.                                                                                                                                                                                |
| **US-11** | Enforce payment lifecycle                     | Must (`FR-11`)   | **As a** system operator, **I want** payments restricted strictly to legal lifecycle transitions, **so that** payment states remain consistent under all conditions.                                                 | **Given** a payment is in a specific lifecycle state<br>**When** an internal or external event triggers a state transition<br>**Then** only transitions defined in the Section 2.5 state machine succeed and any illegal transition is rejected and logged.                                                                                                                                                                                                                                                                             |
| **US-12** | Hold funds before biller call                 | Must (`FR-12`)   | **As a** customer, **I want** funds placed on hold before the external biller is called and released automatically on failure, **so that** I am never charged for an unfulfilled payment.                            | **Given** I initiate a valid bill payment<br>**When** the system prepares to call the external biller<br>**Then** the quoted total is placed on hold with double-entry lines first, settled on biller success, or released back to available with a `RefundRecord(HOLD_RELEASE)` audit record on biller failure — never a second credit.                                                                                                                                                                                                |
| **US-13** | Resolve unknown biller timeout                | Must (`FR-13`)   | **As an** operations team member, **I want** timed-out biller calls marked `Unknown` and automatically re-queried, **so that** uncertain payment outcomes are resolved safely.                                       | **Given** an external biller request times out<br>**When** the timeout occurs<br>**Then** a live-biller timeout transitions the payment to `Unknown` with funds held and bounded re-queries at 1, 5 and 15 minutes before T+1 reconciliation; a NetCo payment transitions to `PendingBatch` and is escalated at T+2 if no result file arrives.                                                                                                                                                                                          |
| **US-14** | Handle async callbacks idempotently           | Must (`FR-14`)   | **As a** system integrator, **I want** asynchronous callbacks from TopUpNet verified and deduplicated, **so that** repeated callbacks never trigger duplicate financial effects.                                     | **Given** TopUpNet sends a signed payment status callback<br>**When** the same callback is delivered again<br>**Then** the first valid callback is consumed by durable `(biller, event_id)` and applies the legal Section 2.5 transition, while duplicates, replays and stale callbacks are ignored (a stale success on a released payment is flagged as a reconciliation discrepancy).                                                                                                                                                 |
| **US-15** | Support multiple biller formats               | Must (`FR-15`)   | **As a** developer, **I want** four billers with distinct protocols and formats supported behind isolated adapters, **so that** new billers can be onboarded without altering core payment logic.                    | **Given** adapters are configured for ElectroCo (REST/JSON), AquaCo (SOAP/XML), TopUpNet (async REST/callback) and NetCo (CSV batch)<br>**When** inquiries or payments are executed for each biller<br>**Then** each biller communicates through its dedicated adapter and resilience guard without modifying core orchestration logic, and adding a fifth biller (e.g. `GasCo`) touches only the integration module and configuration.                                                                                                 |
| **US-16** | Calculate fees and promotions                 | Must (`FR-16`)   | **As a** customer, **I want** service fees calculated according to biller rules and active promotion periods, **so that** I am charged the exact promotional or standard total.                                      | **Given** a biller has a configured fee rule and an optional active promotion period<br>**When** I run a bill inquiry or execute a payment<br>**Then** the system applies the exact Section 2.6 formula with half-up rounding, uses zero fee during an active promotion for that biller, and locks the fee-rule version in the quote.                                                                                                                                                                                                   |
| **US-17** | Agent-assisted payment and commission         | Should (`FR-17`) | **As a** retail agent, **I want** to pay bills on behalf of customers and earn commission, **so that** I am compensated for assisted transactions.                                                                   | **Given** I am an authorized retail agent submitting a payment on behalf of a customer<br>**When** the payment completes successfully<br>**Then** a commission equal to 40% of the collected service fee is accrued to the agent payable ledger account and audit log, and reversed if the payment is refunded.                                                                                                                                                                                                                         |
| **US-18** | Enforce payment limits                        | Must (`FR-18`)   | **As a** compliance officer, **I want** payments exceeding single-payment or tier daily limits rejected with a clear reason, **so that** regulatory and KYC limits are enforced.                                     | **Given** a customer has configured minimum, maximum, single-payment, and tier daily limits<br>**When** a payment attempt exceeds any applicable limit<br>**Then** the payment is rejected before placing a hold, no funds are captured, a clear rejection reason is returned, and the daily allowance is checked with an atomic per-customer counter.                                                                                                                                                                                  |
| **US-19** | Velocity blocking                             | Should (`FR-19`) | **As a** fraud analyst, **I want** the 6th accepted payment attempt within 60 seconds to block the account for 10 minutes, **so that** automated abuse is contained immediately.                                     | **Given** an account has already made 5 accepted payment attempts within the past 60 seconds<br>**When** a 6th accepted attempt arrives within that window<br>**Then** the 6th attempt is rejected and the account is blocked for 10 minutes with durable block state, a clear reason and an audit record; idempotent retries and already-rejected attempts do not count toward the threshold.                                                                                                                                          |
| **US-20** | Support payment lookup                        | Must (`FR-20`)   | **As a** support employee, **I want** to search any payment by reference and inspect its complete history, **so that** I can investigate and resolve customer inquiries quickly.                                     | **Given** I am an authenticated support employee<br>**When** I search for a payment by its unique reference<br>**Then** I view the payment details, full lifecycle state transitions, ledger entries, and associated audit records.                                                                                                                                                                                                                                                                                                     |
| **US-21** | Block and unblock account                     | Should (`FR-21`) | **As a** support employee, **I want** to manually block and unblock customer accounts with a documented reason, **so that** I can respond to fraud alerts or resolved disputes.                                      | **Given** I am an authenticated support employee<br>**When** I block or unblock an account and provide a reason<br>**Then** the account status updates immediately, subsequent payment attempts are blocked or permitted accordingly, and the action is audit logged.                                                                                                                                                                                                                                                                   |
| **US-22** | Payment notifications                         | Must (`FR-22`)   | **As a** customer, **I want** to receive both SMS and push notifications when a payment completes or fails, **so that** I am immediately informed of the outcome.                                                    | **Given** a payment reaches `Completed`, `Failed`, `PendingBatch`, a NetCo final result or `Refunded`<br>**When** the outcome event is published<br>**Then** the notification worker dispatches both an SMS and a push notification, deduplicated per `(event, channel)`.                                                                                                                                                                                                                                                               |
| **US-23** | Notification retry and undelivered status     | Should (`FR-23`) | **As an** operations team member, **I want** failed notifications retried up to 3 times before being marked undelivered, **so that** transient gateway failures are recovered without affecting payment state.       | **Given** an SMS or push notification fails to send through the external gateway<br>**When** the retry handler processes the failure<br>**Then** the system makes up to 3 retries (4 attempts total) with exponential backoff and marks the task undelivered if all fail, without altering payment state.                                                                                                                                                                                                                               |
| **US-24** | Runtime configuration                         | Should (`FR-24`) | **As an** admin, **I want** to update service fees, promotion periods, and transaction limits at runtime without redeploying, **so that** business rules can adapt safely and immediately.                           | **Given** I am an authenticated admin<br>**When** I update fee rules, promotion windows, or single/daily limits<br>**Then** the changes are versioned, apply only to quotes created after the change without service redeployment, and are audit logged; existing locked quotes keep their original fee.                                                                                                                                                                                                                                |
| **US-25** | Audit log for money/admin actions             | Must (`FR-25`)   | **As a** regulator or auditor, **I want** every money movement and administrative action recorded in an immutable audit log with actor, timestamp, and reason, **so that** the system maintains 100% accountability. | **Given** any money movement or administrative configuration/account action occurs<br>**When** the transaction is committed<br>**Then** an immutable audit record is stored in the same transaction capturing who performed the action, when it occurred, what entity changed, and why, with append-only retention of 7 years.                                                                                                                                                                                                          |
| **US-26** | Daily reconciliation report                   | Should (`FR-26`) | **As a** support or finance operator, **I want** a daily reconciliation report generated from external biller settlement files, **so that** missing or mismatched transactions are detected.                         | **Given** a biller's daily settlement file is ingested<br>**When** the nightly reconciliation job runs<br>**Then** the system compares settlement records against recorded payments, flags any discrepancies without mutating balances automatically, and generates a reviewable report.                                                                                                                                                                                                                                                |
| **US-27** | Refund payment (completed or captured failed) | Should (`FR-27`) | **As a** customer, **I want** to request a refund for a completed payment subject to support approval, **so that** erroneous settled charges can be reversed cleanly.                                                | **Given** I have a completed payment eligible for refund<br>**When** I submit a refund request and an authorized support employee approves it<br>**Then** a support-approved reversing entry credits my available balance and reverses the fee and agent commission, the payment moves to `Refunded`, and an audit record and notification are written; if the payment had merely failed with released funds, the response states that no captured charge exists and only a `RefundRecord(HOLD_RELEASE)` is created — no second credit. |
| **US-28** | Daily admin totals                            | Could (`FR-28`)  | **As an** admin, **I want** to view daily aggregated totals for payments, fees earned, commissions paid, and failures per biller, **so that** I can monitor platform performance and revenue.                        | **Given** I am an authenticated admin<br>**When** I request the daily summary for a specific date<br>**Then** I see total payment volume, fees earned, agent commissions paid, and failure counts broken down per biller.                                                                                                                                                                                                                                                                                                               |
| **US-29** | Authenticate with 2FA and RBAC                | Must (`FR-29`)   | **As a** customer, agent, admin or support employee, **I want** to log in with 2FA and access only my permitted actions, **so that** accounts and financial controls cannot be abused.                               | **Given** I have valid credentials and a current OTP<br>**When** I authenticate and request an action outside my role<br>**Then** a token is issued only after successful 2FA, the action is allowed or denied by default-deny RBAC, sensitive actions require step-up 2FA, and every failure is audit logged.                                                                                                                                                                                                                          |
| **US-30** | Verify and order webhooks                     | Must (`FR-30`)   | **As a** system integrator, **I want** every callback verified and ordered, **so that** replayed or stale status updates cannot change a settled payment.                                                            | **Given** TopUpNet sends a callback with signature, nonce and timestamp<br>**When** the same nonce is replayed or an older status arrives after a terminal state<br>**Then** the first valid callback is applied once, duplicates and replays are ignored, and a stale success on a released payment is flagged as a reconciliation discrepancy.                                                                                                                                                                                        |
| **US-31** | Atomic financial commit                       | Must (`FR-31`)   | **As a** regulator, **I want** each payment commit to include all financial records, **so that** no partial or unbalanced state can exist after a crash.                                                             | **Given** a payment reaches a state transition with a ledger effect<br>**When** the transaction commits<br>**Then** payment state, state history, ledger lines, audit, outbox, idempotency record and retry state are all committed together; after a simulated crash/restart, replay shows zero-sum ledger balances and no duplicate effects.                                                                                                                                                                                          |

# Non-Functional Requirements (Measurable)

The following quality-attribute scenarios define measurable NFRs. Each has a stimulus, environment/condition, and measurable response.

| ID       | Quality Attribute                 | Scenario                                                                                                                                                   | Response Measure                                                                                                                                                                                                                        |
| :------- | :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **QA1**  | **Correctness**                   | ≥20 concurrent requests hit one wallet where funds cover only some of them; duplicate requests/callbacks arrive with the same key; callbacks are reordered | Zero double charges, zero negative balances and zero duplicate biller submissions; ledger zero-sum invariants hold after every test                                                                                                     |
| **QA2**  | **Performance (throughput)**      | Customers and agents submit payment requests under peak load against the mock billers, spread over ≥50 wallets                                             | 100 payments/s sustained for 60 s; p95 ≤ 500 ms and p99 ≤ 2 s for the accept/hold decision; error rate < 0.1% excluding injected biller failures                                                                                        |
| **QA3**  | **Resilience (fault isolation)**  | One external biller returns 5xx or times out for 60 s while payments to other billers continue                                                             | ≥99% of payments to healthy billers are still accepted; per-biller circuit breaker opens within 3 consecutive failures; no thread-pool or connection-pool exhaustion                                                                    |
| **QA4**  | **Modifiability**                 | Engineering onboards a new biller with a new protocol/format (e.g. `GasCo`)                                                                                | Change touches only the Biller Integration module and configuration; ≤2 files in the Core Service change; new adapter passes contract tests with no core logic edits                                                                    |
| **QA5**  | **Auditability**                  | Any balance-changing transaction (top-up, hold, settlement, release, refund, commission) occurs                                                            | 100% of money movements and admin actions have an audit record with who/when/why/reason in the same transaction; daily replay of audit ↔ ledger shows zero gaps                                                                         |
| **QA6**  | **Testability**                   | Automated test suite runs against core payment, ledger, fee, limit and fraud rules in CI                                                                   | ≥70% line and ≥60% branch coverage on those domain modules; 100% coverage of ledger invariant checks; no live biller or gateway required                                                                                                |
| **QA7**  | **Reliability**                   | A live biller call times out leaving `Unknown`, NetCo result file is late, or an SMS/push send fails                                                       | `Unknown` re-queried at 1/5/15 min and resolved or escalated by T+1; `PendingBatch` final by T+2; ≥99% of injected timeouts resolve within 24 h; notifications make ≤4 attempts then mark undelivered without changing payment state    |
| **QA8**  | **Cost efficiency**               | Traffic fluctuates between off-peak days and month-end surges; retries and batch billers are active                                                        | Retries bounded at 3 per `Unknown` payment and 3 per notification; NetCo sends 1 file/day/biller; infrastructure sized for 100 TPS peak, not sustained 24 h; hot store ≤90 days; alert when monthly gateway spend reaches 80% of budget |
| **QA9**  | **Security & privacy**            | Human actors log in and sensitive admin/support actions are attempted                                                                                      | 2FA enforced for all human roles; TLS 1.2+ in transit and PII encrypted at rest; no card PAN stored; secrets in a vault and rotatable without redeploy; PII access audited; high/critical findings = 0                                  |
| **QA10** | **Availability & recoverability** | Database or biller integration is restored after a simulated failure                                                                                       | 99.9% monthly availability; RPO ≤ 5 min and RTO ≤ 1 h; monthly restore drill passes; replay from ledger/audit reproduces every balance exactly                                                                                          |
| **QA11** | **Observability**                 | An operator investigates a failed or delayed payment                                                                                                       | Any payment reference is traceable across gateway → core → integration → broker; metrics exist for TPS, oldest hold, `Unknown` count, biller error rate and notification lag; alerts fire within 1 min of a threshold breach            |

# Constraints

| ID      | Constraint                                                               | Type                      | Rationale / Impact                                                                                                                                                                       |
| :------ | :----------------------------------------------------------------------- | :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **C1**  | **Ledger-only balance derivation (FR-5)**                                | Data / Accounting         | Wallet balances cannot be mutated directly; every balance change must create an immutable ledger entry from which available and held balances are derived.                               |
| **C2**  | **Strict payment state machine (FR-11)**                                 | Domain / Behavioral       | Payments must strictly follow the transitions defined in Section 2.5; all other state transitions are forbidden.                                                                         |
| **C3**  | **Two-phase fund hold before biller call (FR-12)**                       | Transactional / Financial | Funds must be placed on hold before invoking any external biller and released automatically if the payment fails.                                                                        |
| **C4**  | **Runtime configurability without redeployment (FR-24)**                 | Operational               | Fee structures, promotional periods, and single/daily limits must be editable by admins at runtime without code changes or redeployment.                                                 |
| **C5**  | **Mandatory audit trail on all money movements & admin actions (FR-25)** | Regulatory / Compliance   | 100% of money movements and administrative changes must record `who`, `when`, and `why` in an audit log.                                                                                 |
| **C6**  | **Simulated external providers in test/CI environment**                  | Environment / Scope       | Card top-ups, billers, and notification channels run against mock/simulated endpoints in testing and CI while enforcing >= 70% domain test coverage.                                     |
| **C7**  | **Atomic financial commit (FR-31)**                                      | Transactional / Financial | Payment state, history, ledger lines, audit, outbox, idempotency record and retry state must commit in one transaction; the external biller call happens only after the hold commit.     |
| **C8**  | **Durable idempotency and callback dedup (FR-10, FR-14)**                | Data / Correctness        | Core DB unique constraints are authoritative for scoped idempotency keys and `(biller, event_id)`; Redis is a cache only and its loss or TTL expiry must never cause a duplicate charge. |
| **C9**  | **Bounded holds and terminal resolution (FR-13)**                        | Financial / Operational   | Live-biller holds resolve by T+1 and NetCo holds by T+2 business days; unresolved holds escalate to support with an audit record and are never silently released.                        |
| **C10** | **Versioned rules and quoted fees (FR-8, FR-16, FR-24)**                 | Domain / Operational      | Fee, promotion and limit changes are versioned; a locked quote keeps its fee-rule version for its validity window, and admin edits affect only later quotes.                             |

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

```plantuml
@startuml
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Context.puml

LAYOUT_WITH_LEGEND()

title System Context Diagram (C4 Level 1) - PayLink Backend

Person(customer, "Customer", "Basic or verified mobile user in Egypt who tops up wallets, checks bills, and pays utilities (FR-1..FR-4, FR-7..FR-9, FR-27)")
Person(agent, "Retail Agent", "Local shop operator with a PayLink terminal accepting cash top-ups and paying bills on behalf of customers for commission (FR-4, FR-17)")
Person(admin, "Admin", "Internal operator managing billers, services, dynamic fees, promotions, limits, and viewing daily totals (FR-6, FR-24, FR-28)")
Person(support, "Support Employee", "Customer service staff searching payment history, blocking/unblocking accounts, and approving refunds (FR-20, FR-21, FR-27)")

System(paylink, "PayLink Payment & Wallet System", "Ledger-backed wallet and bill payment backend enforcing strict payment lifecycles, fund holds, idempotency, fault isolation, and 100% auditability")

System_Ext(card_gateway, "Simulated Card Gateway", "Validates mock card details and processes simulated wallet top-ups (FR-4)")
System_Ext(electroco, "ElectroCo Biller", "Electricity utility API with its own request/response format (FR-15)")
System_Ext(aquaco, "AquaCo Biller", "Water utility API with its own request/response format (FR-15)")
System_Ext(topupnet, "TopUpNet Biller", "Telecom/top-up provider supporting asynchronous payment callbacks (FR-14, FR-15)")
System_Ext(netco, "NetCo Biller (Batch, required)", "Batch-based biller integration via scheduled file/batch exchange; result file on a later day (FR-15)")
System_Ext(notif_gateway, "SMS & Push Notification Gateway", "Delivers completion, failure, batch and refund alerts with bounded retries (FR-22, FR-23)")
System_Ext(settlement_files, "Daily Settlement Files", "External daily settlement reports ingested for financial reconciliation (FR-26)")

' User interactions
Rel(customer, paylink, "Registers, tops up wallet, views balance/history, inquires & pays bills, requests refunds", "HTTPS / JSON")
Rel(agent, paylink, "Deposits customer cash into wallets and pays bills on behalf of customers", "HTTPS / JSON")
Rel(admin, paylink, "Configures billers, fees, promotions, and limits; views daily totals", "HTTPS / JSON")
Rel(support, paylink, "Searches payment history, blocks/unblocks accounts, approves refunds", "HTTPS / JSON")

' External system interactions
Rel(paylink, card_gateway, "Authorizes simulated card top-ups", "HTTPS / JSON")
Rel(paylink, electroco, "Sends bill inquiries & payments", "HTTPS / Custom Format")
Rel(paylink, aquaco, "Sends bill inquiries & payments", "HTTPS / Custom Format")
Rel(paylink, topupnet, "Submits payment requests & queries status", "HTTPS / Custom Format")
Rel(topupnet, paylink, "Sends asynchronous payment status callbacks", "HTTPS / Webhook")
Rel(paylink, netco, "Exchanges batch payment files", "SFTP / Batch File")
Rel(paylink, notif_gateway, "Sends SMS and push notifications (retried up to 3x)", "HTTPS / API")
Rel(settlement_files, paylink, "Provides daily settlement files for reconciliation", "File Upload / Batch")

@enduml
```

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

```plantuml
@startuml
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Container.puml

LAYOUT_WITH_LEGEND()

title Container Diagram (C4 Level 2) - PayLink Backend

Person(customer, "Customer", "Basic or verified mobile app user")
Person(agent, "Retail Agent", "Cash top-ups and pays bills on behalf of customers")
Person(admin, "Admin", "Manages billers, fees, promotions, limits")
Person(support, "Support Employee", "Payment lookup, block/unblock, refund approval")

System_Ext(card_gateway, "Simulated Card Gateway", "Simulated card top-ups (FR-4)")
System_Ext(electroco, "ElectroCo", "Electricity biller - REST/JSON, immediate response")
System_Ext(aquaco, "AquaCo", "Water biller - SOAP-style XML over HTTP")
System_Ext(topupnet, "TopUpNet", "Mobile top-up biller - REST/JSON, async callbacks")
System_Ext(netco, "NetCo", "Internet biller - daily CSV batch file")
System_Ext(notif_gateway, "SMS & Push Gateway", "Delivers SMS and push notifications")
System_Ext(settlement_files, "Settlement Files", "Daily files listing payments received by billers")

System_Boundary(paylink, "PayLink Payment & Wallet System") {

    Container(gateway, "API Gateway", "Reverse proxy / API gateway", "Single entry point: authentication + 2FA, RBAC, rate limiting, routing, signed webhook ingress")

    Container(core, "PayLink Core Service", "Backend service", "Business core. Modules: Accounts & Wallet (ledger, holds), Payment Processing (state machine, idempotency), Fees & Commissions, Fraud Checks (rule chain), Biller Catalog, Audit Trail")

    Container(integration, "Biller Integration Hub", "Backend service", "One adapter per biller (ElectroCo, AquaCo, TopUpNet, NetCo) with per-biller timeout (10 s live, none for NetCo), circuit breaker and connection pool; async listeners; NetCo batch scheduler.")

    Container(notification, "Notification Worker", "Background worker", "Consumes completion/failure/batch/refund events, dedups per (event, channel), sends SMS/push, 3 retries then marks undelivered")

    Container(recon, "Reconciliation Service", "Scheduled worker", "Compares recorded payments with settlement files, flags discrepancies, produces reports and daily totals")

    ContainerQueue(broker, "Message Broker", "Message queue / event bus", "Transactional outbox events, async biller results, Unknown-retry jobs")

    ContainerDb(redis, "Cache", "Redis", "Non-authoritative cache: idempotency results, velocity counters, block flags, callback dedup ids")
    ContainerDb(core_db, "Core Database", "Relational DB (ACID)", "Ledger/wallets, payments and history, catalog/config versions, audit log, outbox, durable idempotency and callback dedup, retry state")
    ContainerDb(recon_db, "Reconciliation Store", "Relational DB / file store", "Settlement records, discrepancy reports, archived cold data")
}

' Users
Rel(customer, gateway, "Registers, tops up, inquires, pays, views history", "HTTPS / JSON")
Rel(agent, gateway, "Cash top-ups, pays on behalf of customers", "HTTPS / JSON")
Rel(admin, gateway, "Manages billers, fees, limits; views totals", "HTTPS / JSON")
Rel(support, gateway, "Payment lookup, block/unblock, refund approval", "HTTPS / JSON")

' Gateway
Rel(gateway, core, "Authorized wallet, catalog, inquiry, payment, admin and support requests", "REST / JSON")
Rel(gateway, recon, "Authorized reports and daily totals (admin/support)", "REST / JSON")
Rel(topupnet, gateway, "Payment status callbacks", "HTTPS Webhook")
Rel(gateway, integration, "Forwards verified callbacks", "REST / JSON")

' Core
Rel(core, core_db, "Reads/writes ledger, payments, config, audit", "SQL")
Rel(core, redis, "Idempotency check, velocity counters", "Redis protocol")
Rel(core, integration, "Bill inquiry and payment (unique reference)", "REST / JSON")
Rel(core, broker, "Publishes payment events (outbox)", "AMQP / events")
Rel(core, card_gateway, "Authorizes simulated card top-ups", "HTTPS / JSON")

' Integration
Rel(integration, electroco, "Inquiry and payment", "REST / JSON")
Rel(integration, aquaco, "Validate then pay exact amount", "SOAP-style XML / HTTP")
Rel(integration, topupnet, "Non-blocking payment requests", "REST / JSON (async)")
Rel(integration, netco, "Daily batch of collected payments", "CSV file")
Rel(integration, broker, "Publishes async and batch results", "AMQP / events")
Rel(broker, core, "Delivers async results and Unknown re-query jobs", "AMQP / events")

' Notifications
Rel(broker, notification, "Consumes payment events", "AMQP / events")
Rel(notification, notif_gateway, "Sends SMS and push (3 retries)", "HTTPS / API")

' Reconciliation
Rel(settlement_files, recon, "Daily settlement files", "File upload / batch")
Rel(recon, core_db, "Reads recorded payments (read-only)", "SQL")
Rel(recon, recon_db, "Stores settlement data and discrepancy reports", "SQL")

@enduml
```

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
| Webhook Ingress | Server component | Receives signed TopUpNet callbacks, verifies signature, nonce and timestamp, ignores replays and malformed calls, forwards verified callbacks | `receiveCallback(payload, signature, nonce, timestamp)`        | Auth & RBAC (key material), Core Database (nonce replay store), Biller Integration Hub (`handleCallback`) |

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
| Payment Processing    | Module           | Orchestrates inquiry and payment: idempotency, fraud check, fee, hold, biller call, settle or release; payment lookup for support                    | `inquire(billerId, serviceId, fields)`<br>`pay(request, idempotencyKey)`<br>`getPayment(ref)`<br>`searchPayments(filter)` | Idempotency Store, Fraud Check Pipeline, Fees & Commissions, Ledger, Biller Catalog, Biller Integration Hub, Payment State Machine, Payment tables, Outbox |
| Payment State Machine | Module           | Allows only the legal lifecycle transitions and rejects the rest, including under concurrent updates                                                 | `transition(payment, event)`                                                                                              | None (pure domain logic)                                                                                                                                   |
| Idempotency Store     | Data store       | Durable authoritative records in Core DB keyed by `(actor, endpoint, key)` with payload hash and stored response; Redis is a non-authoritative cache | `get(key)`<br>`put(key, result, hash)`                                                                                    | Core Database (authoritative), Cache (fast path)                                                                                                           |
| Unknown Resolver      | Worker           | Owns `Unknown` resolution: bounded re-queries at 1/5/15 min, then T+1 reconciliation; escalates `PendingBatch` at T+2                                | `scheduleRequery(paymentRef)`<br>`runDue()`                                                                               | Biller Integration Hub (`queryStatus`), Payment Processing (`applyResult`), Retry state (Core Database)                                                    |
| Fees & Commissions    | Module           | Versioned per-biller fee rules, promotion windows (no fee), 5-minute quote lock, 40% agent commission accrual and reversal                           | `quote(billerId, amount, date)`<br>`calculateCommission(fee, agentId)`<br>`editFeeRules(rules)`<br>`editPromotion(promo)` | Fee and promotion config (Core Database), Audit Trail                                                                                                      |
| Payment tables        | Data store       | Payments, lifecycle history, fee and commission records                                                                                              | SQL                                                                                                                       | Core Database                                                                                                                                              |
| Core API              | Server component | Entry point of the Core Service; routes wallet, catalog, payment, admin and support requests to the modules                                          | `handleRequest(request)`                                                                                                  | Accounts & Wallet, Payment Processing, Biller Catalog, Fees & Commissions, Fraud Check Pipeline                                                            |
| Async Result Listener | Worker           | Applies TopUpNet and NetCo results delivered through the broker                                                                                      | `onResult(result)`                                                                                                        | Message Broker, Payment Processing (`applyResult`)                                                                                                         |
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
| Payments, lifecycle history, quotes, fee/commission records              | ACID; state-machine constrained by compare-and-set; idempotent reference; support lookup by ref                          | Core Database (Relational DB, ACID)                | FR-8,9,11,13,16,17,20,27; written in the same transaction as ledger/audit/outbox/idempotency (C7)                                          |
| Biller catalog, services, input fields, versioned fee/promo/limit config | Low write, read-heavy; runtime editable; audited changes; effective-dated versions                                       | Core Database (Relational DB, ACID)                | FR-6,7,16,24,C4,C10; admin edits affect only later quotes; locked quotes keep their version                                                |
| Audit log (money movements + admin actions)                              | Append-only; immutable; who/when/why/reason; 7-year compliance retention                                                 | Core Database (Relational DB, ACID)                | FR-25,C5,QA5; 100% coverage; money audit in same atomic tx; older rows compressed to cold storage                                          |
| Outbox events                                                            | Transactional append/poll; at-least-once publish marker; restart-safe                                                    | Core Database (Relational DB, ACID)                | Payment commit publishes events reliably for notifications/async flows (QA7,QA8); consumers dedup by event ID                              |
| Unknown retry state                                                      | Small mutable rows; due-time indexed; bounded 3 attempts; T+1 / T+2 deadlines                                            | Core Database (Relational DB, ACID)                | FR-13,QA7; restart-safe; 1/5/15 min re-query; NetCo escalation at T+2; bounded retries (QA8)                                               |
| **Durable idempotency records**                                          | Unique `(actor, endpoint, key)`, payload hash, stored response or in-flight marker, retention ≥ dispute window           | Core Database (Relational DB, ACID)                | FR-10,C8,QA1; authoritative across Redis loss and TTL expiry; inserted in the payment commit                                               |
| **Consumed callback event IDs**                                          | Unique `(biller, event_id)`, nonce, received_at, payload hash                                                            | Core Database (Relational DB, ACID)                | FR-14,FR-30,C8; duplicate/replayed/stale callbacks cannot create a second financial effect                                                 |
| **Quote and fee-rule versions**                                          | Short-lived quote rows with 5-minute validity and version IDs                                                            | Core Database (Relational DB, ACID)                | FR-8,16,24,C10; prevents an admin edit repricing an already-quoted payment                                                                 |
| **Velocity block state**                                                 | Durable per-account block with expiry; Redis caches the flag only                                                        | Core Database (Relational DB, ACID)                | FR-19; restart cannot silently unblock an account                                                                                          |
| Cached idempotency results, dedup IDs, velocity counters, block flags    | TTL / atomic increment; **non-authoritative**                                                                            | Cache (Redis)                                      | FR-10,14,19; fast path only; loss never changes financial outcome                                                                          |
| Async payment/OTP/retry jobs                                             | Durable queue; at-least-once delivery; decoupled producers/consumers                                                     | Message Broker (Queue/Event bus)                   | QA3,QA7,QA8; isolates biller/notification latency; carries outbox events, async biller results, retry triggers                             |
| NetCo batch rows and result files                                        | One row per collected payment with unique reference; file-level idempotency                                              | Core Database + file store                         | FR-13,15,22; T+1 result, T+2 escalation; duplicate batch rows ignored                                                                      |
| Settlement records, discrepancy reports                                  | Batch ingest; read-heavy reporting; reconciled against recorded payments for all four billers                            | Reconciliation Store (Relational DB/file store)    | FR-26,28; nightly import; read-only Core DB comparison; support/admin report queries                                                       |
| Archived ledger/audit/settled data (>90 days)                            | Cold, compressed; audit retained 7 years; hot window ~7.5–19 GB; ~30–77 GB/year total                                    | Object storage / Reconciliation Store archive tier | QA8; provision ≥40 GB — the 5–10 GB free tier is insufficient; active wallet history stays hot                                             |
| Notification delivery log                                                | Mutable status; dedup key `(event, channel)`; up to 4 attempts with backoff                                              | Notification Log (Relational DB)                   | FR-22,23; ~33k alerts/day, ~220/s peak; undelivered after 4 attempts; payment state never affected                                         |

# PayLink Connector Catalog

Every interaction between architectural elements, grouped by the subsystem (S1 to S7) of the element that initiates it. The IDs (C-01 ... C-84) are the labels on the arrows of the Level 3 component diagrams in `paylink_c4_level3.puml`.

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
| C-07 | Biller callback               | Webhook    | TopUpNet → API Gateway                          | HTTPS: signed payment status                                             | The only way in for external callbacks; duplicates possible                              |
| C-08 | Verify signature              | Local call | Webhook Ingress → Auth & RBAC / Core Database   | Signature, nonce, timestamp; durable nonce replay store                  | Rejects unsigned, replayed and out-of-order calls                                        |
| C-09 | Forward callback              | REST call  | Webhook Ingress → Integration Hub Router        | `handleCallback`: verified payload                                       | Router passes it to the TopUpNet Client                                                  |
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
| C-54 | Callback dedup        | Data access   | TopUpNet Client → Core Database / Cache   | Durable `(biller, event_id)`; Redis fast path               | Second "success" ignored across restarts; stale status checked against Section 2.5 |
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

```plantuml
@startuml gateway_components
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml

LAYOUT_WITH_LEGEND()

title Component Diagram (C4 Level 3) - API Gateway

Person(gw_users, "Customer, Agent, Admin, Support", "Mobile app, agent terminal, admin and support tools")
System_Ext(gw_topupnet, "TopUpNet", "Sends payment status callbacks")
Container_Ext(gw_core, "PayLink Core Service", "Backend service", "Core API")
Container_Ext(gw_recon, "Reconciliation Service", "Scheduled worker", "Authorized reports and daily totals")
Container_Ext(gw_hub, "Biller Integration Hub", "Backend service", "Integration Hub Router")
ContainerQueue_Ext(gw_broker, "Message Broker", "Message queue / event bus", "Events")

Container_Boundary(gw_gw, "API Gateway") {
    Component(api_gw, "API Gateway", "Reverse proxy", "[S1] Single entry point for users and external callbacks: TLS, routing, rate limiting")
    Component(auth, "Auth & RBAC", "Module", "[S1] Login, 2FA, token validation, role permission checks")
    Component(webhook, "Webhook Ingress", "Module", "[S1] Verifies and forwards signed callbacks routed by the API Gateway")
}

Rel(gw_users, api_gw, "C-01: All user requests", "HTTPS / JSON")
Rel(api_gw, auth, "C-02: authenticate, authorize")
Rel(auth, gw_core, "C-03: getAccount", "REST / JSON")
Rel(auth, gw_broker, "C-04: Publishes OTP event", "AMQP / events")
Rel(api_gw, gw_core, "C-05: Routes authorized requests", "REST / JSON")
Rel(api_gw, gw_recon, "C-06: Routes authorized report and daily-total queries (admin/support)", "REST / JSON")
Rel(gw_topupnet, api_gw, "C-07: Signed status callback", "HTTPS Webhook")
Rel(api_gw, webhook, "C-78: receiveCallback")
Rel(webhook, auth, "C-08: Verify signature")
Rel(webhook, gw_hub, "C-09: handleCallback", "REST / JSON")

@enduml


@startuml core_service_components
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml

LAYOUT_WITH_LEGEND()

title Component Diagram (C4 Level 3) - PayLink Core Service

Container_Ext(cs_gateway, "API Gateway", "Reverse proxy", "Authenticated, authorized requests")
Container_Ext(cs_integration, "Biller Integration Hub", "Backend service", "Biller inquiry, payment, status")
ContainerQueue_Ext(cs_broker, "Message Broker", "Message queue / event bus", "Payment events, async results, retry jobs")
ContainerDb_Ext(cs_redis, "Cache", "Redis", "Idempotency keys, velocity counters")
ContainerDb_Ext(cs_core_db, "Core Database", "Relational DB (ACID)", "Ledger, payments, catalog and config, audit, outbox")
System_Ext(cs_card_gateway, "Simulated Card Gateway", "Simulated card top-ups")

Container_Boundary(cs_core, "PayLink Core Service") {

    Component(core_api, "Core API", "REST controllers", "Entry point for wallet, catalog, inquiry, payment, admin and support requests")

    Component(payment, "Payment Processing", "Module", "[S3] Orchestrates inquiry and payment; payment lookup")
    Component(state_machine, "Payment State Machine", "Module", "[S3] Allows only legal lifecycle transitions")
    Component(idempotency, "Idempotency Store", "Module", "[S3] Returns the original result for a repeated key")
    Component(fees, "Fees & Commissions", "Module", "[S3] Per-biller fees, promotions, 40% agent commission")
    Component(unknown_resolver, "Unknown Resolver", "Scheduled job", "[S3] Re-queries Unknown payments after 1, 5 and 15 minutes")
    Component(result_listener, "Async Result Listener", "Event consumer", "[S3] Applies TopUpNet and NetCo results from the broker")

    Component(fraud, "Fraud Check Pipeline", "Module", "[S4] Runs the configured checks in order")
    Component(blocked_check, "Blocked Account Check", "Rule", "[S4] Rejects blocked accounts")
    Component(limit_check, "Amount & Tier Limit Check", "Rule", "[S4] Min/max payment, single and daily tier limits")
    Component(velocity_check, "Velocity Check", "Rule", "[S4] 6th accepted attempt in 60 s blocks for 10 min; durable state")

    Component(accounts, "Accounts & Wallet", "Module", "[S2] Customers, agents, tiers, top-ups, block/unblock, refunds")
    Component(ledger, "Ledger", "Module", "[S2] Immutable entries; hold, settle, release; derived balances")
    Component(card_client, "Card Gateway Client", "Client", "[S2] Authorizes simulated card top-ups")
    Component(audit, "Audit Trail", "Module", "[S2] Who, when, why for money movements and admin actions")

    Component(catalog, "Biller Catalog", "Module", "[S5] Billers, services, input fields, enable/disable")

    Component(outbox, "Outbox Relay", "Scheduled job", "[S6] Publishes stored events to the broker")
    Component(core_scheduler, "Scheduler", "Timer", "[S3] Triggers outbox polling and due Unknown re-queries")
}

Rel(cs_gateway, core_api, "C-05: Forwards authorized requests", "REST / JSON")

' S2
Rel(core_api, accounts, "C-18: register, topUp, getBalance, block, refund")
Rel(accounts, ledger, "C-10: postEntry, getBalances")
Rel(accounts, card_client, "C-11: authorizeTopUp")
Rel(accounts, audit, "C-12: record")
Rel(accounts, cs_core_db, "C-13: Accounts", "SQL")
Rel(ledger, audit, "C-14: record")
Rel(ledger, cs_core_db, "C-15: Entries, balances", "SQL")
Rel(card_client, cs_card_gateway, "C-16: Authorizes card top-ups", "HTTPS / JSON")
Rel(audit, cs_core_db, "C-17: Audit records", "SQL")

' S3
Rel(core_api, payment, "C-19: inquire, pay, getPayment, search")
Rel(payment, idempotency, "C-20: get / put(key)")
Rel(payment, fraud, "C-21: check(paymentContext)")
Rel(payment, fees, "C-22: calculateFee, calculateCommission")
Rel(payment, catalog, "C-23: Resolves biller, fields")
Rel(payment, state_machine, "C-24: transition")
Rel(payment, ledger, "C-25: hold, settle, release")
Rel(payment, cs_integration, "C-26: inquire, pay (unique reference)", "REST / JSON")
Rel(payment, cs_core_db, "C-27: Payment, history, outbox event (one transaction)", "SQL")
Rel(idempotency, cs_redis, "C-28: Keys and results", "Redis protocol")
Rel(fees, cs_core_db, "C-29: Fee and promotion config", "SQL")
Rel(unknown_resolver, cs_integration, "C-30: queryStatus", "REST / JSON")
Rel(unknown_resolver, payment, "C-31: applyResult")
Rel(core_scheduler, unknown_resolver, "C-32: runDue (due re-query tick)")
Rel(payment, unknown_resolver, "C-75: scheduleRequery(paymentRef)")
Rel(unknown_resolver, cs_core_db, "C-76: Retry state", "SQL")
Rel(cs_broker, result_listener, "C-33: Async biller results", "AMQP / events")
Rel(result_listener, payment, "C-34: applyResult")

' Runtime configuration (FR-24) and audit
Rel(core_api, fees, "C-79: editFeeRules, editPromotion")
Rel(core_api, fraud, "C-80: updateLimits")
Rel(fees, audit, "C-81: record")
Rel(fraud, audit, "C-82: record")

' S4
Rel(fraud, blocked_check, "C-35: apply")
Rel(fraud, limit_check, "C-36: apply")
Rel(fraud, velocity_check, "C-37: apply")
Rel(blocked_check, accounts, "C-38: isBlocked")
Rel(limit_check, accounts, "C-39: getTier")
Rel(limit_check, cs_core_db, "C-40: Daily total, limit config", "SQL")
Rel(velocity_check, cs_redis, "C-41: Increment counter", "Redis protocol")
Rel(velocity_check, accounts, "C-42: blockAccount")

' S5 (core part)
Rel(core_api, catalog, "C-43: listBillers, getFields, upsert, disable")
Rel(catalog, cs_core_db, "C-44: Catalog", "SQL")
Rel(catalog, audit, "C-45: record")

' S6 (core part)
Rel(core_scheduler, outbox, "C-77: Poll tick")
Rel(outbox, cs_core_db, "C-58: Reads pending events", "SQL")
Rel(outbox, cs_broker, "C-59: Publishes events", "AMQP / events")

@enduml


@startuml integration_hub_components
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml

LAYOUT_WITH_LEGEND()

title Component Diagram (C4 Level 3) - Biller Integration Hub

Container_Ext(ih_core, "PayLink Core Service", "Backend service", "Payment Processing, Unknown Resolver")
Container_Ext(ih_gateway, "API Gateway", "Reverse proxy", "Forwards verified callbacks (Webhook Ingress)")
ContainerQueue_Ext(ih_broker, "Message Broker", "Message queue / event bus", "Async and batch results")
ContainerDb_Ext(ih_redis, "Cache", "Redis", "Processed callback ids")

System_Ext(ih_electroco, "ElectroCo", "REST/JSON, immediate response")
System_Ext(ih_aquaco, "AquaCo", "SOAP-style XML over HTTP")
System_Ext(ih_topupnet, "TopUpNet", "REST/JSON, async callbacks")
System_Ext(ih_netco, "NetCo", "Daily CSV batch")

Container_Boundary(ih_hub, "Biller Integration Hub") {
    Component(router, "Integration Hub Router", "REST controllers", "[S5] Picks the biller client and runs each call through the guard")
    Component(guard, "Resilience Guard", "Module", "[S5] Per-biller timeout, connection pool, circuit breaker")
    Component(electro_client, "ElectroCo Client", "REST/JSON client", "[S5] Immediate request; bill or error object")
    Component(aqua_client, "AquaCo Client", "XML client", "[S5] Validates first, then pays the exact amount")
    Component(topup_client, "TopUpNet Client", "REST/JSON client + listener", "[S5] Non-blocking submission; result by callback; ignores duplicates")
    Component(net_client, "NetCo Batch Client", "CSV file client", "[S5] Collects the day's requests; sends one file on schedule")
    Component(hub_scheduler, "Batch Scheduler", "Timer", "[S5] Triggers the daily NetCo submission and result pickup")
}

Rel(ih_core, router, "C-26, C-30: inquire, pay, queryStatus", "REST / JSON")
Rel(ih_gateway, router, "C-09: handleCallback", "REST / JSON")

Rel(router, guard, "C-46: execute")
Rel(router, electro_client, "C-47: dispatch")
Rel(router, aqua_client, "C-48: dispatch")
Rel(router, topup_client, "C-49: dispatch")
Rel(router, net_client, "C-50: enqueue")
Rel(hub_scheduler, net_client, "C-83: submitBatch, processResultFile")

Rel(electro_client, ih_electroco, "C-51: Inquiry and payment", "REST / JSON")
Rel(aqua_client, ih_aquaco, "C-52: Validate, then pay", "SOAP-style XML / HTTP")
Rel(topup_client, ih_topupnet, "C-53: Payment requests", "REST / JSON (async)")
Rel(topup_client, ih_redis, "C-54: Callback ids", "Redis protocol")
Rel(topup_client, ih_broker, "C-55: Final result", "AMQP / events")
Rel(net_client, ih_netco, "C-56: Daily batch file", "CSV file")
Rel(net_client, ih_broker, "C-57: Batch result", "AMQP / events")

@enduml


@startuml notification_components
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml

LAYOUT_WITH_LEGEND()

title Component Diagram (C4 Level 3) - Notification Worker

ContainerQueue_Ext(nf_broker, "Message Broker", "Message queue / event bus", "Payment and OTP events")
System_Ext(nf_notif_gateway, "SMS & Push Gateway", "Delivers SMS and push messages")

Container_Boundary(nf_notif, "Notification Worker") {
    Component(consumer, "Event Consumer", "Event consumer", "[S6] Turns events into notification tasks")
    Component(renderer, "Template Renderer", "Module", "[S6] Builds SMS and push text")
    Component(sender, "SMS & Push Sender", "Client", "[S6] Delivers through the gateway")
    Component(retry, "Retry Handler", "Module", "[S6] 3 attempts with backoff, then undelivered")
    ComponentDb(log, "Notification Log", "Relational DB", "[S6] Delivery status of every task")
}

Rel(nf_broker, consumer, "C-60: Payment and OTP events", "AMQP / events")
Rel(consumer, renderer, "C-61: render")
Rel(consumer, log, "C-62: Record task", "SQL")
Rel(consumer, sender, "C-63: sendSms, sendPush")
Rel(sender, nf_notif_gateway, "C-64: Sends message", "HTTPS / API")
Rel(sender, retry, "C-65: scheduleRetry on failure")
Rel(retry, sender, "C-66: Re-send")
Rel(retry, log, "C-67: Delivered or undelivered", "SQL")

@enduml


@startuml reconciliation_components
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml

LAYOUT_WITH_LEGEND()

title Component Diagram (C4 Level 3) - Reconciliation Service

Container_Ext(rc_gateway, "API Gateway", "Reverse proxy", "Authorized report and totals queries (admin/support)")
System_Ext(rc_settlement_files, "Settlement Files", "Daily files listing payments received by billers")
ContainerDb_Ext(rc_core_db, "Core Database", "Relational DB (ACID)", "Recorded payments (read-only)")
ContainerDb_Ext(rc_recon_db, "Reconciliation Store", "Relational DB / file store", "Settlement records, discrepancy reports")

Container_Boundary(rc_recon, "Reconciliation Service") {
    Component(importer, "Settlement File Importer", "Scheduled job", "[S7] Ingests and parses daily settlement files")
    Component(engine, "Reconciliation Engine", "Module", "[S7] Compares settlement lines with recorded payments; flags differences")
    Component(report, "Report Generator", "Module", "[S7] Produces the reconciliation report")
    Component(analytics, "Admin Analytics", "Module", "[S7] Daily totals: payments, fees, commissions, failures per biller")
    Component(recon_scheduler, "Scheduler", "Timer", "[S7] Starts the nightly settlement import")
}

Rel(rc_settlement_files, importer, "C-68: Daily settlement file", "File")
Rel(recon_scheduler, importer, "C-84: Nightly run")
Rel(importer, rc_recon_db, "C-69: Settlement data", "SQL")
Rel(importer, engine, "C-70: reconcile(date, billerId)")
Rel(engine, rc_core_db, "C-71: Reads recorded payments", "SQL (read-only)")
Rel(engine, rc_recon_db, "C-72: Flagged differences", "SQL")
Rel(report, rc_recon_db, "C-73: Report data", "SQL")
Rel(analytics, rc_core_db, "C-74: Daily totals", "SQL (read-only)")
Rel(rc_gateway, report, "C-06: Authorized report queries (admin/support)", "REST / JSON")
Rel(rc_gateway, analytics, "C-06: Authorized daily-total queries (admin/support)", "REST / JSON")

@enduml
```

# AI Questions and Solutions

| #   | Question                                                                                                              | Solution                                                                                                                                                                                                                                           |
| --- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | The velocity rule conflicts: ">= 5 per 60 seconds blocks" vs "> 5 payments in 60 seconds". Which boundary is correct? | The 6th accepted payment attempt within a rolling 60 seconds blocks the account for 10 minutes. Idempotent retries and rejected attempts are excluded, and the block is persisted in Core DB (FR-19, US-19, Section 2.6).                          |
| A2  | What request/endpoint/protocol is used to re-query an `Unknown` payment for each biller?                              | `queryStatus(reference)` on each live adapter (ElectroCo, AquaCo, TopUpNet) at 1/5/15 min; NetCo resolves from the result file instead. Callback and re-query results are applied with compare-and-set against Section 2.5.                        |
| A3  | What is the inquiry status behavior and biller-specific inquiry flow?                                                 | Inquiry returns amount, fee, total and a 5-minute quote before payment without moving funds; AquaCo validates before pay; ElectroCo responds immediately; NetCo has no real-time inquiry/timeout and uses `PendingBatch`.                          |
| A4  | Which top-up sources are in scope — simulated card and agent cash?                                                    | Simulated card top-up credits only after gateway confirmation; agent cash debits the agent's float account to clearing; both create atomic double-entry and audit records (FR-4).                                                                  |
| A5  | Does "refund a failed payment" mean refunding a completed payment?                                                    | FR-27 covers both: completed → support-approved reversal of principal, fee and commission; failed → hold release plus `RefundRecord(type=HOLD_RELEASE)` audit record, with a real reversal only if funds were actually captured. No second credit. |
| A6  | Which notification channels are required — SMS/email or SMS/push?                                                     | SMS and push only. Retry = initial send plus 3 retries (4 attempts), deduplicated per `(event, channel)` (FR-22, FR-23).                                                                                                                           |
| A7  | How should NetCo idempotency and duplicate batch rows behave when the network is slow?                                | The same scoped idempotency key applies at request time; every batch row carries the unique payment reference and duplicate rows are ignored. NetCo is required in the MVP; `GasCo` is the new-biller example (FR-10, FR-15, QA4).                 |
| A8  | What happens if a settlement file lists a payment PayLink has as `Failed`?                                            | Flag the discrepancy in the reconciliation report for support review; no automatic money mutation. A stale success callback after a released payment is flagged the same way (FR-26).                                                              |
| A9  | Where should idempotency keys and callback IDs live?                                                                  | Core DB unique constraints are authoritative; Redis is a cache only. Restart and TTL-expiry tests are part of QA1.                                                                                                                                 |
| A10 | How long may funds remain held?                                                                                       | Live billers resolve by T+1 and NetCo by T+2 business days; unresolved holds escalate to support with an audit record and are never silently released (FR-13, C9, QA7).                                                                            |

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
| FR-14, FR-30, QA9                | Webhook Ingress verifies signature, nonce and timestamp before forwarding; replays/stale callbacks rejected     |
| QA2, BD3                         | Stateless gateway terminates TLS, rate limits and routes; scales horizontally at the edge                       |

### Trade-offs & mitigations

| Weakness                                   | Mitigation                                                             |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| Gateway is bottleneck/single failure point | Stateless instances, load balancing, health checks, short timeouts     |
| Extra network hop adds latency             | Thin gateway (auth/routing only), keep-alive/connection pooling        |
| Central authz misconfig can expose routes  | Default-deny RBAC, explicit route policies, C-06 admin/support scoping |

### Diagram

```plantuml
@startuml s1_access_gateway
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml
LAYOUT_WITH_LEGEND()
title S1 - Access & Security Gateway

Person(users, "Users", "Customer/Agent/Admin/Support")
System_Ext(topupnet, "TopUpNet", "Async callback")
Container_Ext(core, "Core Service", "Core API")
Container_Ext(recon, "Reconciliation", "Report/Analytics")
Container_Ext(hub, "Integration Hub", "Integration Hub Router")
ContainerQueue_Ext(broker, "Message Broker", "OTP events")

Container_Boundary(gw, "API Gateway") {
  Component(router, "API Gateway", "Reverse proxy", "TLS, routing, rate limit")
  Component(auth, "Auth & RBAC", "Module", "2FA, token, role checks")
  Component(wh, "Webhook Ingress", "Module", "Signature verify, forward verified")
}
Rel(users, router, "C-01: requests", "HTTPS/JSON")
Rel(router, auth, "C-02: authenticate, authorize")
Rel(auth, core, "C-03: getAccount", "REST/JSON")
Rel(auth, broker, "C-04: OTP event", "AMQP")
Rel(router, core, "C-05: authorized requests", "REST/JSON")
Rel(router, recon, "C-06: authorized admin/support reports", "REST/JSON")
Rel(topupnet, router, "C-07: signed callback", "HTTPS")
Rel(router, wh, "C-78: receiveCallback")
Rel(wh, auth, "C-08: verify signature")
Rel(wh, hub, "C-09: handleCallback", "REST/JSON")
@enduml
```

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

```plantuml
@startuml s2_account_ledger
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml
LAYOUT_WITH_LEGEND()
title S2 - Account & Ledger Subsystem

Container_Ext(gateway, "API Gateway", "Authorized requests")
System_Ext(card, "Simulated Card Gateway", "Card top-up")
ContainerDb_Ext(coredb, "Core Database", "ACID")

Container_Boundary(core, "PayLink Core Service") {
  Component(api, "Core API", "REST controllers", "Routes wallet requests")
  Component(acct, "Accounts & Wallet", "Module", "Register, tier, top-up, block, refund")
  Component(ledger, "Ledger", "Module", "Append-only entries, hold/settle/release")
  Component(cardc, "Card Gateway Client", "Adapter", "Authorize top-up")
  Component(audit, "Audit Trail", "Module", "Who/when/why")
}
Rel(gateway, api, "C-05: authorized", "REST/JSON")
Rel(api, acct, "C-18: wallet ops")
Rel(acct, ledger, "C-10: postEntry/getBalances")
Rel(acct, cardc, "C-11: authorizeTopUp")
Rel(acct, audit, "C-12: record")
Rel(ledger, audit, "C-14: record money movement")
Rel(acct, coredb, "C-13: account tables", "SQL")
Rel(ledger, coredb, "C-15: ledger entries/balances", "SQL")
Rel(audit, coredb, "C-17: audit records", "SQL")
Rel(cardc, card, "C-16: authorize", "HTTPS/JSON")
@enduml
```

## S3 - Payment Orchestration Subsystem

### Justification Table

| Req                      | How Modular Monolith + Layered satisfies it                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| FR-8, FR-9, FR-16, FR-17 | Payment Processing orchestrates quoted inquiry/pay, fee-version lock and commission in-process         |
| FR-10, QA1               | Durable Core DB idempotency is authoritative; Redis is cache only, checked atomically with the commit  |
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

```plantuml
@startuml s3_payment_orchestration
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml
LAYOUT_WITH_LEGEND()
title S3 - Payment Orchestration Subsystem

Container_Ext(gateway, "API Gateway", "Authorized requests")
Container_Ext(hub, "Integration Hub", "Biller calls")
ContainerQueue_Ext(broker, "Message Broker", "Async results/events")
ContainerDb_Ext(redis, "Cache", "Idempotency keys")
ContainerDb_Ext(coredb, "Core Database", "Payments/outbox/retry")

Container_Boundary(core, "PayLink Core Service") {
  Component(api, "Core API", "REST controllers", "Payment endpoints")
  Component(pay, "Payment Processing", "Module", "Orchestrate inquiry/pay")
  Component(sm, "Payment State Machine", "Module", "Legal transitions only")
  Component(idem, "Idempotency Store", "Module", "Durable record + Redis cache")
  Component(fees, "Fees & Commissions", "Module", "Fees, promo, commission")
  Component(unk, "Unknown Resolver", "Worker", "1/5/15 min + T+1/T+2 escalation")
  Component(async, "Async Result Listener", "Worker", "Apply broker results")
  Component(sched, "Scheduler", "Timer", "Tick")
}
Rel(gateway, api, "C-05")
Rel(api, pay, "C-19: inquire/pay/search")
Rel(pay, idem, "C-20: get/put")
Rel(pay, sm, "C-24: transition")
Rel(pay, fees, "C-22: calculate")
Rel(pay, hub, "C-26: inquire/pay", "REST/JSON")
Rel(pay, coredb, "C-27: payment+history+ledger+audit+outbox+idem", "SQL")
Rel(idem, redis, "C-28: cache only", "Redis")
Rel(pay, unk, "C-75: scheduleRequery")
Rel(sched, unk, "C-32: runDue")
Rel(unk, hub, "C-30: queryStatus", "REST/JSON")
Rel(unk, pay, "C-31: applyResult")
Rel(broker, async, "C-33: async result", "AMQP")
Rel(async, pay, "C-34: applyResult")
@enduml
```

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

```plantuml
@startuml s4_fraud_risk
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml
LAYOUT_WITH_LEGEND()
title S4 - Fraud & Risk Control Subsystem

Container_Ext(pay, "Payment Processing", "Calls check()")
Container_Ext(acct, "Accounts & Wallet", "Tier/block status")
ContainerDb_Ext(redis, "Cache", "Velocity counters")
ContainerDb_Ext(coredb, "Core Database", "Daily total, limit config")

Container_Boundary(core, "PayLink Core Service") {
  Component(pipe, "Fraud Check Pipeline", "Module", "Configurable filter chain")
  Component(f1, "Blocked Account Check", "Filter", "Reject blocked")
  Component(f2, "Amount & Tier Limit Check", "Filter", "Min/max/single/daily")
  Component(f3, "Velocity Check", "Filter", "6th/60s -> durable block 10m")
}
Rel(pay, pipe, "C-21: check(paymentContext)")
Rel(pipe, f1, "C-35: apply")
Rel(pipe, f2, "C-36: apply")
Rel(pipe, f3, "C-37: apply")
Rel(f1, acct, "C-38: isBlocked")
Rel(f2, acct, "C-39: getTier")
Rel(f2, coredb, "C-40: daily total/limits", "SQL")
Rel(f3, redis, "C-41: increment 60s", "Redis")
Rel(f3, acct, "C-42: blockAccount")
@enduml
```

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

```plantuml
@startuml s5_biller_integration
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml
LAYOUT_WITH_LEGEND()
title S5 - Biller Catalog & Integration Subsystem

Container_Ext(core, "Core Service", "Payment/Catalog calls")
Container_Ext(gateway, "API Gateway", "Verified callback")
ContainerQueue_Ext(broker, "Message Broker", "Async/batch results")
ContainerDb_Ext(redis, "Cache", "Callback dedup")
System_Ext(electro, "ElectroCo", "REST/JSON")
System_Ext(aqua, "AquaCo", "SOAP XML")
System_Ext(topup, "TopUpNet", "REST async")
System_Ext(netco, "NetCo", "CSV batch")

Container_Boundary(hub, "Biller Integration Hub") {
  Component(router, "Integration Hub Router", "REST controllers", "Dispatch by biller")
  Component(guard, "Resilience Guard", "Module", "Timeout/pool/circuit breaker")
  Component(a1, "ElectroCo Client", "Adapter", "Immediate REST")
  Component(a2, "AquaCo Client", "Adapter", "Validate then pay XML")
  Component(a3, "TopUpNet Client", "Adapter", "Async + callback dedup")
  Component(a4, "NetCo Batch Client", "Adapter", "Daily CSV")
  Component(sched, "Batch Scheduler", "Timer", "Submit/pickup")
}
Rel(core, router, "C-26,C-30: inquire/pay/status", "REST/JSON")
Rel(gateway, router, "C-09: verified callback", "REST/JSON")
Rel(router, guard, "C-46: execute")
Rel(router, a1, "C-47")
Rel(router, a2, "C-48")
Rel(router, a3, "C-49")
Rel(router, a4, "C-50")
Rel(sched, a4, "C-83: submitBatch/processResult")
Rel(a1, electro, "C-51", "REST/JSON")
Rel(a2, aqua, "C-52", "SOAP XML")
Rel(a3, topup, "C-53", "REST/JSON")
Rel(a3, redis, "C-54: dedup cache (durable IDs in Core DB)", "Redis")
Rel(a3, broker, "C-55: final result", "AMQP")
Rel(a4, netco, "C-56: CSV file", "File")
Rel(a4, broker, "C-57: batch result", "AMQP")
@enduml
```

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

```plantuml
@startuml s6_notification
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml
LAYOUT_WITH_LEGEND()
title S6 - Notification Subsystem

ContainerQueue_Ext(broker, "Message Broker", "Payment/OTP events")
System_Ext(gw, "SMS & Push Gateway", "External provider")
ContainerDb_Ext(logdb, "Notification Log", "Relational DB")

Container_Boundary(notif, "Notification Worker") {
  Component(consumer, "Event Consumer", "Worker", "Event -> task")
  Component(tpl, "Template Renderer", "Component", "SMS/push text")
  Component(sender, "SMS & Push Sender", "Adapter", "Send via gateway")
  Component(retry, "Retry Handler", "Component", "3 retries, backoff")
}
Rel(broker, consumer, "C-60: consume event", "AMQP")
Rel(consumer, tpl, "C-61: render")
Rel(consumer, logdb, "C-62: record task", "SQL")
Rel(consumer, sender, "C-63: sendSms/sendPush")
Rel(sender, gw, "C-64: send", "HTTPS/API")
Rel(sender, retry, "C-65: scheduleRetry")
Rel(retry, sender, "C-66: re-send")
Rel(retry, logdb, "C-67: delivered/undelivered", "SQL")
@enduml
```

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

```plantuml
@startuml s7_reconciliation
!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Component.puml
LAYOUT_WITH_LEGEND()
title S7 - Reconciliation & Reporting Subsystem

System_Ext(files, "Settlement Files", "Daily biller files")
Container_Ext(gateway, "API Gateway", "Authorized admin/support")
ContainerDb_Ext(coredb, "Core Database", "Recorded payments, read-only")
ContainerDb_Ext(recondb, "Reconciliation Store", "Settlements/discrepancies/archive")

Container_Boundary(recon, "Reconciliation Service") {
  Component(sched, "Scheduler", "Timer", "Nightly run")
  Component(importer, "Settlement File Importer", "Worker", "Ingest/parse")
  Component(engine, "Reconciliation Engine", "Module", "Compare and flag")
  Component(report, "Report Generator", "Module", "Reconciliation report")
  Component(analytics, "Admin Analytics", "Module", "Daily totals")
}
Rel(files, importer, "C-68: daily file", "File")
Rel(sched, importer, "C-84: nightly run")
Rel(importer, recondb, "C-69: settlement data", "SQL/File")
Rel(importer, engine, "C-70: reconcile(date,biller)")
Rel(engine, coredb, "C-71: read recorded payments", "SQL read-only")
Rel(engine, recondb, "C-72: discrepancies", "SQL")
Rel(report, recondb, "C-73: report data", "SQL")
Rel(analytics, coredb, "C-74: daily totals", "SQL read-only")
Rel(gateway, report, "C-06: authorized report", "REST/JSON")
Rel(gateway, analytics, "C-06: authorized totals", "REST/JSON")
@enduml
```
