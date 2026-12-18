# PayLink API Usage - Correct Order

Companion to [`openapi.yaml`](openapi.yaml) and [`api-endpoints.md`](api-endpoints.md).
This page shows the order calls must happen in for each flow, and why. The
end-to-end test that follows the payment order over real HTTP is
`backend/test/e2e/api-usage-flow.spec.ts`.

## Conventions

- Base URL: `/api/v1`, through the S1 gateway.
- Auth: `Authorization: Bearer <accessToken>` on every route except login/OTP.
- Actor headers are set by the gateway: `X-Actor-Id`, `X-Actor-Type`,
  `X-Actor-Roles`, `X-Session-Id`.
- Retried writes reuse the same `Idempotency-Key` **and** the same body.
- Money is a two-decimal string (`"102.50"`), never a JSON number.

## 1. Authentication

1. `POST /auth/login` `{ username, password }` -> `202` with `challengeId`. No token yet.
2. OTP is delivered asynchronously (S6). Do not poll the login route.
3. `POST /auth/otp/verify` `{ challengeId, otp }` -> token pair. Store `accessToken`.
4. `POST /auth/token/refresh` before expiry; refresh tokens are single-use.
5. `POST /auth/logout` at the end.

Sensitive writes also need step-up:

1. `POST /auth/step-up/challenge` `{ action }`.
2. `POST /auth/step-up` `{ action, otp }` -> short-lived token.
3. Send it as `X-Step-Up-Token` on the protected write (refund decision,
   block/unblock, fee/limit changes).

`GET /auth/me` is safe at any point after step 3.

### First user

Register through S2; the real provisioning adapter creates the Better Auth
identity in S1:

```bash
curl -sS -X POST http://localhost:3000/api/v1/customers \
  -H 'content-type: application/json' \
  -d '{"phone":"01412509748","password":"password123","fullName":"Test User","nationalId":"92416976567001"}'
```

The login identity is the phone-derived email: `01412509748@paylink.local`.
S2 needs `S1_URL` (or the platform service URL) and the shared
`INTERNAL_SERVICE_TOKEN` for this call.

In development the login `202` response includes `devOtp` when
`AUTH_DEV_OTP_ECHO` is on (the default when `NODE_ENV=development`), so Postman
can verify the OTP without a phone. Production never echoes it; the OTP is
delivered by SMS/push. Otherwise read the last delivered OTP from S1's outbox
payload:

```sql
select payload from s1_access.outbox_event
where event_type = 'auth.otp.requested'
order by occurred_at desc limit 1;
```

The `otp` field is in that JSON. It is valid for 5 minutes and 5 attempts.

The React client (`frontend/`) shows only the login page until a token and
principal exist. After login it shows the pages allowed for the actor:
customers and agents get wallet/billers/pay/payments/notifications; staff get
payments/notifications, and admins also get the admin page. A `401` clears the
stored session and returns to login.

## 2. Wallet

1. `GET /wallets/{walletId}` -> available and held balance.
2. `POST /wallets/{walletId}/top-ups` with `Idempotency-Key` -> `201`.
3. `GET /wallets/{walletId}/transactions?from=&to=&type=` -> ledger history.

Top-up before any payment: the pay path holds funds and fails with
`INSUFFICIENT_FUNDS` if the available balance is too low.

## 3. Bill payment (the main demo path)

1. `GET /billers` -> `billerId` and `serviceId`.
2. `GET /billers/{billerId}/services/{serviceId}/fields` -> required field names.
3. `POST /billers/{billerId}/services/{serviceId}/inquiries`
   `{ fields, amountEgp? }` -> quote (`quoteId`, `amountEgp`, `feeEgp`, `totalEgp`,
   `expiresAt`). `amountEgp` is required only for batch-only billers (NetCo).
4. `POST /payments` with `Idempotency-Key`:
   `{ quoteId, billerFields, customerId? }` -> payment view.
   - `customerId` is required only when an agent pays for a customer.
   - The same key replays the stored result; a different body is `409`.
5. `GET /payments/{paymentRef}` -> detail.
6. `GET /payments/{paymentRef}/history` -> chronological transitions.

Ordering rules: the quote must exist before pay, it expires after five minutes,
and it is consumed exactly once. A payment result of `UNKNOWN` keeps the hold;
`FAILED` releases it. Both are final HTTP 201 responses, not errors.

Search: `GET /payments?state=&customerId=&agentId=&billerId=&from=&to=`; customers
and agents are scoped to their own rows, staff see all.

## 4. Refund of a completed payment

1. `POST /payments/{paymentRef}/refunds` with `Idempotency-Key` and
   `{ reason }` -> `201` with `refundRequestId`, payment moves to
   `REFUNDREQUESTED`. A `FAILED` payment returns `200` with nothing to refund.
2. Support: `POST /refunds/{refundRequestId}/approve` or `.../reject` with
   step-up and `Idempotency-Key`.
   - Approve: S2 credits the wallet (principal + fee, commission reversed),
     then S3 marks the payment `REFUNDED`.
   - Reject: payment returns to `COMPLETED`; no ledger movement.
3. If S2 is unavailable after approval, the refund stays `REQUESTED` and the
   recovery worker retries the same idempotent credit; the API returns `503`,
   not a false success.

## 5. Unknown payment resolution

1. A timeout leaves the payment `UNKNOWN` and the hold active.
2. The re-query worker calls the biller at 1/5/15 minutes (`queryStatus`).
   - Success settles the hold and resolves `COMPLETED`.
   - Refusal releases the hold and resolves `FAILED`.
   - Exhausted attempts are escalated; money stays held.
3. Support can resolve manually with evidence:
   `POST /support/payments/{paymentRef}/resolution`
   `{ outcome: COMPLETED|FAILED, evidence }`.
   Never resolve `COMPLETED` when the hold was already released (`409`).

## 6. Notifications

`GET /notifications` and `GET /notifications/{notificationId}` after the payment
result event. Delivery is asynchronous: payment success never waits for SMS.
A failed SMS is retried three times and then marked `UNDELIVERED`.

## 7. Admin and reconciliation

1. `GET/POST /admin/fee-rules`, `GET/POST /admin/promotions`,
   `PATCH /admin/promotions/{promotionId}`.
2. `GET/POST /admin/limit-rules`.
3. `GET/POST /admin/billers`, `PATCH /admin/billers/{billerId}`,
   `POST /admin/billers/{billerId}/disable`.
4. `GET /reconciliation/reports`, `GET /reconciliation/reports/{runId}`,
   `GET /reconciliation/discrepancies`, `GET /admin/analytics/daily-totals`.

Config changes take effect on the next request; no redeploy.

## 8. Webhooks (external -> PayLink)

`POST /webhooks/topupnet` is public but signed: HMAC-SHA256 over
`timestamp.nonce.rawBody`. The biller sends it asynchronously after
`POST /api/topups`; a duplicate `eventId` returns success without a second
effect. Never call this route from the browser.
