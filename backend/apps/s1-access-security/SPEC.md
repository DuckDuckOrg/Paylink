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
- Invariants: `username` is the unique email Better Auth stores for the identity. The password is checked against Better Auth's credential hash; a failure returns one generic `401` whether or not the identity exists. A blocked account is `422`, decided only after valid credentials. The six-digit OTP is stored as an HMAC-SHA256 bound to the challenge id, expires after 300 s, dies after five wrong attempts and is single-use. A new challenge supersedes the previous open one for the actor. `channel` is `SMS` when the identity has a phone, otherwise `PUSH`.
- Side effects / transaction: one local S1 transaction writes `auth_otp_challenge`, the `auth.otp.requested` outbox message for `paylink.notifications`, and the auth audit row. Better Auth only reads the credential; no session exists before the OTP check. OTP delivery is asynchronous. The relay never publishes an event past its `expiresAt`, and it removes the `otp` field from the stored payload after delivery or terminal failure while keeping the event metadata. See `INTERNAL-CONTRACTS.md` for the event contract and S6 consumer status.
- Idempotency: not deduplicated; each request supersedes the previous challenge, so only the latest challenge verifies.
- Example: `POST /api/v1/auth/login` with `{"username":"ada@example.com","password":"correct horse"}` returns `202 {"challengeId":"…","expiresAt":"…","purpose":"LOGIN","channel":"PUSH"}`. Bad credentials return `401` with `detail: "Invalid credentials."`.

## S1-AUTH-02 - verifyOtp

- Route: `POST /auth/otp/verify`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: public
- Request: OtpVerifyRequest (application/json)
- Parameters: none
- Success: `200` - Token pair issued.
- Errors: `400` BadRequest; `401` Unauthorized; `429` TooManyRequests
- Invariants: the challenge must exist, be `LOGIN`, unconsumed, unexpired and under five failures; the OTP compare is constant time. Success issues one Better Auth session (the access token) and one refresh token stored only as a SHA-256 hash. The account must still be `ACTIVE`. Wrong, expired, consumed or exhausted challenges all return the same `401`; five failures invalidate the challenge. A consumed challenge is never verified twice and creates no second session.
- Side effects / transaction: Better Auth writes the session; one local S1 transaction consumes the challenge by compare-and-set, writes `auth_refresh_token` and the audit row. Compensation: if the local transaction fails, the new session is revoked.
- Idempotency: challenge consumption is compare-and-set; exactly one verification wins.
- Example: `POST /api/v1/auth/otp/verify` with `{"challengeId":"…","otp":"123456"}` returns `200 {"accessToken":"…","refreshToken":"rt_…","tokenType":"Bearer","expiresAt":"…","principal":{"actorId":"…","actorType":"CUSTOMER","role":null,"accountStatus":"ACTIVE","sessionId":"…"}}`.

## S1-AUTH-03 - refreshToken

- Route: `POST /auth/token/refresh`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: public; the refresh token in the body is the credential (no bearer header)
- Request: inline (application/json)
- Parameters: none
- Success: `200` - New token pair. The old refresh token is consumed.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: the refresh token is opaque (`rt_…`), stored only as a SHA-256 hash and single-use. Rotation consumes the old row and inserts a new one; the old access token is revoked after the new session exists. Reusing a consumed token revokes its session and the whole token family and returns `401`. A revoked session or blocked account returns `403`; an unknown or expired token returns `401`.
- Side effects / transaction: Better Auth creates and revokes the session; one local S1 transaction consumes the old grant, inserts the new grant and writes the audit row. Compensation: the new session is revoked if the local transaction fails.
- Idempotency: a consumed token never returns a pair; replay is rejected.
- Example: `POST /api/v1/auth/token/refresh` with `{"refreshToken":"rt_…"}` returns `200` with a new `TokenPair`; the same request again returns `401`.

## S1-AUTH-04 - logout

- Route: `POST /auth/logout`
- Module: Auth & RBAC
- FRs: FR-29
- Auth: bearer (global security)
- Request: none
- Parameters: none
- Success: `204` - Session revoked. Idempotent.
- Errors: `401` Unauthorized
- Invariants: requires a bearer session. Revokes the Better Auth session and every refresh grant of that session. The revoke itself is idempotent: a second call for the same session is a no-op. A request carrying an already-revoked token is still rejected with `401` by the guard before the controller.
- Side effects / transaction: Better Auth deletes the session; one local S1 transaction revokes the refresh family and writes the audit row.
- Idempotency: yes; delete and family revoke are no-ops when already done.
- Example: `POST /api/v1/auth/logout` with `Authorization: Bearer <session token>` returns `204`; repeating it with the revoked token returns `401`.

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
- Invariants: returns only the principal the guard verified from the session; `accountStatus` is `ACTIVE` because a banned actor never holds a session. `X-Actor-*` headers are never read. A malformed, expired or revoked token is `401`; a principal with no policy rule is `403`, both as RFC 7807 problem+json.
- Side effects / transaction: none.
- Idempotency: safe GET.
- Example: `GET /api/v1/auth/me` with a customer session returns `200 {"actorId":"…","actorType":"CUSTOMER","role":null,"accountStatus":"ACTIVE","sessionId":"…"}`; without a token it returns `401` with code `UNAUTHENTICATED`.

