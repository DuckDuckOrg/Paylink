# SPEC - S3 Payment Orchestration

Behavioral contract for `s3-payment-orchestration`. Tests cite SPEC ids; a test that never failed is not evidence.

Sources: `docs/api/openapi.yaml`, `docs/api/api-endpoints.md`, `docs/requirements.md`,
`docs/design/class/*.puml`.

Rules:

- One section per endpoint. Fill every `TBD` in the implementing issue before writing tests.
- Code and SPEC disagree: fix one deliberately. A SPEC change is reviewed, not a test edit.
- Status is `stub` until the route stops returning 501, then `implemented` with a test file.

## S3-PAY-01 - inquireBill

- Route: `POST /billers/{billerId}/services/{serviceId}/inquiries`
- Module: Payment Processing
- FRs: FR-8, FR-16
- Auth: bearer (global security)
- Request: InquiryRequest (application/json)
- Parameters: path:billerId, path:serviceId
- Success: `200` - Quote created.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `422` UnprocessableEntity; `502` BadGateway; `504` GatewayTimeout
- Invariants: a live biller returns the amount; a batch-only biller (NetCo) requires `amountEgp` in the request because it has no real-time inquiry.
- Side effects / transaction: one quote row locking the fee-rule version and promotion for 5 minutes; no funds move.
- Idempotency: a quote is read-only until it is used by a payment; a repeated inquiry creates a new quote.
- Example: `POST /api/v1/billers/{billerId}/services/{serviceId}/inquiries` with `{"fields":[{"fieldName":"meterNumber","value":"ELC-88213"}]}`.

## S3-PAY-02 - searchPayments

- Route: `GET /payments`
- Module: Payment Processing
- FRs: FR-20
- Auth: bearer (global security)
- Request: none
- Parameters: query:paymentRef, query:customerId, query:agentId, query:billerId, query:state, query:from, query:to, query:limit, query:cursor
- Success: `200` - Paginated payments.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: `limit` is 1-100 (default 25); rows are ordered by `createdAt DESC, paymentRef DESC`; `nextCursor` is null on the last page. A CUSTOMER sees only payments where `customerId` is the actor, an AGENT only where `agentId` is the actor, and SUPPORT may search all. A query filter narrows but never widens that scope. `from` is inclusive and `to` is exclusive; `from > to` is `400`. `cursor` is opaque, scoped to this endpoint and expires after 24 hours.
- Side effects / transaction: read-only; no payment, history, audit or outbox row is written.
- Idempotency: safe and idempotent; no `Idempotency-Key` is required or stored.
- Example: `GET /api/v1/payments?state=UNKNOWN&limit=2` -> `{"items":[{"paymentRef":"PL-2026-000123","state":"UNKNOWN","amountEgp":"250.00","feeEgp":"2.50","totalEgp":"252.50","createdAt":"2026-12-04T18:01:00Z"}],"nextCursor":null}`.

## S3-PAY-03 - payBill

- Route: `POST /payments`
- Module: Payment Processing
- FRs: FR-9, FR-10, FR-11, FR-12, FR-13, FR-31
- Auth: bearer (global security)
- Request: PayRequest (application/json)
- Parameters: header:Idempotency-Key
- Success: `201` - Payment accepted. State may be COMPLETED, FAILED, UNKNOWN or PENDINGBATCH.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `409` Conflict; `422` UnprocessableEntity; `500` InternalError
- Invariants: an illegal transition is impossible; `UNKNOWN` keeps the hold until reconciliation; a failure before anything is sent moves the payment to `Failed` (T19); a late capture after `Failed` is a reconciliation discrepancy, not a silent success.
- Side effects / transaction: S3 commits payment, state history, audit, outbox, idempotency and retry policy in one local transaction; the hold and settle steps are saga steps idempotent by `(sagaId, step)` with `release_hold` as the named compensation. No transaction spans S2 and S3.
- Idempotency: unique claim on `(actor_type, actor, endpoint, key)` before work; a different payload hash returns `409` and stores no conflict row.
- Example: `POST /api/v1/payments` with `Idempotency-Key: 7f6c...`; body `{"quoteId":"q-1","billerFields":[{"fieldName":"meterNo","value":"123"}]}`.

## S3-PAY-04 - getPayment

