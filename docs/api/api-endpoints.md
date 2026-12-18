# PayLink API Endpoints

**Status:** Design proposal derived from `docs/requirements.md` and `docs/architecture/diagrams-and-design.md`.
The source documents define logical operations, not HTTP routes. Paths, verbs, payloads and status codes below are proposed REST mappings. Each endpoint cites the catalog operation and functional requirements it implements.

- Canonical production base URL: `https://api.paylink.eg/api/v1`
- `https://sandbox-api.paylink.eg/api/v1` is sandbox-only (the Sandbox server in `docs/api/openapi.yaml`), not a second production base URL.
- Media type: `application/json; charset=utf-8`
- Errors: `application/problem+json` (RFC 7807)
- Money: JSON string with two decimals, e.g. `"123.45"`. EGP only. Never a JSON number.
- Time: ISO-8601 UTC in payloads. Business dates use `Africa/Cairo` calendar days.
- IDs: UUID v4 strings except `paymentRef` (opaque globally unique string).

---

## 1. Gateway behaviour

`s1-access-security` is the single entry point and policy enforcement point; there is no separate proxy. Its HTTP API owns:

| Concern        | Behaviour                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------- |
| TLS            | Terminates TLS. Plain HTTP is refused.                                                      |
| Authentication | Rejects missing/expired bearer tokens with `401`.                                           |
| Authorization  | Default-deny RBAC on every route. `403` when the role is not allowed.                       |
| Rate limiting  | Per-actor and per-IP token bucket. `429` + `Retry-After`.                                   |
| Routing        | Routes by path prefix to the owning service; S3 owns every refund route. No business logic. |
| Body limits    | Rejects oversize JSON before routing.                                                       |
| Correlation    | Propagates `X-Request-Id`; generates one when absent.                                       |

Authorization is enforced twice: in S1 and again in the owning service before money moves (requirements 2.3).

### Versioning

- Path version: `/api/v1`.
- Breaking changes require `/api/v2`. Additive fields are non-breaking.
- Unknown request fields are rejected (`additionalProperties: false`) so client mistakes fail loudly.

### Health and readiness

Not part of the public contract. `GET /api/v1/health` and `GET /api/v1/health/ready` are infrastructure probes, excluded from this document and from the OpenAPI spec.

---

## 2. Authentication, 2FA and step-up

### Login flow

1. `POST /auth/login` with credentials. The server starts an OTP challenge and returns `challengeId`. No token yet.
2. OTP is delivered by the Notification Subsystem; login never waits on SMS.
3. `POST /auth/otp/verify` with `challengeId` + `otp` returns the token pair.
4. `POST /auth/token/refresh` rotates the pair. Refresh tokens are single-use.
5. `POST /auth/logout` revokes the session.

### Step-up

Sensitive actions require a second OTP confirmation shortly before the action. `POST /auth/step-up/challenge` sends the OTP for one action; `POST /auth/step-up` verifies it and returns a short-lived step-up token bound to that action. Callers pass it as `X-Step-Up-Token`.

Required for: refund approval/rejection, block/unblock, fee-rule changes, promotion changes, limit-rule changes.

### Role matrix

| Role          | Read                                                        | Write                                                                                                  |
| ------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Customer      | Own wallet, own payments, own notifications, biller catalog | Register, top up own wallet (card), inquire, pay own bill, request refund of own payment               |
| Agent         | Assisted customer's payment, own float                      | Cash top-up for a named customer, pay on behalf of a customer                                          |
| Admin         | Billers, fees, promotions, limits, analytics                | Create/edit/disable billers, edit fee/promotion/limit config                                           |
| Support       | Any payment and history, audit records, reconciliation      | Block/unblock with reason, approve/reject refunds, approve KYC tier upgrades, resolve unknown payments |
| Auditor       | Audit records, reconciliation, analytics, fee/limit history | Nothing                                                                                                |
| System worker | Internal only                                               | Internal only. Never exposed through the gateway.                                                      |

Explicit denials from requirements 2.1 are enforced: Admin cannot initiate payments or approve refunds; Support cannot edit config; Customer cannot act for another customer.

---

## 3. Idempotency

- Key scope: `(actor_type, actor_id, endpoint, Idempotency-Key)` (FR-10).
- The key is bound to a hash of the request payload.
- First request atomically inserts an `IN_FLIGHT` row in the owning schema, then completes with the stored status and body in the same commit as the domain effect.
- Same key + same hash → replay the stored response. No second ledger or biller effect.
- Same key + different hash → `409` with `IDEMPOTENCY_KEY_REUSED`. The original result is never overwritten.
- `retention_until` is a compliance date, not a TTL. Redis may evict; the persisted row may not.
- Required on: `POST /payments`, `POST /wallets/{walletId}/top-ups`, `POST /payments/{paymentRef}/refunds`, refund approve/reject, block/unblock.
- Recommended on admin create/update calls; used to replay the same version safely.

`Idempotency-Key` format: opaque, 8–128 visible ASCII characters.

---

## 4. Conventions

### Pagination

All list endpoints use cursor pagination.

| Param    | Type          | Default | Notes                           |
| -------- | ------------- | ------- | ------------------------------- |
| `limit`  | integer 1–100 | 25      | Page size                       |
| `cursor` | string        | —       | Opaque cursor from `nextCursor` |

Response envelope:

```json
{ "items": [], "nextCursor": null }
```

`nextCursor` is `null` on the last page. Cursors are opaque.

### Money and rounding

- Fields end in `Egp` and are strings, e.g. `"250.00"`.
- Scale is exactly 2. Alpine `DECIMAL(14,2)`.
- Rounding is half-up, applied once at quote creation. Hold, settlement, refund and audit reuse the rounded total (FR-16).

### Dates and business day

- Instants: `2026-12-04T18:07:55Z`.
- Business dates: `2026-12-04` interpreted in `Africa/Cairo`.
- Daily limits, promotion windows, batch cut-off and reconciliation use the Cairo day.

### Concurrency

Mutations that change payment or refund state use compare-and-set on `(paymentRef, expectedStateVersion)`. A lost race returns `409` with `STATE_CONFLICT`; the client re-reads and retries.

### Headers

| Header                          | Direction | Purpose                             |
| ------------------------------- | --------- | ----------------------------------- |
| `Authorization: Bearer <token>` | request   | Access token                        |
| `X-Step-Up-Token`               | request   | Step-up proof for sensitive actions |
| `Idempotency-Key`               | request   | Replay protection                   |
| `X-Request-Id`                  | both      | Correlation; echoed in the response |
| `Retry-After`                   | response  | Seconds to wait on `429`/`503`      |
| `Location`                      | response  | Canonical URL of a created resource |

