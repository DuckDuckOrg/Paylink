# S1 Internal Contracts

Contracts S1 exposes to, or shares with, other services. These are not public
gateway routes and are not part of `docs/api/openapi.yaml`.

## Step-up verification (S1 to S2/S3/S4)

- Route: `POST /api/v1/internal/auth/step-up/verify` on S1. The global prefix
  applies. It is intentionally absent from the route policy and the gateway
  rejects `/api/v1/internal/*`.
- Authentication: shared header `x-internal-service-token` compared with
  `INTERNAL_SERVICE_TOKEN`. Limitation: this proves possession of one shared
  secret. It does not identify the calling service individually, and it is not
  mTLS. Per-service identity would need a new credential mechanism.
- Request body: `{ token, action, actorId, sessionId }`, all required strings.
- Success (`200`): `{ valid: true, actorId, sessionId, action }`.
- Failure: `401` for a missing or wrong service token, and for an unknown,
  expired or already consumed step-up token. `403` for an action or
  actor/session mismatch. A mismatch is rejected before consumption.
- Single use: consumption is a PostgreSQL compare-and-set on
  `consumedAt IS NULL AND expiresAt > now`. Exactly one concurrent caller wins.
- No distributed transaction: S1 consumes the step-up token before S2, S3 or S4
  performs the business operation. If that operation later fails, the token is
  not restored; the caller must request a new step-up challenge.

Status: S2, S3 and S4 call this endpoint through their own `StepUpGuard` for
the operations whose actions exist in `STEP_UP_ACTIONS`: refund approve/reject,
fee-rule create, promotion create and promotion update in S3, limit-rule create
(`LIMIT_RULE_CREATE`) in S4, and `CUSTOMER_VERIFY` on customer tier upgrade in
S2. Each guard reads the actor and session from the `x-actor-id` and
`x-session-id` headers that S1's gateway sets from the verified principal, and
the token from `X-Step-Up-Token`.

`POST /support/payments/{paymentRef}/resolution` is not enforced yet.
`StepUpAction` has no action for payment resolution, so no step-up token could
be requested for it. Required decision: add a `PAYMENT_RESOLVE` action (or an
agreed equivalent) to `STEP_UP_ACTIONS`, then guard that route. Until then its
OpenAPI entry documents the gap instead of claiming enforcement.

Downstream principal headers (`x-actor-id`, `x-actor-type`,
`x-session-id`, `x-actor-roles`) are trusted only when they come from the S1
gateway, which builds them from the verified session and strips client-supplied
values. S2, S3 and S4 must stay reachable only from the gateway/internal
network; a client that can call them directly could forge those headers.

The shared service token proves possession of one secret. It does not identify
S2, S3 or S4 individually and is not mTLS.

## OTP notification event (S1 producer, S6 consumer)

Topic: `paylink.notifications` (Kafka). Producer: S1 outbox relay.
Event type: `auth.otp.requested`.

Proposed versioned payload (v1):

```json
{
  "schemaVersion": 1,
  "eventId": "uuid",
  "eventType": "auth.otp.requested",
  "correlationId": "uuid",
  "challengeId": "uuid",
  "actorId": "uuid",
  "purpose": "LOGIN | STEP_UP",
  "action": "string | null",
  "channel": "SMS | PUSH",
  "otp": "six digits",
  "expiresAt": "ISO-8601"
}
```

- `eventId` is unique per outbox event and stable across relay retries. It is
  the Kafka `eventId` header and the consumer deduplication key. A resend is a
  new event with a new `eventId`, correlated by `challengeId`.
- Delivery is at-least-once. The relay may republish after a crash between
  broker acknowledgement and the database update. Consumers must deduplicate by
  `eventId` in their own `processed_event` table.
- Expiry: S1 never publishes an event whose `expiresAt` is in the past. Such an
  event becomes `FAILED` with `lastError = expired_before_publish`.
- Retention: after successful publication or terminal failure S1 removes the
  `otp` field from the stored payload. S6 never persists the OTP; rejected S6
  events go to a payload-free dead-letter row. The event metadata (ids, type, timestamps,
  `expiresAt`, last error) stays for operations and audit. Kafka retention is
  configured on the topic and is outside S1.