- Route: `GET /payments/{paymentRef}`
- Module: Payment Processing
- FRs: FR-20
- Auth: bearer (global security)
- Request: none
- Parameters: path:paymentRef
- Success: `200` - Payment detail.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: the owning CUSTOMER (`customerId`) or AGENT (`agentId`), or SUPPORT, may read; a missing reference is `404` and an existing payment the actor may not read is `403`. `closed` is derived, never stored: Completed is closed when `now > refundDeadline` and no refund request is open; Failed is closed when its hold release is posted; Rejected and Refunded are closed; every other state is not. `refundRequest` is the open request if one exists, otherwise the latest by `requestedAt`; `history` is the complete history ordered by `occurredAt`.
- Side effects / transaction: read-only; no row is written.
- Idempotency: safe and idempotent; no key.
- Example: `GET /api/v1/payments/PL-2026-000123` -> the `PaymentView` fields plus `"closed": false`, `"refundRequest": null` and `"history": [{"fromState": null, "toState": "INITIATED", "transitionEvent": "PAYMENT_ACCEPTED", "occurredAt": "2026-12-04T18:01:00Z"}]`.

## S3-PAY-05 - getPaymentHistory

- Route: `GET /payments/{paymentRef}/history`
- Module: Payment Processing
- FRs: FR-11, FR-20
- Auth: bearer (global security)
- Request: none
- Parameters: path:paymentRef
- Success: `200` - State history.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: the owning CUSTOMER (`customerId`) or AGENT (`agentId`), or SUPPORT, may read; a missing reference is `404` and an existing payment the actor may not read is `403`. Items are all history rows ordered by `occurredAt ASC, historyId ASC`; the initial row keeps `fromState: null`; every row carries the CAS `expectedStateVersion`.
- Side effects / transaction: read-only; no row is written.
- Idempotency: safe and idempotent; no key.
- Example: `GET /api/v1/payments/PL-2026-000123/history` -> `{"paymentRef":"PL-2026-000123","items":[{"historyId":"6f1a...","fromState":null,"toState":"INITIATED","transitionEvent":"PAYMENT_ACCEPTED","expectedStateVersion":0,"actorType":"CUSTOMER","actorId":"...","reason":null,"occurredAt":"2026-12-04T18:01:00Z"}]}`.

## S3-REF-01 - requestRefund

- Route: `POST /payments/{paymentRef}/refunds`
- Module: Payment Processing
- FRs: FR-10, FR-27
- Auth: bearer (global security)
- Request: RefundRequestCommand (application/json)
- Parameters: path:paymentRef, header:Idempotency-Key
- Success: `200` - Nothing to refund; audit record only, no second credit.; `201` - Refund request created.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict; `422` UnprocessableEntity
- Invariants: the owning CUSTOMER (`customerId`) or AGENT (`agentId`) only; a missing payment is `404`, another actor's is `403`. Only `COMPLETED` with `refundDeadline !== null && now <= refundDeadline` and no open request opens a request. An open request is `409 REFUND_ALREADY_OPEN`; a closed window or null deadline is `422 REFUND_WINDOW_CLOSED`; any other state is `422 REFUND_NOT_ALLOWED`. A `FAILED` payment with a posted hold release returns `200` with `status: REJECTED` and `reasonCode: HOLD_ALREADY_RELEASED`, writes audit only and never credits again; a `FAILED` payment without a posted release is `422`. T15 is a CAS `COMPLETED -> REFUNDREQUESTED`; `refund_request.prior_state` and `refund_deadline` are copied from the payment.
- Side effects / transaction: one local transaction writes the payment CAS, the `RefundRequest`, state history, the S3 audit row, outbox (`refund.requested`) and the idempotency completion. The released-Failed no-op writes the audit row and idempotency completion only.
- Idempotency: `Idempotency-Key` required (8-128 visible ASCII), scoped by `(actor_type, actor_id, endpoint, key)` and bound to the payload hash; same key and hash replays the stored status and body, a different hash is `409 IDEMPOTENCY_KEY_REUSED`, an in-flight duplicate is `409 STATE_CONFLICT`. Retention is 7 years (money-moving).
- Example: `POST /api/v1/payments/PL-2026-000123/refunds` with `Idempotency-Key` and `{"reason":"Biller confirmed the bill was already paid."}` -> `201` `RefundRequestView`.

## S3-REF-02 - approveRefund

