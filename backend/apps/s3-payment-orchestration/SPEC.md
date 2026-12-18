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
- Invariants: customers only see payments where `customerId` equals their actor id; agents only see payments where `agentId` equals their actor id; support and auditors may search all payments; `limit` defaults to 25 (max 100) and `cursor` is opaque keyset pagination over `(createdAt, paymentRef)`.
- Side effects / transaction: read-only; no local transaction, no audit row, no events emitted or consumed, no compensation. Retention: n/a.
- Idempotency: read-only; no claim.
- Example: `GET /api/v1/payments?state=UNKNOWN&limit=25`.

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
- Example: `POST /api/v1/payments` with `Idempotency-Key: 7f6c...`; body `{"quoteId":"q-1","walletId":"w-1","idempotencyKey":"7f6c..."}`.

## S3-PAY-04 - getPayment

- Route: `GET /payments/{paymentRef}`
- Module: Payment Processing
- FRs: FR-20
- Auth: bearer (global security)
- Request: none
- Parameters: path:paymentRef
- Success: `200` - Payment detail.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: customers only see their own payments (`customerId`); agents only see their own assisted payments (`agentId`); support and auditors may read any payment; `closed` is computed by `PaymentClosedPolicy` from state, `refundDeadline`, and open refund requests.
- Side effects / transaction: read-only; no local transaction, no audit row, no events emitted or consumed, no compensation. Retention: n/a.
- Idempotency: read-only; no claim.
- Example: `GET /api/v1/payments/PL-2026-000123`.

## S3-PAY-05 - getPaymentHistory

- Route: `GET /payments/{paymentRef}/history`
- Module: Payment Processing
- FRs: FR-11, FR-20
- Auth: bearer (global security)
- Request: none
- Parameters: path:paymentRef
- Success: `200` - State history.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: returns the full append-only state transition history ordered chronologically (`occurredAt` ascending); enforces the same actor visibility rule as `getPayment`.
- Side effects / transaction: read-only; no local transaction, no audit row, no events emitted or consumed, no compensation. Retention: n/a.
- Idempotency: read-only; no claim.
- Example: `GET /api/v1/payments/PL-2026-000123/history`.

## S3-REF-01 - requestRefund

- Route: `POST /payments/{paymentRef}/refunds`
- Module: Payment Processing
- FRs: FR-10, FR-27
- Auth: bearer (global security)
- Request: RefundRequestCommand (application/json)
- Parameters: path:paymentRef, header:Idempotency-Key
- Success: `200` - Nothing to refund; audit record only, no second credit.; `201` - Refund request created.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict; `422` UnprocessableEntity
- Invariants: only `COMPLETED` payments within `refundDeadline` (30 Cairo calendar days) with no open `REQUESTED` refund may open a refund request (T15); a `FAILED` payment returns `200` with an audit-only "nothing to refund" explanation and zero credit; customer may request only their own payment.
- Side effects / transaction: one S3 local transaction transitions `COMPLETED -> REFUNDREQUESTED`, creates `RefundRequest`, appends `PaymentStateHistory`, `AuditRecord`, `OutboxEvent` (`refund.requested`), and completes `IdempotencyRecord`. Events consumed: none. Compensation: T18 reject returns to `COMPLETED`. Retention: audit 7 years; idempotency 90 days.
- Idempotency: claim `(actorType, actorId, endpoint, key)` before work; different payload hash returns `409 IDEMPOTENCY_KEY_REUSED`.
- Example: `POST /api/v1/payments/PL-2026-000123/refunds` with `Idempotency-Key: ref-1` and `{"reason":"Duplicate charge"}`.

## S3-REF-02 - approveRefund

