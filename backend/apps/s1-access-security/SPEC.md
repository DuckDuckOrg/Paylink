# SPEC - S1 Access & Security

Behavioral contract for `s1-access-security`. Tests cite SPEC ids; a test that never failed is not evidence.

Sources: `docs/api/openapi.yaml`, `docs/api/api-endpoints.md`, `docs/requirements.md`,
`docs/design/class/*.puml`.

Rules:

- One section per endpoint. Fill every `TBD` in the implementing issue before writing tests.
- Code and SPEC disagree: fix one deliberately. A SPEC change is reviewed, not a test edit.
- Status is `stub` until the route stops returning 501, then `implemented` with a test file.

## S1-AUTH-01 - login

- Route: `POST /auth/login`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: public
- Request: LoginRequest (application/json)
- Parameters: none
- Success: `202` - OTP challenge created.
- Errors: `400` BadRequest; `401` Unauthorized; `422` UnprocessableEntity; `429` TooManyRequests
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S1-AUTH-02 - verifyOtp

- Route: `POST /auth/otp/verify`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: public
- Request: OtpVerifyRequest (application/json)
- Parameters: none
- Success: `200` - Token pair issued.
- Errors: `400` BadRequest; `401` Unauthorized; `429` TooManyRequests
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S1-AUTH-03 - refreshToken

- Route: `POST /auth/token/refresh`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: public; the refresh token in the body is the credential (no bearer header)
- Request: inline (application/json)
- Parameters: none
- Success: `200` - New token pair. The old refresh token is consumed.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S1-AUTH-04 - logout

- Route: `POST /auth/logout`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: bearer (global security)
- Request: none
- Parameters: none
- Success: `204` - Session revoked. Idempotent.
- Errors: `401` Unauthorized
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S1-AUTH-05 - stepUp

- Route: `POST /auth/step-up`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: bearer (global security)
- Request: StepUpRequest (application/json)
- Parameters: none
- Success: `200` - Step-up token issued for the named action.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `429` TooManyRequests
- Invariants: the OTP comes from `POST /auth/step-up/challenge` for the same action; the token is bound to that one action and expires quickly.
- Side effects / transaction: none on verify beyond consuming the challenge; the step-up token is issued only after a successful OTP check.
- Idempotency: one challenge is consumed once.
- Example: `POST /api/v1/auth/step-up` with `{"action":"REFUND_APPROVE","otp":"123456"}` and `X-Step-Up-Token` from the challenge.

## S1-AUTH-07 - stepUpChallenge

- Route: `POST /auth/step-up/challenge`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: bearer (global security)
- Request: StepUpChallengeRequest (application/json)
- Parameters: none
- Success: `202` - Step-up OTP challenge created.
- Errors: `400` BadRequest; `401` Unauthorized; `429` TooManyRequests
- Invariants: the challenge is bound to the authenticated session and one action; step-up never reuses a login challenge.
- Side effects / transaction: one OTP challenge row; the OTP message is written to the outbox for asynchronous delivery.
- Idempotency: a new challenge per request; older challenges for the same action expire.
- Example: `POST /api/v1/auth/step-up/challenge` with `{"action":"REFUND_APPROVE"}`.

## S1-AUTH-06 - me

- Route: `GET /auth/me`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: bearer (global security)
- Request: none
- Parameters: none
- Success: `200` - Current principal.
- Errors: `401` Unauthorized; `403` Forbidden
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S1-HOOK-01 - receiveTopUpNetCallback

- Route: `POST /webhooks/topupnet`
- Module: Webhook Ingress
- FRs: FR-14, FR-30
- Auth: public
- Request: TopUpNetCallback (application/json)
- Parameters: header:X-TopUpNet-Signature, header:X-TopUpNet-Nonce, header:X-TopUpNet-Timestamp
- Success: `200` - Event durably stored, or duplicate already stored.
- Errors: `400` BadRequest; `401` Unauthorized
- Invariants: the signature is HMAC-SHA256 of `timestamp.nonce.rawBody`, compared in constant time; the secret is read from S5 and never stored in S1; the timestamp must be within 300 seconds of now. The intake row belongs to S5 (`s5_biller.biller_event`, unique `(billerId, eventId)` and unique nonce); S1 keeps no second writable copy.
- Side effects / transaction: S1 verifies, then calls S5's internal intake; S5 inserts `biller_event` and its `outbox_event` in one local transaction. A repeated event id or nonce returns `200` and writes no second row. If S5 is unavailable S1 fails the request so the provider retries.
- Idempotency: unique `(biller_id, event_id)` and unique nonce in S5's own schema.
- Example: `POST /api/v1/webhooks/topupnet` with `X-TopUpNet-Signature`, `X-TopUpNet-Nonce` and `X-TopUpNet-Timestamp`; body `{"eventId":"evt-1","paymentRef":"PL-1","status":"SUCCESS","billerReference":"B-1","amountEgp":"100.00","occurredAt":"2026-12-11T08:00:00.000Z"}`.

## Traceability

| SPEC id    | FR           | operationId             | Test file                                 | Status      |
| ---------- | ------------ | ----------------------- | ----------------------------------------- | ----------- |
| S1-AUTH-01 | FR-29        | login                   | -                                         | stub        |
| S1-AUTH-02 | FR-29        | verifyOtp               | -                                         | stub        |
| S1-AUTH-03 | FR-29        | refreshToken            | -                                         | stub        |
| S1-AUTH-04 | FR-29        | logout                  | -                                         | stub        |
| S1-AUTH-05 | FR-29        | stepUp                  | -                                         | stub        |
| S1-AUTH-07 | FR-29        | stepUpChallenge         | -                                         | stub        |
| S1-AUTH-06 | FR-29        | me                      | -                                         | stub        |
| S1-HOOK-01 | FR-14, FR-30 | receiveTopUpNetCallback | backend/test/unit/webhook-ingress.spec.ts | implemented |