- Route: `POST /refunds/{refundRequestId}/approve`
- Module: Payment Processing
- FRs: FR-10, FR-25, FR-27
- Auth: bearer (global security)
- Request: RefundDecisionCommand (application/json)
- Parameters: path:refundRequestId, header:X-Step-Up-Token, header:Idempotency-Key
- Step-up action: REFUND_APPROVE (verified by S3 StepUpGuard through S1's internal verifier).
- Success: `200` - Refund approved and posted.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict; `422` UnprocessableEntity; `503` ServiceUnavailable
- Invariants: SUPPORT (STAFF + `SUPPORT`) only, with step-up `REFUND_APPROVE`; the request must exist (`404`) and be open (`409` when already decided, unless the same idempotency key replays the stored result); `approval_id` is the claimed idempotency record id and is unique. The S2 credit is a saga step keyed by the refund request id; a confirmed credit commits T17 `REFUNDREQUESTED -> REFUNDED`, the `RefundRecord(FULL_REVERSAL)`, the request `APPROVED`, history, audit, outbox and idempotency together. An unconfirmed credit keeps the payment `REFUNDREQUESTED` and returns `503`; a retry with the same key reads the idempotent S2 ack and never credits twice. An agent payment without an accrued commission is `422` before any credit. The step has no automatic compensation: a posted credit is escalated, never auto-debited.
- Side effects / transaction: the approval marker (`approval_id`, `approved_by_staff_id`) commits before the credit; T17 then commits the payment CAS, the request decision, the reversal record, history, audit, outbox (`payment.refunded`, `refund.approved`) and idempotency completion. No transaction spans S3 and S2.
- Idempotency: `Idempotency-Key` required; same replay/conflict rules as `S3-REF-01`; the durable `approval_id` dedup is the second gate and lets recovery finish a committed credit. Retention is 7 years.
- Example: `POST /api/v1/refunds/{refundRequestId}/approve` with step-up, `Idempotency-Key` and `{"reason":"Biller statement matches; principal, fee and commission reversed."}`.

## S3-REF-03 - rejectRefund

- Route: `POST /refunds/{refundRequestId}/reject`
- Module: Payment Processing
- FRs: FR-10, FR-25, FR-27
- Auth: bearer (global security)
- Request: RefundDecisionCommand (application/json)
- Parameters: path:refundRequestId, header:X-Step-Up-Token, header:Idempotency-Key
- Step-up action: REFUND_REJECT (verified by S3 StepUpGuard through S1's internal verifier).
- Success: `200` - Refund rejected.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: SUPPORT only with step-up `REFUND_REJECT`; the request must exist and be open; `decision_id` is the claimed idempotency record id and is unique; a request carrying an `approval_id` cannot be rejected because a credit may be in flight - after the recovery attempt cap it stays open for support; T18 `REFUNDREQUESTED -> COMPLETED` restores the stored prior state, moves no money, writes history, audit and outbox, and the customer may request again while the window is open.
- Side effects / transaction: one local transaction for the payment CAS, the request decision, history, audit, outbox (`refund.rejected`) and idempotency completion.
- Idempotency: `Idempotency-Key` required; same rules as `S3-REF-02`; a replay returns the stored `200`.
- Example: `POST /api/v1/refunds/{refundRequestId}/reject` with step-up, `Idempotency-Key` and `{"reason":"No biller evidence of duplicate payment."}`.

## S3-FEE-01 - listFeeRules

- Route: `GET /admin/fee-rules`
- Module: Fees & Commissions
- FRs: FR-16, FR-24
- Auth: bearer (global security)
- Request: none
- Parameters: query:billerId, query:effectiveAt, query:limit, query:cursor
- Success: `200` - Paginated fee rules.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: `limit` is 1-100 (default 25); rows are ordered by `effectiveFrom DESC, version DESC, feeRuleId DESC`; `nextCursor` is null on the last page; the cursor is opaque, scoped to this endpoint and expires after 24 hours. `billerId` is optional. `effectiveAt` returns every version whose `[effectiveFrom, effectiveTo)` contains the instant. Versions are never deleted.
- Side effects / transaction: read-only.
- Idempotency: safe and idempotent; no key.
- Example: `GET /api/v1/admin/fee-rules?billerId=3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11&effectiveAt=2026-12-01T00:00:00Z&limit=25`.

## S3-FEE-02 - createFeeRule

- Route: `POST /admin/fee-rules`
- Module: Fees & Commissions
- FRs: FR-16, FR-24, FR-25
- Auth: bearer (global security)
- Request: CreateFeeRuleRequest (application/json)
- Parameters: header:X-Step-Up-Token, header:Idempotency-Key
- Step-up action: FEE_RULE_CREATE (verified by S3 StepUpGuard through S1's internal verifier).
- Success: `201` - Fee rule version created.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict; `422` UnprocessableEntity
- Invariants: ADMIN with step-up `FEE_RULE_CREATE`. The version is `max(version for the biller) + 1`, assigned inside one transaction; `UQ(billerId, version)` is the gate, a conflict retries, and exhaustion is `409 STATE_CONFLICT`. Earlier versions are immutable. Overlapping windows are allowed and the highest version wins for a date. `effectiveTo > effectiveFrom`; the formula's required fields must be present and contradictory ones rejected (`422 FEE_RULE_INVALID`); `createdByStaffId` is the actor. Changes affect only quotes created afterwards. `404` is reserved for a biller lookup once an S5 catalog adapter exists in S3.
- Side effects / transaction: one local transaction writes `fee_rule`, the S3 audit row and the idempotency completion.
- Idempotency: optional `Idempotency-Key`, scoped by `(actor_type, actor_id, endpoint, key)` and bound to a payload hash; the same key and hash replay the stored `201`, a different hash is `409 IDEMPOTENCY_KEY_REUSED`, an in-flight duplicate is `409 STATE_CONFLICT`.
- Example: `POST /api/v1/admin/fee-rules` with `X-Step-Up-Token` and `{"billerId":"3f0d6c3c-8f6f-4f0e-9d8d-2f6b1a7c5e11","formulaType":"FLAT","flatAmountEgp":"2.50","effectiveFrom":"2026-12-05T00:00:00Z"}`.

## S3-FEE-03 - listPromotions

- Route: `GET /admin/promotions`
- Module: Fees & Commissions
- FRs: FR-16, FR-24
- Auth: bearer (global security)
- Request: none
- Parameters: query:billerId, query:status, query:limit, query:cursor
- Success: `200` - Paginated promotions.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: ADMIN or AUDITOR; `limit` 1-100 (default 25); ordered by `startsAt DESC, promotionId DESC`; cursor opaque, scoped and 24-hour; filters `billerId` and stored `status`; window instants are returned as UTC ISO and interpreted as inclusive `Africa/Cairo` endpoints.
- Side effects / transaction: read-only.
- Idempotency: safe and idempotent; no key.
- Example: `GET /api/v1/admin/promotions?status=ACTIVE&limit=25`.

## S3-FEE-04 - createPromotion

- Route: `POST /admin/promotions`
- Module: Fees & Commissions
- FRs: FR-16, FR-24, FR-25
- Auth: bearer (global security)
- Request: CreatePromotionRequest (application/json)
- Parameters: header:X-Step-Up-Token, header:Idempotency-Key
- Step-up action: PROMOTION_CREATE (verified by S3 StepUpGuard through S1's internal verifier).
- Success: `201` - Promotion created.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: ADMIN with step-up `PROMOTION_CREATE`; `endsAt > startsAt`; the created status is `ACTIVE` (the window already gates application, so a future window is effectively scheduled); `createdByStaffId` is the actor; the audit row and the optional idempotency completion commit with the promotion. `404` is reserved for a biller lookup once an S5 catalog adapter exists in S3.
- Side effects / transaction: one local transaction writes `promotion`, the audit row and the idempotency completion.
- Idempotency: optional key with the same replay/conflict rules as `S3-FEE-02`.
- Example: `POST /api/v1/admin/promotions` with the documented body.

## S3-FEE-05 - updatePromotion

- Route: `PATCH /admin/promotions/{promotionId}`
- Module: Fees & Commissions
- FRs: FR-16, FR-24, FR-25
- Auth: bearer (global security)
- Request: UpdatePromotionRequest (application/json)
- Parameters: path:promotionId, header:X-Step-Up-Token
- Step-up action: PROMOTION_UPDATE (verified by S3 StepUpGuard through S1's internal verifier).
- Success: `200` - Promotion updated.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: ADMIN with step-up `PROMOTION_UPDATE`; only supplied fields change; `startsAt`/`endsAt` null means no change; the merged window still satisfies `endsAt > startsAt`; an unknown id is `404`; status is stored and only `ACTIVE` applies; changes affect only later quotes.
- Side effects / transaction: one local transaction writes `promotion` and the audit row.
- Idempotency: the contract has no key; a repeated identical patch converges but writes another audit row.
- Example: `PATCH /api/v1/admin/promotions/00000000-0000-4000-8000-000000000001` with `{"status":"DISABLED"}`.

## S3-UNKNOWN-01 - resolveUnknownPayment

- Route: `POST /support/payments/{paymentRef}/resolution`
- Module: Unknown Resolution
- FRs: FR-13, FR-26
- Auth: bearer, SUPPORT + step-up 2FA
- Request: ResolveUnknownRequest (application/json)
- Parameters: path:paymentRef, header:X-Step-Up-Token
- Success: `200` - Payment resolved.
- Step-up action: PAYMENT_RESOLVE (verified by S3 StepUpGuard through S1's internal verifier).
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict; `422` UnprocessableEntity
- Invariants: SUPPORT (STAFF + `SUPPORT`) only. Only an `Unknown` payment can be resolved; any other state is `409`. The ledger is read before the decision: a committed settle resolves to `Completed`, a committed release to `Failed`, regardless of the requested outcome. When neither effect exists, the requested outcome runs the settle or the release saga. An unconfirmed ledger keeps the payment `Unknown`, never releases the hold and returns `409`; a refused saga step is `422`. Silence never releases a hold.
- Side effects / transaction: one S3 local transaction with the payment compare-and-set, state history, audit, outbox, the stored evidence and the optional idempotency completion; any ledger effect is the existing S2 saga step idempotent by `(sagaId, step)`, never a distributed transaction.
- Idempotency: optional `Idempotency-Key` (8-128 visible ASCII), scoped by `(actor_type, actor_id, endpoint, key)` and bound to the payload hash; same key and hash replays the stored `200`, a different hash is `409 IDEMPOTENCY_KEY_REUSED`, an in-flight duplicate is `409 STATE_CONFLICT`. Retention is 7 years (money-moving).
- Example: `POST /api/v1/support/payments/PL-2026-000123/resolution` with `{"outcome":"FAILED","evidence":"Biller has no record of TUN-7712; hold released."}`.

## Payment result outbox contract

Not an HTTP endpoint. S3 is the producer for S6's customer notifications.

- The outbox relay publishes every event to `paylink.payments` (S7 analytics) and additionally publishes `PAYMENT_RESULT_EVENT_TYPES` to `paylink.payment-results` (S6): `payment.completed`, `payment.failed`, `payment.pending_batch`, `payment.unknown`, `payment.resolved`, `payment.refunded`.
- Every payment transition outbox payload carries `paymentRef`, `state` (the resulting state) and `customerId` when the payment has one. Outcome-specific fields stay as supplied.
- An `UNKNOWN` event tells the customer the payment was sent and awaits confirmation; the later `payment.resolved` event carries the final `COMPLETED` or `FAILED` state.
- The relay marks the outbox row published only after every topic publish succeeds. A failed publish leaves it pending for retry.

## Analytics outbox contract

Not an HTTP endpoint and not a SPEC id: this is the `PaymentAnalytics` snapshot S3 emits for S7's daily totals (S7 read side: `backend/apps/s7-reconciliation/src/admin-analytics/`).

- Aggregate type `PaymentAnalytics`, event type `payment.analytics.recorded`, aggregate id = the payment reference, `paymentCount` = 1 per snapshot. S7 keeps the newest snapshot per aggregate id, so a second snapshot for one payment counts once.
- Contributing transitions are entries into Completed, Failed or Rejected: `SUCCESS_CONFIRMED`, `CHECKS_FAILED`, `EXPLICIT_REFUSAL`, `DISPATCH_ABORTED`, `RESULT_SUCCESS`, `RESULT_FAILURE`. `TIMEOUT`, `NETCO_ENQUEUED`, `REQUERY_DUE`, `NO_RESULT_BY_T2`, `REFUND_REQUESTED`, `REFUND_APPROVED` and `REFUND_REJECTED` emit nothing.
- Payload: `billerId`, `state`, `paymentCount`, `paymentAmountEgp`, `feeEgp`, `commissionEgp`. The three amounts are two-place EGP strings: the bill amount, the fee and the accrued agent commission (sum of `ACCRUED` rows for a completed payment, `0.00` otherwise).
- Transaction: the outbox row commits with the payment CAS, history, audit and attached rows. A projector failure rolls the whole payment transition back. The relay publishes `eventId`, `eventType`, `aggregateType`, `aggregateId` and `occurredAt` as headers; `occurredAt` is the transition instant, not the relay time.
- No backfill: payments that predate this contract have no snapshot, so old business days keep zero analytics until a separate backfill job exists.

## Traceability

| SPEC id       | FR                                      | operationId           | Test file                                       | Status      |
| ------------- | --------------------------------------- | --------------------- | ----------------------------------------------- | ----------- |
| S3-PAY-01     | FR-8, FR-16                             | inquireBill           | backend/test/unit/s3-pay-inquiry.spec.ts        | implemented |
| S3-PAY-02     | FR-20                                   | searchPayments        | backend/test/unit/s3-payment-search.spec.ts     | implemented |
| S3-PAY-03     | FR-9, FR-10, FR-11, FR-12, FR-13, FR-31 | payBill               | backend/test/unit/s3-pay-bill.spec.ts           | implemented |
| S3-PAY-04     | FR-20                                   | getPayment            | backend/test/unit/s3-payment-detail.spec.ts     | implemented |
| S3-PAY-05     | FR-11, FR-20                            | getPaymentHistory     | backend/test/unit/s3-payment-history.spec.ts    | implemented |
| S3-REF-01     | FR-10, FR-27                            | requestRefund         | backend/test/unit/s3-refund-request.spec.ts     | implemented |
| S3-REF-02     | FR-10, FR-25, FR-27                     | approveRefund         | backend/test/unit/s3-refund-decision.spec.ts    | implemented |
| S3-UNKNOWN-01 | FR-13, FR-26                            | resolveUnknownPayment | backend/test/unit/s3-unknown-resolution.spec.ts | implemented |
| S3-REF-03     | FR-10, FR-25, FR-27                     | rejectRefund          | backend/test/unit/s3-refund-decision.spec.ts    | implemented |
| S3-FEE-01     | FR-16, FR-24                            | listFeeRules          | backend/test/unit/s3-fee-rules.spec.ts          | implemented |
| S3-FEE-02     | FR-16, FR-24, FR-25                     | createFeeRule         | backend/test/unit/s3-fee-rules.spec.ts          | implemented |
| S3-FEE-03     | FR-16, FR-24                            | listPromotions        | backend/test/unit/s3-promotions.spec.ts         | implemented |
| S3-FEE-04     | FR-16, FR-24, FR-25                     | createPromotion       | backend/test/unit/s3-promotions.spec.ts         | implemented |
| S3-FEE-05     | FR-16, FR-24, FR-25                     | updatePromotion       | backend/test/unit/s3-promotions.spec.ts         | implemented |

## Completion boundary

Every S3-owned route, worker, repository and policy is implemented when this
table's S3 column is empty. The remaining gaps belong to other services or to
deployment, and are listed here instead of being silently claimed as done.

| Gap                                                     | Owner           | Boundary                                                                |
| ------------------------------------------------------- | --------------- | ----------------------------------------------------------------------- |
| S2 ledger HTTP adapter (hold, settle, release, reverse) | F5 + S2         | S3 calls `LedgerPort`; the adapter is a fail-closed `503` in this repo  |
| S4 fraud HTTP adapter                                   | F5 + S4         | S3 calls `FraudCheckPort`; fail-closed                                  |
| S5 biller catalog and integration HTTP adapters         | F5 + S5         | S3 calls `BillerCatalogPort` and `BillerIntegrationPort`; fail-closed   |
| S2 refund credit used by `approveRefund`                | S2 slice        | The S2 credit endpoint is `501`; S3 owns the saga step and its recovery |
| TopUpNet callback consumer in S3                        | unassigned      | No S3 SPEC id; the event contract belongs to S1/S5                      |
| NetCo batch result ingestion and parsing                | S5 / S7         | S3 applies a normalized result, not a CSV file                          |
| S6 consumer for `payment.escalated`                     | S6 slice        | S3 writes its own outbox event only                                     |
| Production Kafka topics, partitions and replication     | H2 / deployment | Dev Compose is one broker; values live in `docs/deployment.md`          |