## S1-HOOK-01 - receiveTopUpNetCallback

- Route: `POST /webhooks/topupnet`
- Module: Webhook Ingress
- FRs: FR-14, FR-30
- Auth: public
- Request: TopUpNetCallback (application/json)
- Parameters: header:X-TopUpNet-Signature, header:X-TopUpNet-Nonce, header:X-TopUpNet-Timestamp
- Success: `200` - Event durably stored, or duplicate already stored.
- Errors: `400` BadRequest; `401` Unauthorized
- Invariants: the provider signature contract is not available in this repository. The current implementation assumes HMAC-SHA256 of `timestamp.nonce.rawBody`, lowercase hex in the three `X-TopUpNet-*` headers, a 300-second timestamp window, and constant-time comparison; the secret is read from S5 and never stored in S1. These assumptions are unverified and tracked in `SECURITY-DECISIONS.md`. The intake row belongs to S5 (`s5_biller.biller_event`, unique `(billerId, eventId)` and unique nonce); S1 keeps no second writable copy.
- Side effects / transaction: S1 verifies, then calls S5's internal intake; S5 inserts `biller_event` and its `outbox_event` in one local transaction. A repeated event id or nonce returns `200` and writes no second row. If S5 is unavailable S1 fails the request so the provider retries.
- Idempotency: unique `(biller_id, event_id)` and unique nonce in S5's own schema.
- Example: `POST /api/v1/webhooks/topupnet` with `X-TopUpNet-Signature`, `X-TopUpNet-Nonce` and `X-TopUpNet-Timestamp`; body `{"eventId":"evt-1","paymentRef":"PL-1","status":"SUCCESS","billerReference":"B-1","amountEgp":"100.00","occurredAt":"2026-12-11T08:00:00.000Z"}`.

## S1-RBAC-01 - authenticated access to every business route

- Route: every S1-owned route and every route proxied by the S1 gateway, except the public allow-list.
- Module: Auth & RBAC (`AuthorizationGuard`, `RbacPolicy`, `SessionVerifier`)
- FRs: FR-29
- Auth: bearer Better Auth session token
- Request: `Authorization: Bearer <opaque session token>`
- Public: `GET /health`, `GET /health/ready`, `GET /health/services`, `POST /auth/login`, `POST /auth/otp/verify`, `POST /auth/token/refresh` (refresh token in the body is the credential), `POST /customers`, `POST /webhooks/topupnet` (HMAC signature, not a bearer token).
- Success: the request reaches its controller or the gateway forwards it; `request.principal` carries `actorId`, `actorType`, `role` and `sessionId` from the verified session.
- Errors: `401 UNAUTHENTICATED` when the header is missing, malformed, expired, revoked, banned or not a session; `403 FORBIDDEN` when the authenticated role has no matching policy rule or the route is undocumented.
- Invariants: authentication is checked before authorization. Roles come only from `docs/api/api-endpoints.md`; `SYSTEM` is internal and never passes this guard. `X-Actor-Id`, `X-Actor-Type` and `X-Actor-Role` are ignored. Default-deny: an authenticated caller with no rule is refused. `owner` cells are widened to the owning human roles here and rechecked by the owning service before it acts.
- Side effects / transaction: none. The guard performs no write and holds no transaction; it calls Better Auth's session lookup and attaches the principal to the request.
- Idempotency: not applicable; safe to retry.
- Example: `GET /api/v1/payments` without `Authorization` returns `401 application/problem+json` with code `UNAUTHENTICATED`; the same request with a CUSTOMER, AGENT or SUPPORT session reaches the payments controller, and with an AUDITOR session returns `403 FORBIDDEN`.
- Status: implemented. Tests: `backend/test/unit/route-policy.spec.ts`, `backend/test/unit/authorization-guard.spec.ts`, `backend/test/unit/authorization-http.spec.ts`, `backend/test/unit/s1-module-graph.spec.ts`. Business handlers behind the guard still return `501` until their own SPEC sections are implemented.

## Traceability

| SPEC id    | FR           | operationId             | Test file                                 | Status      |
| ---------- | ------------ | ----------------------- | ----------------------------------------- | ----------- |
| S1-AUTH-01 | FR-29        | login                   | backend/test/unit/auth-flows.spec.ts      | implemented |
| S1-AUTH-02 | FR-29        | verifyOtp               | backend/test/unit/auth-flows.spec.ts      | implemented |
| S1-AUTH-03 | FR-29        | refreshToken            | backend/test/unit/auth-flows.spec.ts      | implemented |
| S1-AUTH-04 | FR-29        | logout                  | backend/test/unit/auth-flows.spec.ts      | implemented |
| S1-AUTH-05 | FR-29        | stepUp                  | backend/test/unit/auth-flows.spec.ts      | implemented |
| S1-AUTH-07 | FR-29        | stepUpChallenge         | backend/test/unit/auth-flows.spec.ts      | implemented |
| S1-AUTH-06 | FR-29        | me                      | backend/test/unit/auth-flows.spec.ts      | implemented |
| S1-HOOK-01 | FR-14, FR-30 | receiveTopUpNetCallback | backend/test/unit/webhook-ingress.spec.ts | implemented |