---

## 5. Error catalog (RFC 7807)

All errors use:

```json
{
  "type": "https://api.paylink.eg/problems/payment-limit-exceeded",
  "title": "Payment limit exceeded",
  "status": 422,
  "code": "PAYMENT_LIMIT_EXCEEDED",
  "detail": "Daily allowance of 5000.00 EGP would be exceeded.",
  "instance": "/api/v1/payments",
  "requestId": "b1e6…",
  "errors": [{ "field": "amountEgp", "reason": "above single-payment cap" }]
}
```

| Status | `code`                   | When                                                                                                      |
| ------ | ------------------------ | --------------------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`       | Malformed JSON, missing/invalid field, wrong type                                                         |
| 401    | `UNAUTHENTICATED`        | Missing, expired or revoked token                                                                         |
| 401    | `INVALID_SIGNATURE`      | Webhook signature mismatch                                                                                |
| 401    | `STALE_TIMESTAMP`        | Webhook timestamp outside skew                                                                            |
| 401    | `STEP_UP_REQUIRED`       | Sensitive action without valid step-up token                                                              |
| 403    | `FORBIDDEN`              | Role or ownership check failed                                                                            |
| 404    | `NOT_FOUND`              | Resource does not exist or is not visible to the actor                                                    |
| 409    | `IDEMPOTENCY_KEY_REUSED` | Same key, different payload hash                                                                          |
| 409    | `STATE_CONFLICT`         | Compare-and-set lost, or illegal transition                                                               |
| 409    | `DUPLICATE_RESOURCE`     | Unique field collision, e.g. biller code                                                                  |
| 422    | `PAYMENT_LIMIT_EXCEEDED` | Amount/tier daily/velocity rule rejected the payment                                                      |
| 422    | `ACCOUNT_BLOCKED`        | Account or wallet is blocked/frozen                                                                       |
| 422    | `INSUFFICIENT_FUNDS`     | Available balance below total                                                                             |
| 422    | `QUOTE_EXPIRED`          | Quote older than 5 minutes                                                                                |
| 422    | `REFUND_WINDOW_CLOSED`   | Refund deadline passed                                                                                    |
| 422    | `BILLER_DISABLED`        | Biller or service disabled                                                                                |
| 422    | `INVALID_FIELD_VALUE`    | Biller input field failed its regex/type                                                                  |
| 429    | `RATE_LIMITED`           | Gateway throttle                                                                                          |
| 500    | `INTERNAL_ERROR`         | Unexpected failure; the recorded payment state is authoritative and may still resolve asynchronously      |
| 502    | `BILLER_UNAVAILABLE`     | Biller transport failure before the request was sent; after that the payment returns `201` with `UNKNOWN` |
| 504    | `BILLER_TIMEOUT`         | Reserved for inquiry; payments return `201` with `UNKNOWN`                                                |

A payment that times out after dispatch is **not** an HTTP error. It returns `201` with `state: "UNKNOWN"` (live billers) or `state: "PENDINGBATCH"` (NetCo). Silence never releases funds (FR-13).

---

## 6. Endpoints

### 6.1 S1 — Auth & RBAC

Class diagram: [`docs/design/class/s1-auth-rbac.puml`](../design/class/s1-auth-rbac.puml)

| #   | Method | Path                      | Operation ID      | Roles                  | Auth          |
| --- | ------ | ------------------------- | ----------------- | ---------------------- | ------------- |
| 1   | POST   | `/auth/login`             | `login`           | public                 | none          |
| 2   | POST   | `/auth/otp/verify`        | `verifyOtp`       | public                 | challenge ID  |
| 3   | POST   | `/auth/token/refresh`     | `refreshToken`    | public (refresh token) | refresh token |
| 4   | POST   | `/auth/logout`            | `logout`          | any session            | bearer        |
| 5   | POST   | `/auth/step-up/challenge` | `stepUpChallenge` | any authenticated      | bearer        |
| 5a  | POST   | `/auth/step-up`           | `stepUp`          | any authenticated      | bearer + OTP  |
| 6   | GET    | `/auth/me`                | `me`              | any authenticated      | bearer        |

#### 1. `POST /auth/login`

Starts credential + OTP login. FR-29.

Request:

```json
{ "username": "ada@example.com", "password": "correct horse battery staple" }
```

`username` is the unique email Better Auth stores for the identity.

Response `202 Accepted`:

```json
{
  "challengeId": "3f0d…",
  "expiresAt": "2026-12-04T18:12:55Z",
  "purpose": "LOGIN",
  "channel": "PUSH"
}
```

Errors: `400`, `401` (bad credentials, generic message), `422` (account blocked), `429`.

Never reveals whether the username exists. Failed logins are audit logged.

#### 2. `POST /auth/otp/verify`

Verifies the OTP and issues tokens. FR-29.

Request: `{ "challengeId": "3f0d…", "otp": "123456" }`

Response `200`:

```json
{
  "accessToken": "eyJ…",
  "refreshToken": "rt_…",
  "tokenType": "Bearer",
  "expiresAt": "2026-12-04T18:22:55Z",
  "principal": {
    "actorId": "…",
    "actorType": "CUSTOMER",
    "role": null,
    "accountStatus": "ACTIVE"
  }
}
```

Errors: `400`, `401` (wrong/expired OTP), `429`. Five failures invalidate the challenge.

#### 3. `POST /auth/token/refresh`

Request: `{ "refreshToken": "rt_…" }` → `200` with a new token pair. The old refresh token is consumed.

Errors: `401`, `403` (session revoked by block, role change or logout).

#### 4. `POST /auth/logout`

No body. `204`. Revokes the current session. Idempotent.

#### 5. `POST /auth/step-up/challenge`

Starts the STEP_UP OTP challenge for one action and returns `challengeId`, `expiresAt`, `purpose: "STEP_UP"`, `channel`. OTP delivery is asynchronous. Errors: `400`, `401`, `429`.

#### 5a. `POST /auth/step-up`

Request:

```json
{ "action": "REFUND_APPROVE", "otp": "123456" }
```

Response `200`:

```json
{
  "stepUpToken": "su_…",
  "action": "REFUND_APPROVE",
  "expiresAt": "2026-12-04T18:12:55Z"
}
```

The token is bound to one action and one actor, valid for 5 minutes. Errors: `400`, `401`, `403`, `429`.

#### 6. `GET /auth/me`

Returns the principal, role, tier and account status. `200`. Errors: `401`, `403`.

---

### 6.2 S1 — Webhook Ingress

Class diagram: [`docs/design/class/s1-webhook-ingress.puml`](../design/class/s1-webhook-ingress.puml)

| #   | Method | Path                 | Operation ID              | Roles    | Auth           |
| --- | ------ | -------------------- | ------------------------- | -------- | -------------- |
| 7   | POST   | `/webhooks/topupnet` | `receiveTopUpNetCallback` | TopUpNet | HMAC signature |

#### 7. `POST /webhooks/topupnet`

The only inbound biller callback. FR-14, FR-30.

Headers:

| Header                 | Required | Notes                                                   |
| ---------------------- | -------- | ------------------------------------------------------- |
| `X-TopUpNet-Signature` | yes      | Hex HMAC-SHA256 over `<timestamp>.<nonce>.<raw body>`   |
| `X-TopUpNet-Nonce`     | yes      | Unique per delivery; reuse with a new event id is `401` |
| `X-TopUpNet-Timestamp` | yes      | Unix seconds or ISO-8601 UTC; skew limited to ±300 s    |
| `Content-Type`         | yes      | `application/json`                                      |

Body (verbatim raw bytes are what is signed):

```json
{
  "eventId": "tun_evt_8891",
  "paymentRef": "PL-2026-000123",
  "status": "SUCCESS",
  "billerReference": "TUN-7712",
  "amountEgp": "250.00",
  "occurredAt": "2026-12-04T18:00:00Z"
}
```

Response `200`:

```json
{ "accepted": true, "eventId": "tun_evt_8891", "duplicate": false }
```

- `200` means durable intake only, never financial completion.
- The unique `(biller_id, event_id)` row and its outbox event commit before the response.
- A duplicate of the same event id returns `200` with `duplicate: true` and no second effect.
- A reused nonce carrying a different event id is a replay and returns `401`; the first delivery stands.
- `eventId` in the acknowledgement is the biller's event id, echoed.
- Out-of-order callbacks are stored, then applied only if the transition is legal; otherwise they become a reconciliation discrepancy.
- Invalid signature → `401 INVALID_SIGNATURE`. Stale timestamp → `401 STALE_TIMESTAMP`. Reused nonce → `401` (no intake).
- The endpoint never returns `5xx` for a valid, already-stored event.

---

### 6.3 S2 — Accounts & Wallet

Class diagram: [`docs/design/class/s2-accounts-wallet.puml`](../design/class/s2-accounts-wallet.puml)

| #   | Method | Path                                   | Operation ID       | Roles                 | Step-up | Idem |
| --- | ------ | -------------------------------------- | ------------------ | --------------------- | ------- | ---- |
| 8   | POST   | `/customers`                           | `registerCustomer` | public                | —       | —    |
| 8a  | GET    | `/customers`                           | `searchCustomers`  | ADMIN, SUPPORT, AGENT | —       | —    |
| 9   | POST   | `/customers/{customerId}/verification` | `upgradeTier`      | SUPPORT               | req     | opt  |
| 10  | GET    | `/wallets/{walletId}`                  | `getWalletBalance` | owner, SUPPORT        | —       | —    |
| 10a | GET    | `/wallets`                             | `listWallets`      | ADMIN, SUPPORT, AGENT | —       | —    |
| 11  | GET    | `/wallets/{walletId}/transactions`     | `getWalletHistory` | owner, SUPPORT        | —       | —    |
| 12  | POST   | `/wallets/{walletId}/top-ups`          | `topUpWallet`      | owner CUSTOMER, AGENT | —       | req  |
| 13  | POST   | `/accounts/{accountId}/block`          | `blockAccount`     | SUPPORT               | req     | req  |
| 14  | POST   | `/accounts/{accountId}/unblock`        | `unblockAccount`   | SUPPORT               | req     | req  |

#### 8. `POST /customers`

FR-1. Public registration.

```json
{
  "phone": "01012345678",
  "password": "correct-horse-battery",
  "fullName": "Nour Adel",
  "nationalId": "29001011234567"
}
```

`201` with `customerId`, `verificationTier: "BASIC"`, `accountStatus: "ACTIVE"`, `createdAt`. `Location: /api/v1/customers/{customerId}`.

The national ID is hashed, never stored or returned in clear. The password is owned by S1's identity store and never stored in `s2_account`. Errors: `400`, `409` (phone already registered), `422`.

#### 8a. `GET /customers`

FR-1, FR-20. Picker lookup for support, admin and agents. Query: `q`, `verificationTier`, `accountStatus`, `limit`, `cursor`.

`q` matches a phone prefix or a full-name substring. An `AGENT` must send `q` with at least 3 characters. Response items expose `customerId`, `fullName`, `phoneMasked`, `verificationTier`, `accountStatus`. The national ID hash and the raw phone are never returned. Ordered by `createdAt DESC, customerId DESC`; `nextCursor` is opaque and scoped to this endpoint. Errors: `400`, `401`, `403`.

#### 9. `POST /customers/{customerId}/verification`

FR-2. Support KYC approval raising the tier; requires step-up 2FA (US-02).

```json
{ "nationalId": "29001011234567", "evidence": "kyc-case-2026-0042" }
```

`200` with the updated customer. Errors: `400`, `403`, `404`, `409` (already VERIFIED). Writes an audit record.

#### 10. `GET /wallets/{walletId}`

FR-3, FR-5.

```json
{
  "walletId": "…",
  "walletType": "CUSTOMER_WALLET",
  "currency": "EGP",
  "status": "ACTIVE",
  "availableEgp": "1480.00",
  "heldEgp": "250.00",
  "sourcePosition": "91823",
  "rebuiltAt": "2026-12-04T18:00:00Z"
}
```

Balances are derived from ledger lines; the projection is a rebuildable cache. Errors: `401`, `403`, `404`.

#### 10a. `GET /wallets`

FR-3, FR-5. Picker lookup. Query: `customerId`, `agentId`, `walletType`, `status`, `limit`, `cursor`.

An `AGENT` must send `customerId` and sees `CUSTOMER_WALLET` rows only. Items expose `walletId`, `walletType`, `currency`, `status`, `customerId`, `agentId`, `ownerLabel`. Ordered by `createdAt DESC, walletId DESC`. Errors: `400`, `401`, `403`.

#### 11. `GET /wallets/{walletId}/transactions`

FR-3.

Query: `from`, `to`, `type` (`LedgerTransactionType`), `limit`, `cursor`.

```json
{
  "items": [
    {
      "ledgerLineId": "…",
      "transactionType": "HOLD",
      "direction": "DEBIT",
      "effect": "HOLD",
      "amountEgp": "250.00",
      "paymentRef": "PL-2026-000123",
      "occurredAt": "2026-12-04T17:59:00Z"
    }
  ],
  "nextCursor": null
}
```

#### 12. `POST /wallets/{walletId}/top-ups`

FR-4. Card for customers, agent cash for agents.

```json
{
  "source": "CARD",
  "amountEgp": "500.00",
  "card": { "token": "tok_…", "last4": "4242" }
}
```

Agent cash uses `"source": "AGENT_CASH"` and debits the agent float; the body then carries `customerId` instead of `card`.

`201`:

```json
{
  "topUpId": "…",
  "amountEgp": "500.00",
  "source": "CARD",
  "ledgerTransactionId": "…",
  "createdAt": "2026-12-04T18:01:00Z"
}
```

The source charge and the immutable double-entry top-up line commit atomically. Errors: `400`, `403`, `404`, `409`, `422` (`INSUFFICIENT_FUNDS` for agent float), `502` (card gateway).

#### 13. `POST /accounts/{accountId}/block`

FR-21. Support only, with reason and optional expiry.

```json
{
  "subjectType": "CUSTOMER",
  "reasonCode": "FRAUD_REVIEW",
  "reasonText": "Customer reported unauthorized activity.",
  "blockedUntil": "2026-12-05T18:00:00Z"
}
```

`201` with `blockId`, `active`, `blockedUntil`. Durable in PostgreSQL (`s2_account`); payment checks read the block state. Errors: `400`, `403`, `404`, `409` (already blocked), `401 STEP_UP_REQUIRED`.

#### 14. `POST /accounts/{accountId}/unblock`

FR-21.

```json
{ "reasonText": "Review completed, no fraud found." }
```

`200` with the block view, `active: false`. Idempotent. Errors: as block.

---

### 6.4 S2 — Audit Trail

Class diagram: [`docs/design/class/s2-audit-trail.puml`](../design/class/s2-audit-trail.puml)

| #   | Method | Path                       | Operation ID         | Roles            |
| --- | ------ | -------------------------- | -------------------- | ---------------- |
| 18  | GET    | `/audit-records`           | `searchAuditRecords` | SUPPORT, AUDITOR |
| 19  | GET    | `/audit-records/{auditId}` | `getAuditRecord`     | SUPPORT, AUDITOR |

#### 18. `GET /audit-records`

FR-25. Query: `actorType`, `actorId`, `action`, `entityType`, `entityId`, `paymentRef`, `from`, `to`, `limit`, `cursor`.

```json
{
  "items": [
    {
      "auditId": "…",
      "actorType": "STAFF",
      "actorLabel": "support:mona",
      "action": "REFUND_APPROVED",
      "entityType": "REFUND_REQUEST",
      "entityId": "…",
      "paymentRef": "PL-2026-000123",
      "reason": "Biller statement matches.",
      "occurredAt": "2026-12-04T18:06:00Z"
    }
  ],
  "nextCursor": null
}
```

Append-only and immutable. There is no create, update or delete endpoint: rows are written by the owning module in the same transaction as the audited effect. Read-only for support and auditors.

#### 19. `GET /audit-records/{auditId}`

`200` with one record. `404` when absent.

---

### 6.5 S3 — Payment Processing

Class diagram: [`docs/design/class/s3-payment-processing.puml`](../design/class/s3-payment-processing.puml)

| #   | Method | Path                                                 | Operation ID            | Roles                | Idem |
| --- | ------ | ---------------------------------------------------- | ----------------------- | -------------------- | ---- |
| 20  | POST   | `/billers/{billerId}/services/{serviceId}/inquiries` | `inquireBill`           | CUSTOMER, AGENT      | —    |
| 21  | POST   | `/payments`                                          | `payBill`               | CUSTOMER, AGENT      | req  |
| 22  | GET    | `/payments/{paymentRef}`                             | `getPayment`            | owner, SUPPORT       | —    |
| 23  | GET    | `/payments`                                          | `searchPayments`        | owner, SUPPORT       | —    |
| 24  | GET    | `/payments/{paymentRef}/history`                     | `getPaymentHistory`     | owner, SUPPORT       | —    |
| 15  | POST   | `/payments/{paymentRef}/refunds`                     | `requestRefund`         | owner CUSTOMER/AGENT | req  |
| 16  | POST   | `/refunds/{refundRequestId}/approve`                 | `approveRefund`         | SUPPORT              | req  |
| 17  | POST   | `/refunds/{refundRequestId}/reject`                  | `rejectRefund`          | SUPPORT              | req  |
| 25  | POST   | `/support/payments/{paymentRef}/resolution`          | `resolveUnknownPayment` | SUPPORT (step-up)    | opt  |

#### 15. `POST /payments/{paymentRef}/refunds`

FR-27. Customer or agent requests for their own payment; support decides the request, it does not create one.
S3 owns every refund route. S2 serves only the internal ledger credit step that S3 calls.

```json
{ "reason": "Biller confirmed the bill was already paid." }
```

`201`:

```json
{
  "refundRequestId": "…",
  "paymentRef": "PL-2026-000123",
  "status": "REQUESTED",
  "priorState": "COMPLETED",
  "refundDeadline": "2027-01-03T18:00:00Z",
  "requestedAt": "2026-12-04T18:05:00Z"
}
```

- Allowed while `now <= refundDeadline` and no request is open. A rejected request may be resubmitted inside the window.
- If the payment is `FAILED` and the hold was already released, the response explains that there is nothing to refund and creates only an audit record, never a second credit. Return `200` with `status: "REJECTED"`, `reasonCode: "HOLD_ALREADY_RELEASED"` for that case; `201` for a real request.
- Errors: `403`, `404`, `409` (open request exists), `422 REFUND_WINDOW_CLOSED`.

#### 16. `POST /refunds/{refundRequestId}/approve`

FR-27. Support approval, step-up protected.

```json
{
  "reason": "Biller statement matches; principal, fee and commission reversed."
}
```

`200` with the refund view and the resulting payment state (`REFUNDED`). S3 commits the decision, state history, audit, outbox and idempotency record in its own local transaction; the reversal (principal, fee, commission) is an S2 saga step keyed by `(sagaId, step)` with a named compensation. No transaction spans S3 and S2. Errors: `401 STEP_UP_REQUIRED`, `403`, `404`, `409` (already decided), `422`.

#### 17. `POST /refunds/{refundRequestId}/reject`

Same contract. `200`, payment returns to its stored prior state, and the request is not reopened automatically. Errors as approve.

#### 25. `POST /support/payments/{paymentRef}/resolution`

FR-13, FR-26. Support only, with step-up 2FA. Resolves an `Unknown` payment with evidence:

```json
{
  "outcome": "FAILED",
  "evidence": "Biller has no record of TUN-7712; hold released."
}
```

`200` with the updated payment. The ledger is checked first: captured funds resolve to `COMPLETED`, a released hold to `FAILED`. A payment that is not `Unknown` returns `409`. The hold is never released on silence.

#### 20. `POST /billers/{billerId}/services/{serviceId}/inquiries`

FR-8, FR-16.

```json
{ "fields": [{ "fieldName": "meterNumber", "value": "ELC-88213" }] }
```

Batch-only billers (NetCo) get the amount in the request:
`{ "fields": [...], "amountEgp": "250.00" }`. Live billers ignore it and return the biller amount.

`200`:

```json
{
  "quoteId": "…",
  "billerId": "…",
  "serviceId": "…",
  "amountEgp": "250.00",
  "feeEgp": "2.50",
  "totalEgp": "252.50",
  "currency": "EGP",
  "feeRuleVersion": 4,
  "promotionId": null,
  "createdAt": "2026-12-04T18:00:00Z",
  "expiresAt": "2026-12-04T18:05:00Z"
}
```

No funds move. The quote locks the fee-rule version and promotion for 5 minutes. Errors: `400`, `404`, `422` (`BILLER_DISABLED`, `INVALID_FIELD_VALUE`), `502`, `504`.

NetCo has no real-time inquiry: the amount comes from the request, and the response is a local quote with the NetCo fee rule.

#### 21. `POST /payments`

FR-9, FR-10, FR-11, FR-12, FR-13.

```json
{
  "quoteId": "…",
  "billerFields": [{ "fieldName": "meterNumber", "value": "ELC-88213" }],
  "customerId": "…"
}
```

`customerId` is required for an agent-assisted payment and ignored for a customer acting for themselves.

`201`:

```json
{
  "paymentRef": "PL-2026-000123",
  "state": "UNKNOWN",
  "amountEgp": "250.00",
  "feeEgp": "2.50",
  "totalEgp": "252.50",
  "billerId": "…",
  "serviceId": "…",
  "createdAt": "2026-12-04T18:01:00Z",
  "refundDeadline": null,
  "nextAction": "Await re-query; funds remain held."
}
```

Possible `state` values at return: `COMPLETED`, `FAILED`, `UNKNOWN`, `PENDINGBATCH`, and `SENTTOBILLER` for a pending TopUpNet payment whose call was dispatched. `FUNDSHELD` is transient and may appear when the caller reads a payment mid-flight.

Response headers: `Location: /api/v1/payments/{paymentRef}`.

Errors: `400`, `401`, `403`, `409` (`IDEMPOTENCY_KEY_REUSED`, `STATE_CONFLICT`), `422` (`PAYMENT_LIMIT_EXCEEDED`, `ACCOUNT_BLOCKED`, `INSUFFICIENT_FUNDS`, `QUOTE_EXPIRED`, `BILLER_DISABLED`).

A dispatch timeout after the hold is not an error; it returns `201` with `state: "UNKNOWN"`. `502` is returned only when the request provably never reached the biller.

#### 22. `GET /payments/{paymentRef}`

FR-20.

```json
{
  "paymentRef": "PL-2026-000123",
  "customerId": "…",
  "agentId": null,
  "walletId": "…",
  "billerId": "…",
  "serviceId": "…",
  "amountEgp": "250.00",
  "feeEgp": "2.50",
  "totalEgp": "252.50",
  "state": "UNKNOWN",
  "stateVersion": 3,
  "rejectionReason": null,
  "createdAt": "2026-12-04T18:01:00Z",
  "updatedAt": "2026-12-04T18:01:10Z",
  "completedAt": null,
  "refundDeadline": null,
  "closed": false,
  "refundRequest": null,
  "history": [
    {
      "fromState": null,
      "toState": "INITIATED",
      "transitionEvent": "PAYMENT_ACCEPTED",
      "occurredAt": "2026-12-04T18:01:00Z"
    },
    {
      "fromState": "INITIATED",
      "toState": "FUNDSHELD",
      "transitionEvent": "CHECKS_PASSED",
      "occurredAt": "2026-12-04T18:01:03Z"
    },
    {
      "fromState": "FUNDSHELD",
      "toState": "SENTTOBILLER",
      "transitionEvent": "ADAPTER_DISPATCHED",
      "occurredAt": "2026-12-04T18:01:05Z"
    },
    {
      "fromState": "SENTTOBILLER",
      "toState": "UNKNOWN",
      "transitionEvent": "TIMEOUT",
      "occurredAt": "2026-12-04T18:01:10Z"
    }
  ]
}
```

`closed` is derived: for `Completed`, `now > refundDeadline` and no open refund; for `Failed`, once the hold release commits. It is not a stored state.

Errors: `401`, `403`, `404`.

#### 23. `GET /payments`

FR-20. Query: `paymentRef`, `customerId`, `agentId`, `billerId`, `state`, `from`, `to`, `limit`, `cursor`.

Returns the paginated `PaymentView` list. Customers and agents can only see their own scope; support can search all. Errors: `400`, `403`.

#### 24. `GET /payments/{paymentRef}/history`

FR-20, FR-11.

```json
{
  "paymentRef": "PL-2026-000123",
  "items": [
    {
      "historyId": "…",
      "fromState": null,
      "toState": "INITIATED",
      "transitionEvent": "PAYMENT_ACCEPTED",
      "expectedStateVersion": 0,
      "actorType": "CUSTOMER",
      "actorId": "…",
      "reason": null,
      "occurredAt": "2026-12-04T18:01:00Z"
    },
    {
      "historyId": "…",
      "fromState": "SENTTOBILLER",
      "toState": "UNKNOWN",
      "transitionEvent": "TIMEOUT",
      "expectedStateVersion": 2,
      "actorType": "SYSTEM",
      "actorId": "…",
      "reason": "No response within 10 s.",
      "occurredAt": "2026-12-04T18:01:10Z"
    }
  ]
}
```

Every transition is recorded with compare-and-set. Errors: `401`, `403`, `404`.

---

### 6.6 S3 — Fees & Commissions

Class diagram: [`docs/design/class/s3-fees-commissions.puml`](../design/class/s3-fees-commissions.puml)

| #   | Method | Path                              | Operation ID      | Roles          | Step-up |
| --- | ------ | --------------------------------- | ----------------- | -------------- | ------- |
| 25  | GET    | `/admin/fee-rules`                | `listFeeRules`    | ADMIN, AUDITOR | —       |
| 26  | POST   | `/admin/fee-rules`                | `createFeeRule`   | ADMIN          | req     |
| 27  | GET    | `/admin/promotions`               | `listPromotions`  | ADMIN, AUDITOR | —       |
| 28  | POST   | `/admin/promotions`               | `createPromotion` | ADMIN          | req     |
| 29  | PATCH  | `/admin/promotions/{promotionId}` | `updatePromotion` | ADMIN          | req     |

#### 25. `GET /admin/fee-rules`

FR-16, FR-24. Query: `billerId`, `effectiveAt`, `limit`, `cursor`.

```json
{
  "items": [
    {
      "feeRuleId": "…",
      "billerId": "…",
      "version": 4,
      "formulaType": "PERCENT_WITH_FLOOR",
      "flatAmountEgp": null,
      "rateBps": 150,
      "minFeeEgp": "1.00",
      "maxFeeEgp": null,
      "tierThresholdEgp": null,
      "effectiveFrom": "2026-12-01T00:00:00Z",
      "effectiveTo": null
    }
  ],
  "nextCursor": null
}
```

`rateBps` is basis points: `150` = 1.5%. Versioned history is never deleted.

#### 26. `POST /admin/fee-rules`

FR-16, FR-24. Creates a new version; earlier versions stay immutable.

```json
{
  "billerId": "…",
  "formulaType": "FLAT",
  "flatAmountEgp": "2.50",
  "rateBps": null,
  "minFeeEgp": null,
  "maxFeeEgp": null,
  "tierThresholdEgp": null,
  "effectiveFrom": "2026-12-05T00:00:00Z",
  "effectiveTo": null
}
```

`201` with the new rule and incremented `version`. Affects only quotes created after the change. Errors: `400`, `401 STEP_UP_REQUIRED`, `403`, `404`, `409`, `422`.

#### 27. `GET /admin/promotions`

FR-16, FR-24. Query: `billerId`, `status`, `limit`, `cursor`. Returns promotion views; instants are UTC ISO and the window endpoints are inclusive in `Africa/Cairo`.

#### 28. `POST /admin/promotions`

FR-16, FR-24.

```json
{
  "billerId": "…",
  "name": "December electricity waiver",
  "startsAt": "2026-12-01T00:00:00+02:00",
  "endsAt": "2026-12-31T23:59:59+02:00",
  "feeOverrideEgp": "0.00"
}
```

`201`. An active promotion makes the whole window zero fee, inclusive of both Cairo-local endpoints. A zero-fee promotion yields zero agent commission.

#### 29. `PATCH /admin/promotions/{promotionId}`

FR-24.

```json
{
  "status": "DISABLED",
  "startsAt": null,
  "endsAt": null,
  "feeOverrideEgp": null
}
```

`200`. Only fields present are changed; a `null` `startsAt`/`endsAt` means "keep the stored date" and a `null` `feeOverrideEgp` clears the override. Changes affect only later quotes. Errors: `400`, `401 STEP_UP_REQUIRED`, `403`, `404`, `409`.

---

### 6.7 S4 — Fraud Checks

Class diagram: [`docs/design/class/s4-fraud-checks.puml`](../design/class/s4-fraud-checks.puml)

| #   | Method | Path                 | Operation ID      | Roles          | Step-up |
| --- | ------ | -------------------- | ----------------- | -------------- | ------- |
| 30  | GET    | `/admin/limit-rules` | `listLimitRules`  | ADMIN, AUDITOR | —       |
| 31  | POST   | `/admin/limit-rules` | `createLimitRule` | ADMIN          | req     |

The fraud pipeline itself is internal. It runs inside `POST /payments`; there is no public “check” endpoint.

#### 30. `GET /admin/limit-rules`

FR-18, FR-24. Query: `verificationTier`, `effectiveAt`.

```json
{
  "items": [
    {
      "limitRuleId": "…",
      "verificationTier": "BASIC",
      "version": 2,
      "minPaymentEgp": "5.00",
      "maxPaymentEgp": "10000.00",
      "singlePaymentCapEgp": "10000.00",
      "dailyAllowanceEgp": "5000.00",
      "effectiveFrom": "2026-12-01T00:00:00Z",
      "effectiveTo": null
    }
  ],
  "nextCursor": null
}
```

#### 31. `POST /admin/limit-rules`

FR-18, FR-24.

```json
{
  "verificationTier": "VERIFIED",
  "minPaymentEgp": "5.00",
  "maxPaymentEgp": "10000.00",
  "singlePaymentCapEgp": "10000.00",
  "dailyAllowanceEgp": "30000.00",
  "effectiveFrom": "2026-12-05T00:00:00Z",
  "effectiveTo": null
}
```

`201` with the new version. Limits are versioned; a change affects only later quotes and later daily counters. Errors: `400`, `401 STEP_UP_REQUIRED`, `403`, `409`, `422`.

Daily counters are consumed at hold, including `FUNDSHELD`, `UNKNOWN` and `PENDINGBATCH`, and restored only by release or refund.

---

### 6.8 S5 — Biller Catalog

Class diagram: [`docs/design/class/s5-biller-catalog.puml`](../design/class/s5-biller-catalog.puml)

| #   | Method | Path                                              | Operation ID       | Roles                  |
| --- | ------ | ------------------------------------------------- | ------------------ | ---------------------- |
| 32  | GET    | `/billers`                                        | `listBillers`      | CUSTOMER, AGENT, ADMIN |
| 33  | GET    | `/billers/{billerId}/services/{serviceId}/fields` | `getServiceFields` | CUSTOMER, AGENT, ADMIN |
| 34  | POST   | `/admin/billers`                                  | `createBiller`     | ADMIN                  |
| 35  | PATCH  | `/admin/billers/{billerId}`                       | `updateBiller`     | ADMIN                  |
| 36  | POST   | `/admin/billers/{billerId}/disable`               | `disableBiller`    | ADMIN                  |

#### 32. `GET /billers`

FR-7. Optional `includeDisabled` for admins only.

```json
{
  "items": [
    {
      "billerId": "…",
      "code": "ELECTROCO",
      "name": "ElectroCo",
      "protocol": "REST_JSON",
      "enabled": true,
      "settlementCycle": "REAL_TIME",
      "services": [
        {
          "serviceId": "…",
          "code": "ELECTRICITY",
          "name": "Electricity bill",
          "enabled": true,
          "fields": []
        }
      ]
    }
  ],
  "nextCursor": null
}
```

Disabled billers are hidden from customers and agents. Cached at the gateway/edge with a short TTL; writes invalidate.

#### 33. `GET /billers/{billerId}/services/{serviceId}/fields`

FR-7. Returns the ordered input fields the inquiry needs.

```json
{
  "items": [
    {
      "fieldId": "…",
      "fieldName": "meterNumber",
      "dataType": "STRING",
      "required": true,
      "validationRegex": "^ELC-[0-9]{5}$",
      "displayOrder": 1
    }
  ]
}
```

#### 34. `POST /admin/billers`

FR-6. Creates a biller and its services in one call.

```json
{
  "code": "GASCO",
  "name": "GasCo",
  "protocol": "REST_JSON",
  "adapterKey": "gasc",
  "timeoutMs": 10000,
  "settlementCycle": "REAL_TIME",
  "services": [
    {
      "code": "GAS",
      "name": "Gas bill",
      "enabled": true,
      "fields": [
        {
          "fieldName": "meterNumber",
          "dataType": "STRING",
          "required": true,
          "validationRegex": "^GAS-[0-9]{5}$",
          "displayOrder": 1
        }
      ]
    }
  ]
}
```

`201` with the biller view. Adding GasCo touches only the catalog and a new adapter, not core payment logic (FR-15, QA4). Errors: `400`, `403`, `409` (`DUPLICATE_RESOURCE`), `422`.

#### 35. `PATCH /admin/billers/{billerId}`

FR-6. Partial update of name, `enabled` and `timeoutMs`. `200`. Errors: `400`, `403`, `404`, `409`.

#### 36. `POST /admin/billers/{billerId}/disable`

FR-6. Soft disable: no new inquiries or payments; history and settlement remain readable. `200` with `enabled: false`. Idempotent. Errors: `403`, `404`.

---

### 6.9 S5 — Biller Integration

Class diagram: [`docs/design/class/s5-biller-integration.puml`](../design/class/s5-biller-integration.puml)

No public endpoints. S5 is called over its service API by S3 Payment Orchestration and by the S1 webhook consumer. Outbound ElectroCo, AquaCo, TopUpNet and NetCo contracts are adapter details, not PayLink endpoints.

---

### 6.10 S6 — Notifications

Class diagram: [`docs/design/class/s6-notifications.puml`](../design/class/s6-notifications.puml)

| #   | Method | Path                              | Operation ID        | Roles                |
| --- | ------ | --------------------------------- | ------------------- | -------------------- |
| 37  | GET    | `/notifications`                  | `listNotifications` | owner CUSTOMER/AGENT |
| 38  | GET    | `/notifications/{notificationId}` | `getNotification`   | owner CUSTOMER/AGENT |

#### 37. `GET /notifications`

FR-22, FR-23. Query: `status`, `limit`, `cursor`.

```json
{
  "items": [
    {
      "notificationId": "…",
      "paymentRef": "PL-2026-000123",
      "channel": "SMS",
      "status": "SENT",
      "attempts": 1,
      "deliveredAt": "2026-12-04T18:01:05Z"
    }
  ],
  "nextCursor": null
}
```

Scoped to the caller. Support cannot read another user's notifications through this endpoint.

#### 38. `GET /notifications/{notificationId}`

`200` with the task and delivery attempts. `404` when absent or not owned. Errors: `401`, `403`.

---

### 6.11 S6 — Transactional Outbox

Class diagram: [`docs/design/class/s6-transactional-outbox.puml`](../design/class/s6-transactional-outbox.puml)

No public endpoints. Events are appended inside the owning transaction and relayed by an internal worker. Consumers deduplicate by event ID.

---

### 6.12 S7 — Reconciliation Engine

Class diagram: [`docs/design/class/s7-reconciliation-engine.puml`](../design/class/s7-reconciliation-engine.puml)

| #   | Method | Path                              | Operation ID                      | Roles            |
| --- | ------ | --------------------------------- | --------------------------------- | ---------------- |
| 39  | GET    | `/reconciliation/reports`         | `listReconciliationReports`       | SUPPORT, AUDITOR |
| 40  | GET    | `/reconciliation/reports/{runId}` | `getReconciliationReport`         | SUPPORT, AUDITOR |
| 41  | GET    | `/reconciliation/discrepancies`   | `listReconciliationDiscrepancies` | SUPPORT, AUDITOR |

Settlement import and comparison are scheduled internally. There is no endpoint to upload a settlement file; files arrive from billers.

#### 39. `GET /reconciliation/reports`

FR-26. Query: `businessDate`, `billerId`, `status`, `limit`, `cursor`.

```json
{
  "items": [
    {
      "runId": "…",
      "runNo": 14,
      "billerId": "…",
      "businessDate": "2026-12-03",
      "status": "COMPLETED",
      "settlementTotalEgp": "184230.50",
      "discrepancyCount": 2,
      "generatedAt": "2026-12-04T02:00:00Z"
    }
  ],
  "nextCursor": null,
  "total": 1
}
```

`total` is the number of runs matching the filters before the cursor is applied. It is computed with the same filters as the page and may change between requests under concurrent writes. S7 cursors are scoped to this endpoint and expire after 24 hours.

#### 40. `GET /reconciliation/reports/{runId}`

`200` with the run, settlement record summary and discrepancies. `404` when absent.

#### 41. `GET /reconciliation/discrepancies`

FR-26. Query: `runId`, `status`, `type`, `paymentRef`, `limit`, `cursor`.

```json
{
  "items": [
    {
      "discrepancyId": "…",
      "paymentRef": "PL-2026-000123",
      "discrepancyType": "STALE_SUCCESS",
      "status": "OPEN",
      "detectedAt": "2026-12-04T02:00:00Z"
    }
  ],
  "nextCursor": null,
  "total": 1
}
```

`total` is the number of discrepancies matching the filters before the cursor is applied. It is computed with the same filters as the page and may change between requests under concurrent writes. `paymentRef` is `null` when the discrepancy has no matching PayLink payment reference. S7 cursors are scoped to this endpoint and expire after 24 hours.

Types: `MISSING`, `AMOUNT_MISMATCH`, `STATUS_MISMATCH`, `STALE_SUCCESS`, `LATE_CAPTURE`. A stale success after a released Failed payment always becomes a discrepancy, never a settlement. This endpoint is read-only; resolution is recorded by support through the audit trail.

---

### 6.13 S7 — Admin Analytics

Class diagram: [`docs/design/class/s7-admin-analytics.puml`](../design/class/s7-admin-analytics.puml)

| #   | Method | Path                            | Operation ID     | Roles          |
| --- | ------ | ------------------------------- | ---------------- | -------------- |
| 42  | GET    | `/admin/analytics/daily-totals` | `getDailyTotals` | ADMIN, AUDITOR |

#### 42. `GET /admin/analytics/daily-totals`

FR-28. Query: `date` (required, Cairo business day), `billerId` (optional).

```json
{
  "businessDate": "2026-12-03",
  "billerId": null,
  "asOf": "2026-12-03T18:00:05.000Z",
  "lagSeconds": 5,
  "paymentCount": 1240,
  "paymentAmountEgp": "184230.50",
  "feeEgp": "3102.75",
  "commissionEgp": "1241.10",
  "failureCount": 37,
  "failureAmountEgp": "5120.00"
}
```

Read-only aggregate. `asOf` is the newest projection write time for the selected records and `lagSeconds` is that projection's ingestion delay; both are `null` on an empty day. Payment metrics come from `COMPLETED` projection snapshots and failure metrics from `FAILED`/`REJECTED` ones. Errors: `400` (bad date), `403`.

---

## 7. Endpoint → module → FR traceability

| Module                   | Diagram                         | Endpoints       | FRs                                            |
| ------------------------ | ------------------------------- | --------------- | ---------------------------------------------- |
| S1 Auth & RBAC           | `s1-auth-rbac.puml`             | 1–6             | FR-29                                          |
| S1 Webhook Ingress       | `s1-webhook-ingress.puml`       | 7               | FR-14, FR-30                                   |
| S2 Accounts & Wallet     | `s2-accounts-wallet.puml`       | 8–14            | FR-1..FR-5, FR-12, FR-21, FR-25, FR-31         |
| S2 Audit Trail           | `s2-audit-trail.puml`           | 18–19           | FR-25                                          |
| S3 Payment Processing    | `s3-payment-processing.puml`    | 15–17, 20–24    | FR-8..FR-13, FR-16, FR-20, FR-24, FR-27, FR-31 |
| S3 Fees & Commissions    | `s3-fees-commissions.puml`      | 25–29           | FR-16, FR-17, FR-24                            |
| S3 Unknown Resolver      | `s3-unknown-resolver.puml`      | none (internal) | FR-13                                          |
| S4 Fraud Checks          | `s4-fraud-checks.puml`          | 30–31           | FR-18, FR-19, FR-24                            |
| S5 Biller Catalog        | `s5-biller-catalog.puml`        | 32–36           | FR-6, FR-7, FR-15                              |
| S5 Biller Integration    | `s5-biller-integration.puml`    | none (internal) | FR-14, FR-15                                   |
| S6 Notifications         | `s6-notifications.puml`         | 37–38           | FR-22, FR-23                                   |
| S6 Transactional Outbox  | `s6-transactional-outbox.puml`  | none (internal) | FR-22, FR-31                                   |
| S7 Reconciliation Engine | `s7-reconciliation-engine.puml` | 39–41           | FR-26                                          |
| S7 Admin Analytics       | `s7-admin-analytics.puml`       | 42              | FR-28                                          |

Each module runs in exactly one deployable app. The app owns the module's
controllers and connects with its own database schema:

| Endpoints    | Deployable app             | Nest controller                                        | Database schema   | Public |
| ------------ | -------------------------- | ------------------------------------------------------ | ----------------- | ------ |
| 1–7          | `s1-access-security`       | `AuthRbacController`, `WebhookIngressController`       | `s1_access`       | yes    |
| 8–14, 18–19  | `s2-account-ledger`        | `AccountsWalletController`, `AuditController`          | `s2_account`      | via S1 |
| 15–17, 20–29 | `s3-payment-orchestration` | `PaymentsController`, `FeesCommissionsController`      | `s3_payment`      | via S1 |
| 30–31        | `s4-fraud-risk`            | `FraudCheckController`                                 | `s4_fraud`        | via S1 |
| 32–36        | `s5-biller-integration`    | `BillerCatalogController`                              | `s5_biller`       | via S1 |
| 37–38        | `s6-notification`          | `NotificationController`                               | `s6_notification` | via S1 |
| 39–42        | `s7-reconciliation`        | `ReconciliationController`, `AdminAnalyticsController` | `s7_recon`        | via S1 |

S1 is the only public entry point. S2–S7 are reachable only inside the container
network. Until the business logic exists, every endpoint above returns
`501 application/problem+json`; `test/unit/route-contract.spec.ts` asserts that
all 46 routes exist and map to the expected service.

Internal-only operations, never exposed through the gateway:

- Unknown Resolver `scheduleRequery()` / `runDue()`
- Outbox relay `publishPending()`
- Notification retry worker
- Settlement import scheduler
- Ledger post/hold/settle/release
- Refund credit `POST /internal/refunds/{refundRequestId}/credit` (S2, called by S3 refund recovery)
- Biller webhook secret `GET /internal/billers/{code}/webhook-secret` (S5, called by S1 to verify callbacks)
- Biller callback intake `POST /internal/billers/{code}/callbacks` (S5, called by S1 after signature verification; stores `biller_event` and its outbox row in one transaction)
- Biller adapter outbound calls

---

## 8. Payment state reference

Values are exact and match `docs/design/state.puml` and
`backend/apps/s3-payment-orchestration/prisma/schema.prisma`:

`INITIATED`, `FUNDSHELD`, `SENTTOBILLER`, `UNKNOWN`, `PENDINGBATCH`, `COMPLETED`, `FAILED`, `REFUNDREQUESTED`, `REFUNDED`, `REJECTED`.

Events: `PAYMENT_ACCEPTED`, `CHECKS_PASSED`, `CHECKS_FAILED`, `ADAPTER_DISPATCHED`, `SUCCESS_CONFIRMED`, `EXPLICIT_REFUSAL`, `TIMEOUT`, `NETCO_ENQUEUED`, `REQUERY_DUE`, `RESULT_SUCCESS`, `RESULT_FAILURE`, `NO_RESULT_BY_T2`, `REFUND_REQUESTED`, `REFUND_APPROVED`, `REFUND_REJECTED`, `DISPATCH_ABORTED`.

`closed` is derived, never stored: `state IN (COMPLETED, FAILED)` and `now > refundDeadline` and no open refund request.

---

## 9. Machine-readable contract

`docs/api/openapi.yaml` mirrors this document:

- one `operationId` per endpoint above,
- exact enums from the per-service `backend/apps/<service>/prisma/schema.prisma`,
- `x-module`, `x-service` and `x-fr` on every operation,
- `bearerAuth`, reusable headers and schemas.

When this document and the OpenAPI file disagree, fix both in the same change.