- Encryption at rest: not implemented for the short-lived OTP payload. It relies
  on database and backup encryption. Encrypting the payload would require a key
  the S6 consumer can also use, which is a cross-service key decision.

### OTP security lifecycle (decisions and limits)

- S1 outbox field-level encryption: **not implemented**. S1 would encrypt and S6
  would decrypt, so the key would be shared across services. That needs an
  agreed key owner, distribution, rotation and revocation model (KMS or secret
  store). None exists in this repository, so no ad-hoc key was invented.
- Kafka: no client-side message encryption. Transport TLS is a deployment
  concern. The OTP is plaintext in the topic until retention removes it.
- Topic retention: the OTP TTL is 300 seconds. The notifications topic is
  shared with other notification events, so a global short retention is not
  automatically safe. Required decision: either a dedicated OTP topic with
  retention near the OTP TTL, or an accepted retention window documented by the
  deployment owner.
- Access boundaries: the S1 database role that owns `s1_access`, Kafka consumers
  in the OTP group, and the S6 process memory. The OTP is never logged and is
  not persisted by S6.
- Earlier plaintext removal: redaction before broker acknowledgement would lose
  the only copy needed for a retry. Redaction after acknowledgement or terminal
  failure is the earliest safe point, and is what the relay does.
- Expired and replay: the relay never publishes an event past `expiresAt`.
  Published or terminally failed rows have `otp` removed, so replaying a row
  cannot resend an old OTP. A manual replay must never restore a redacted OTP.

Status: S6 now has a dedicated `auth.otp.requested` consumer
(`s6-notification-otp`) on the notifications topic, separate from the
payment-result consumer. It validates this v1 schema, skips expired events,
deduplicates by `eventId` through `processed_event`, and keeps the OTP in
memory only.

Delivery is **not** fully integrated. S6 has no real SMS or push provider and no
template service; `UnconfiguredNotificationGateway` fails closed. S6 also does
not persist the OTP, so retries rely on Kafka redelivery of the original event.
The event carries `actorId`, not a phone number or push token, so a real gateway
adapter still needs an agreed contact-resolution contract.

## TopUpNet callback contract (unverified)

- S1 owns callback authentication: HMAC verification happens in
  `SignatureVerifier` before anything is handed to S5.
- S5 owns durable replay protection and deduplication: `biller_event` is keyed
  by `(billerId, eventId)` and the nonce is unique; a reused nonce with a
  different event is rejected.
- The current S1 code assumes `x-topupnet-signature`, `x-topupnet-nonce` and
  `x-topupnet-timestamp` headers, HMAC-SHA256 over
  `<timestamp>.<nonce>.<rawBody>`, lowercase hex, and a 300-second timestamp
  window. These assumptions are **not verified** against provider
  documentation.
- Blocker: the repository has no TopUpNet signature specification, secret
  rotation procedure, or statement of whether a provider nonce exists. Do not
  treat the assumed algorithm or header names as the provider contract until
  that documentation is supplied.

## Outbox operations

- Observability: the relay logs `s1.outbox.stats` every 30 ticks with pending,
  processing, published and failed counts plus the oldest pending age. Stale
  recovery, terminal failures and relay tick errors are logged separately.
  There is no metrics backend in this repository.
- Metrics interface for a future exporter: `s1_outbox_pending`,
  `s1_outbox_processing`, `s1_outbox_published_total`, `s1_outbox_failed_total`
  and `s1_outbox_oldest_pending_age_seconds`, parsed from those log lines.
  Suggested alerts: any terminal failure, failed count growing, oldest pending
  age above the OTP TTL, or processing count stuck past the lease.
- External dependencies that cannot be resolved inside S1 are tracked in
  `SECURITY-DECISIONS.md`.
- Graceful shutdown: the timer stops and the current batch finishes the event in
  hand. Events already claimed but not published stay `PROCESSING` until their
  lease expires and recovery returns them to `PENDING`.
- Replay: there is no automated replay feature. A manual replay may reset a
  non-OTP `FAILED` row to `PENDING` with claim fields cleared and a fresh
  attempt budget. Never replay an OTP row whose payload was redacted or whose
  `expiresAt` has passed. Consumers deduplicate by `eventId`, so replay is
  at-least-once.