- Route: `POST /refunds/{refundRequestId}/approve`
- Module: Payment Processing
- FRs: FR-10, FR-25, FR-27
- Auth: bearer (global security)
- Request: RefundDecisionCommand (application/json)
- Parameters: path:refundRequestId, header:X-Step-Up-Token, header:Idempotency-Key
- Step-up action: REFUND_APPROVE (verified by S3 StepUpGuard through S1's internal verifier).
- Success: `200` - Refund approved and posted.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict; `422` UnprocessableEntity
- Invariants: only a `REQUESTED` refund request can be approved (T17); reverses principal, fee, and any agent commission atomically in S2, then transitions payment `REFUNDREQUESTED -> REFUNDED` and marks any `AgentCommission` `REVERSED`.
- Side effects / transaction: S2 local transaction credits customer wallet and reverses fee/commission via `POST /internal/refunds/:refundRequestId/credit`; S3 local transaction commits `RefundRequest(APPROVED)`, `RefundRecord(FULL_REVERSAL)`, `Payment(REFUNDED)`, `PaymentStateHistory`, `AuditRecord`, `OutboxEvent` (`refund.approved`, `PaymentResult`), and `IdempotencyRecord`. Compensation: S2 credit is idempotent by `refundRequestId`. Retention: audit 7 years; idempotency 90 days.
- Idempotency: claim `(actorType, actorId, endpoint, key)` before work; duplicate key replays stored `200`.
- Example: `POST /api/v1/refunds/{refundRequestId}/approve` with `X-Step-Up-Token: ...`, `Idempotency-Key: app-1`, body `{"reason":"Verified non-delivery"}`.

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
- Invariants: only a `REQUESTED` refund request can be rejected (T18); transitions payment `REFUNDREQUESTED -> COMPLETED` with no ledger movement so the customer may submit a new request while `now <= refundDeadline`.
- Side effects / transaction: one S3 local transaction updates `RefundRequest(REJECTED)`, transitions `Payment` to `COMPLETED`, appends `PaymentStateHistory`, `AuditRecord`, `OutboxEvent` (`refund.rejected`), and completes `IdempotencyRecord`. Compensation: none. Retention: audit 7 years; idempotency 90 days.
- Idempotency: claim `(actorType, actorId, endpoint, key)` before work; duplicate key replays stored `200`.
- Example: `POST /api/v1/refunds/{refundRequestId}/reject` with `X-Step-Up-Token: ...`, `Idempotency-Key: rej-1`, body `{"reason":"Biller confirmed service delivered"}`.

## S3-FEE-01 - listFeeRules

- Route: `GET /admin/fee-rules`
- Module: Fees & Commissions
- FRs: FR-16, FR-24
- Auth: bearer (global security)
- Request: none
- Parameters: query:billerId, query:effectiveAt, query:limit, query:cursor
- Success: `200` - Paginated fee rules.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: rules are returned newest version first; `billerId` and `effectiveAt` filter the result; `cursor` is opaque and cursor pagination is stable across equal `effectiveFrom` values.
- Side effects / transaction: read-only, no local transaction and no audit row. Events emitted: none. Events consumed: none. Compensation: none (no state change). Retention: n/a.
- Idempotency: read-only; no claim.
- Example: `GET /api/v1/admin/fee-rules?billerId=...&effectiveAt=2026-12-18T00:00:00Z&limit=25`.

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
- Invariants: a create assigns `version = max(version for biller) + 1`; existing versions are immutable; overlapping effective windows are resolved by highest version at read time; a bad formula shape for the selected `formulaType` is `422`.
- Side effects / transaction: one S3 local transaction writes the fee rule, its audit record and idempotency completion together. `withTransactionRetry` retries serialization conflicts; the unique `(billerId, version)` key is the final guard. Events emitted: none. Events consumed: none. Compensation: none (config only, no funds). Retention: audit 7 years; idempotency 90 days.
- Idempotency: claim `(actor, endpoint, key)` before work; same key with a different payload hash is `409` and stores no conflict row; a completed claim returns the original rule; an in-flight claim is `409`.
- Example: `POST /api/v1/admin/fee-rules` with `Idempotency-Key: fee-2026-1`, `X-Step-Up-Token: ...`, body `{"billerId":"...","formulaType":"FLAT","flatAmountEgp":"2.50","effectiveFrom":"2026-12-18T00:00:00Z"}`.

## S3-FEE-03 - listPromotions

- Route: `GET /admin/promotions`
- Module: Fees & Commissions
- FRs: FR-16, FR-24
- Auth: bearer (global security)
- Request: none
- Parameters: query:billerId, query:status, query:limit, query:cursor
- Success: `200` - Paginated promotions.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: promotions are returned newest window first; `billerId` and `status` filter the result; `cursor` is opaque and stable across equal `startsAt` values.
- Side effects / transaction: read-only, no local transaction and no audit row. Events emitted: none. Events consumed: none. Compensation: none (no state change). Retention: n/a.
- Idempotency: read-only; no claim.
- Example: `GET /api/v1/admin/promotions?billerId=...&status=ACTIVE&limit=25`.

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
- Invariants: `startsAt < endsAt`; status is derived from the window at creation (`SCHEDULED`, `ACTIVE`, or `ENDED`); an unknown biller is `404`; idempotency is identical to fee-rule creation.
- Side effects / transaction: one S3 local transaction writes the promotion, its audit record and idempotency completion together. Events emitted: none. Events consumed: none. Compensation: none (config only, no funds). Retention: audit 7 years; idempotency 90 days.
- Idempotency: claim `(actor, endpoint, key)` before work; same key with a different payload hash is `409` and stores no conflict row; a completed claim returns the original promotion; an in-flight claim is `409`.
- Example: `POST /api/v1/admin/promotions` with `Idempotency-Key: promo-2026-1`, `X-Step-Up-Token: ...`, body `{"billerId":"...","name":"Zero fee day","startsAt":"2026-12-18T00:00:00Z","endsAt":"2026-12-19T00:00:00Z","feeOverrideEgp":"0.00"}`.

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
- Invariants: only supplied fields change; a missing promotion is `404`; `ACTIVE` may be set only inside the promotion window and otherwise is `409`; a null fee override is rejected so the response keeps its non-null contract.
- Side effects / transaction: one S3 local transaction updates the promotion and writes its audit record together. Events emitted: none. Events consumed: none. Compensation: none (config only, no funds). Retention: audit 7 years.
- Idempotency: no key on this route; step-up plus the audited row update are the guard.
- Example: `PATCH /api/v1/admin/promotions/{promotionId}` with `X-Step-Up-Token: ...`, body `{"status":"DISABLED"}`.

## S3-UNKNOWN-01 - resolveUnknownPayment

- Route: `POST /support/payments/{paymentRef}/resolution`
- Module: Unknown Resolution
- FRs: FR-13, FR-26
- Auth: bearer, SUPPORT + step-up 2FA
- Request: ResolveUnknownRequest (application/json)
- Parameters: path:paymentRef
- Success: `200` - Payment resolved.
- Step-up: not enforced yet. `StepUpAction` has no action for payment resolution; add `PAYMENT_RESOLVE` (or an agreed equivalent) before guarding this route.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict; `422` UnprocessableEntity
- Invariants: only an `Unknown` payment can be resolved; the ledger decides the outcome - captured funds resolve to `Completed`, a released hold to `Failed`; silence never releases a hold.
- Side effects / transaction: one S3 local transaction with the state transition, history, audit and outbox; any ledger correction is a separate S2 saga step with a named compensation.
- Idempotency: optional `Idempotency-Key`; the evidence is stored with the decision.
- Example: `POST /api/v1/support/payments/PL-2026-000123/resolution` with `X-Step-Up-Token` and `{"outcome":"FAILED","evidence":"Biller has no record of TUN-7712; hold released."}`.

## Traceability

| SPEC id       | FR                                      | operationId           | Test file | Status |
| ------------- | --------------------------------------- | --------------------- | --------- | ------ |
| S3-PAY-01     | FR-8, FR-16                             | inquireBill           | backend/test/unit/s3-inquire-bill.spec.ts             | implemented |
| S3-PAY-02     | FR-20                                   | searchPayments        | backend/test/unit/s3-payment-reads.spec.ts             | implemented |
| S3-PAY-03     | FR-9, FR-10, FR-11, FR-12, FR-13, FR-31 | payBill               | backend/test/unit/s3-pay-bill.spec.ts                 | implemented |
| S3-PAY-04     | FR-20                                   | getPayment            | backend/test/unit/s3-payment-reads.spec.ts             | implemented |
| S3-PAY-05     | FR-11, FR-20                            | getPaymentHistory     | backend/test/unit/s3-payment-reads.spec.ts             | implemented |
| S3-REF-01     | FR-10, FR-27                            | requestRefund         | backend/test/unit/s3-refunds.spec.ts                   | implemented |
| S3-REF-02     | FR-10, FR-25, FR-27                     | approveRefund         | backend/test/unit/s3-refunds.spec.ts                   | implemented |
| S3-UNKNOWN-01 | FR-13, FR-26                            | resolveUnknownPayment | backend/test/unit/s3-unknown-resolution.spec.ts        | implemented |
| S3-REF-03     | FR-10, FR-25, FR-27                     | rejectRefund          | backend/test/unit/s3-refunds.spec.ts                   | implemented |
| S3-FEE-01     | FR-16, FR-24                            | listFeeRules          | backend/test/unit/s3-fees-commissions.service.spec.ts | implemented |
| S3-FEE-02     | FR-16, FR-24, FR-25                     | createFeeRule         | backend/test/unit/s3-fees-commissions.service.spec.ts | implemented |
| S3-FEE-03     | FR-16, FR-24                            | listPromotions        | backend/test/unit/s3-fees-commissions.service.spec.ts | implemented |
| S3-FEE-04     | FR-16, FR-24, FR-25                     | createPromotion       | backend/test/unit/s3-fees-commissions.service.spec.ts | implemented |
| S3-FEE-05     | FR-16, FR-24, FR-25                     | updatePromotion       | backend/test/unit/s3-fees-commissions.service.spec.ts | implemented |
