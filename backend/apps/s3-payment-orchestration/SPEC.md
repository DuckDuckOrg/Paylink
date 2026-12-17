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
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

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
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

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
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S3-FEE-01 - listFeeRules

- Route: `GET /admin/fee-rules`
- Module: Fees & Commissions
- FRs: FR-16, FR-24
- Auth: bearer (global security)
- Request: none
- Parameters: query:billerId, query:effectiveAt, query:limit, query:cursor
- Success: `200` - Paginated fee rules.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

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
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S3-FEE-03 - listPromotions

- Route: `GET /admin/promotions`
- Module: Fees & Commissions
- FRs: FR-16, FR-24
- Auth: bearer (global security)
- Request: none
- Parameters: query:billerId, query:status, query:limit, query:cursor
- Success: `200` - Paginated promotions.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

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
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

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
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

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
| S3-PAY-01     | FR-8, FR-16                             | inquireBill           | backend/test/unit/s3-pay-inquiry.spec.ts | implemented |
| S3-PAY-02     | FR-20                                   | searchPayments        | backend/test/unit/s3-payment-search.spec.ts | implemented |
| S3-PAY-03     | FR-9, FR-10, FR-11, FR-12, FR-13, FR-31 | payBill               | backend/test/unit/s3-pay-bill.spec.ts    | implemented |
| S3-PAY-04     | FR-20                                   | getPayment            | backend/test/unit/s3-payment-detail.spec.ts | implemented |
| S3-PAY-05     | FR-11, FR-20                            | getPaymentHistory     | backend/test/unit/s3-payment-history.spec.ts | implemented |
| S3-REF-01     | FR-10, FR-27                            | requestRefund         | -         | stub   |
| S3-REF-02     | FR-10, FR-25, FR-27                     | approveRefund         | -         | stub   |
| S3-UNKNOWN-01 | FR-13, FR-26                            | resolveUnknownPayment | -         | stub   |
| S3-REF-03     | FR-10, FR-25, FR-27                     | rejectRefund          | -         | stub   |
| S3-FEE-01     | FR-16, FR-24                            | listFeeRules          | -         | stub   |
| S3-FEE-02     | FR-16, FR-24, FR-25                     | createFeeRule         | -         | stub   |
| S3-FEE-03     | FR-16, FR-24                            | listPromotions        | -         | stub   |
| S3-FEE-04     | FR-16, FR-24, FR-25                     | createPromotion       | -         | stub   |
| S3-FEE-05     | FR-16, FR-24, FR-25                     | updatePromotion       | -         | stub   |
