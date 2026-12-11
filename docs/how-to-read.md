# How to read PayLink

Seven NestJS services under one PostgreSQL server, one Redis and one Kafka
broker. Documents describe both the target design and today's code, so each
file carries a state: **contract** (authoritative), **design** (target),
**status** (snapshot) or **history** (not current). Paths are from the repo root.

## Start by goal

| Goal                          | Read in this order                                                                                                                                                              | Skip                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Run the stack                 | `README.md` quick start → `docs/deployment.md` → `docker/.env.example`                                                                                                          | `docs/design/`         |
| Understand the business rules | `docs/requirements.md` (sections 2.1–2.6, FR-1..FR-31) → `docs/engineering-handbook.md`                                                                                         | `docs/report.md`       |
| Implement an endpoint         | `docs/api/openapi.yaml` (the path) → `docs/api/api-endpoints.md` (the section) → `backend/apps/<service>/SPEC.md` (the SPEC row) → `ISSUES.md` (the issue) → the feature module | `prompts/`             |
| Review a change               | `ISSUES.md` → SPEC row → OpenAPI → tests named `<SPEC id> - <behavior>`                                                                                                         | the class diagrams     |
| Operate the system            | `docs/deployment.md` → `/api/v1/health`, `/api/v1/health/ready` → Compose files                                                                                                 | `docs/requirements.md` |
| Study the design              | `docs/report.md` → `docs/architecture/diagrams-and-design.md` → `docs/design/*.puml`                                                                                            | `backend/apps/*/dist`  |

## Source of truth order

1. `docs/api/openapi.yaml` - routes, methods, schemas. If code disagrees, code is wrong.
2. `docs/requirements.md` - business behavior and invariants.
3. `AGENTS.md` + `docs/engineering-handbook.md` - how work must be done (money, schema, async, roles).
4. `backend/apps/<service>/SPEC.md` - per-endpoint detail; `TBD` means not decided yet.
5. `ISSUES.md` - what is open and what is done.
6. `docs/report.md` - a **status snapshot**. Useful summary, can lag. Never cite it over 1–5.

`prompts/` is the conversation history that produced the docs. Read it only to
understand why a document changed, never as the current contract.

## The ID system

| Prefix  | Meaning                                       | Example               |
| ------- | --------------------------------------------- | --------------------- |
| FR-n    | Functional requirement                        | FR-27 refund          |
| US-n    | User story                                    | US-27                 |
| QA n    | Quality attribute scenario                    | QA1 concurrency       |
| C-n     | Constraint                                    | C7 local ACID         |
| T n     | Payment state transition                      | T15 refund requested  |
| A n     | Resolved assumption                           | A12 closed is derived |
| C-nn    | Component interaction in the architecture doc | C-18a refund routes   |
| SPEC id | One endpoint or capability                    | S3-REF-01             |
| S n-m   | Backlog item in `ISSUES.md`                   | S3-4                  |

Each documented endpoint has exactly one SPEC row, that row is referenced once
from `ISSUES.md`, and tests that cover it are named `<SPEC id> - <behavior>`.

## Trace one endpoint end to end

Example: `POST /payments/{paymentRef}/refunds`

1. `docs/api/openapi.yaml` → the path → `operationId: requestRefund`,
   `x-service: s3`, `x-module: Payment Processing`.
2. `docs/api/api-endpoints.md` → section 15 → status codes, idempotency and
   refund-window rules.
3. `backend/apps/s3-payment-orchestration/SPEC.md` → `S3-REF-01` → invariants,
   transaction boundary, events.
4. `ISSUES.md` → `S3-4` → the vertical slice that implements it.
5. Code: `backend/apps/s3-payment-orchestration/src/payments/`, including
   `refund-recovery.worker.ts` and `repositories/refund-recovery.repository.ts`.
6. Tests: `backend/test/unit/refund-*.spec.ts`,
   `backend/test/integration/refund-recovery.spec.ts`.

## Diagram map

| File                             | Shows                                           |
| -------------------------------- | ----------------------------------------------- |
| `docs/design/use-case.puml`      | Actors and use cases                            |
| `docs/design/domain-class.puml`  | Domain entities grouped by area                 |
| `docs/design/class/s*.puml`      | Per-subsystem class shape used to generate code |
| `docs/design/er.puml`            | Relational schema and owning schema per entity  |
| `docs/design/state.puml`         | Payment state machine, T1–T18                   |
| `docs/design/seq-*.puml`         | Interaction sequences                           |
| `docs/architecture/c4/*.puml`    | System, container and component views           |
| `docs/architecture/style/*.puml` | Per-subsystem component style                   |

All diagrams must pass `plantuml -checkonly <file>`.

## Service and schema map

| Service                  | Schema            | Public       |
| ------------------------ | ----------------- | ------------ |
| S1 access-security       | `s1_access`       | yes, `:3000` |
| S2 account-ledger        | `s2_account`      | via S1       |
| S3 payment-orchestration | `s3_payment`      | via S1       |
| S4 fraud-risk            | `s4_fraud`        | via S1       |
| S5 biller-integration    | `s5_biller`       | via S1       |
| S6 notification          | `s6_notification` | via S1       |
| S7 reconciliation        | `s7_recon`        | via S1       |

One schema per service. No cross-schema foreign keys. Cross-service access is a
port call, never another service's tables.

## Reading habits that save time

- Stop at `openapi.yaml` + SPEC for day-to-day work; open `requirements.md`
  only for business edge cases.
- Treat `TBD` as "not designed yet", not "anything goes".
- A claim without a test file path is a design claim.
- Check the owning schema before trusting a table name.
- `report.md` numbers may lag; do not copy them into new docs.
