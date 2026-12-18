# SPEC - S6 Notification

Behavioral contract for `s6-notification`. Tests cite SPEC ids; a test that never failed is not evidence.

Sources: `docs/api/openapi.yaml`, `docs/api/api-endpoints.md`, `docs/requirements.md`,
`docs/design/class/*.puml`.

Rules:

- One section per endpoint. Fill every `TBD` in the implementing issue before writing tests.
- Code and SPEC disagree: fix one deliberately. A SPEC change is reviewed, not a test edit.
- Status is `stub` until the route stops returning 501, then `implemented` with a test file.

## S6-NOTIFY-01 - listNotifications

- Route: `GET /notifications`
- Module: Notifications
- FRs: FR-22, FR-23
- Auth: bearer (global security); S1 forwards `x-actor-id` and `x-actor-type`
- Request: none
- Parameters: query:status, query:limit, query:cursor
- Success: `200` - Paginated notifications: `{ "items": Notification[], "nextCursor": string | null }`.
- Errors: `400` BadRequest (invalid status, limit or cursor); `401` Unauthorized (missing or malformed actor context); `403` Forbidden (actor type is not CUSTOMER or AGENT)
- Invariants:
  - Only tasks whose `ownerId` equals the authenticated actor id are returned. Another actor's tasks are never returned.
  - Order is `(createdAt, notificationId)` descending. `nextCursor` is `null` on the last page; otherwise it is opaque.
  - `limit` defaults to 25 and accepts 1..100. `status` filters exactly one `NotificationTaskStatus`.
  - A list item exposes exactly `notificationId`, `paymentRef`, `channel`, `status`, `attempts`, `nextDueAt`, `deliveredAt`. Delivery attempts are omitted.
  - An empty result is `200` with `items: []` and `nextCursor: null`.
  - The cursor is scoped to this endpoint. It carries no owner and grants nothing: the owner filter is always applied.
- Side effects / transaction: read-only. No row is written and no audit record is produced.
- Idempotency: safe GET; `Idempotency-Key` is not used. A repeated request may see newly created tasks.
- Example:

  ```json
  {
    "items": [
      {
        "notificationId": "6f1e7f9a-3b2c-4d5e-8a91-0b2c3d4e5f60",
        "paymentRef": "PL-2026-000123",
        "channel": "SMS",
        "status": "SENT",
        "attempts": 1,
        "nextDueAt": "2026-12-04T18:01:00.000Z",
        "deliveredAt": "2026-12-04T18:01:05.000Z"
      }
    ],
    "nextCursor": null
  }
  ```

## S6-NOTIFY-02 - getNotification

- Route: `GET /notifications/{notificationId}`
- Module: Notifications
- FRs: FR-22
- Auth: bearer (global security); S1 forwards `x-actor-id` and `x-actor-type`
- Request: none
- Parameters: path:notificationId (UUID)
- Success: `200` - Notification with delivery attempts.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants:
  - The task is returned only when `ownerId` equals the authenticated actor id.
  - Absent, another owner's and malformed-UUID ids all return the same `404`. The response never distinguishes them.
  - `deliveries` is ordered by `attemptNo` ascending and exposes exactly `deliveryId`, `attemptNo`, `providerStatus`, `errorCode`, `attemptedAt`, `deliveredAt`.
  - A task with no attempt returns `deliveries: []`.
  - No OTP value, message text, recipient, raw event payload, dedup key, event key, event id or owner id is returned.
- Side effects / transaction: read-only. No row is written and no audit record is produced.
- Idempotency: safe GET; `Idempotency-Key` is not used.
- Example:

  ```json
  {
    "notificationId": "6f1e7f9a-3b2c-4d5e-8a91-0b2c3d4e5f60",
    "paymentRef": "PL-2026-000123",
    "channel": "SMS",
    "status": "SENT",
    "attempts": 1,
    "nextDueAt": "2026-12-04T18:01:00.000Z",
    "deliveredAt": "2026-12-04T18:01:05.000Z",
    "deliveries": [
      {
        "deliveryId": "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
        "attemptNo": 1,
        "providerStatus": "ACCEPTED",
        "errorCode": null,
        "attemptedAt": "2026-12-04T18:01:00.000Z",
        "deliveredAt": "2026-12-04T18:01:05.000Z"
      }
    ]
  }
  ```

### auth.otp.requested consumer

- Source: Kafka topic `paylink.notifications` (contract: S1 outbox relay).
- Consumer group: `s6-notification-otp`; separate from the payment-result consumer.
- Payload: S1 `auth.otp.requested` v1 (`schemaVersion`, `eventId`, `correlationId`, `challengeId`, `actorId`, `purpose`, `action`, `channel`, `otp`, `expiresAt`).
- Success: the OTP is rendered and handed to `NotificationGatewayPort` in memory; the task becomes `SENT` and one delivery row is written in the same transaction as the `processed_event` row.
- Deduplication: `processed_event(event_id, consumer)` plus the unique task `dedup_key` (`otp:<eventId>:<channel>`). Redelivery never sends twice for one event and channel.
- Expiry: an event whose `expiresAt` is past is recorded as `UNDELIVERED` and is never sent.
- Retry: a provider failure increments the durable attempt counter and throws so Kafka redelivers. The attempt lease (`next_due_at`) prevents two replicas sending at once. After 4 attempts the task is `UNDELIVERED`, the event is marked processed and the message is acknowledged.
- In-flight crash: the lease expires after 30 s and Kafka redelivery may retry with the same provider idempotency key (`<eventId>:<channel>`); at-least-once, not exactly-once.
- Rejected events: an unsupported version or malformed payload is written to `dead_letter_event` with consumer, topic, message key, event id and reason, then acknowledged. The table has no payload column, so an OTP is never retained there.
- OTP retention: S6 stores no OTP value; only event metadata, delivery outcomes and payload-free dead letters. The OTP exists in memory during handling and in Kafka until topic retention removes it.
- Delivery provider: none in this repository. `UnconfiguredNotificationGateway` fails closed; real delivery is not claimed.

### payment-result consumer

- Source: Kafka topic `paylink.payment-results` (contract: S3 outbox relay).
- Consumer group: `s6-notification`; separate from the OTP consumer.
- Event types: `PAYMENT_RESULT_EVENT_TYPES` from `@paylink/platform` (`payment.completed`, `payment.failed`, `payment.pending_batch`, `payment.unknown`, `payment.resolved`, `payment.refunded`). Any other event on the topic is ignored.
- Payload: `paymentRef`, `state`, `customerId` (S3 transition contract).
- Success: one `SMS` task and one `PUSH` task per event. `dedupKey` is `<eventId>:<channel>`, `eventKey` is `payment.result.<state>`, and `ownerId` is the payload `customerId`.
- Deduplication: one `processed_event(event_id, consumer)` row per channel scope (`s6-notification:sms`, `s6-notification:push`) plus the unique task `dedup_key`. Broker redelivery never creates a second task for a channel.
- Owner: the customer list filters by `ownerId`; a missing `customerId` is logged and the task is still created so delivery is not lost.
- Messages: `UNKNOWN` - sent to the biller, awaiting confirmation; `PENDINGBATCH` - submitted, final result follows; `COMPLETED` - success; `FAILED` - failure; `REFUNDED` - refunded. The later `payment.resolved` event carries the final state and sends the success or failure message.

## Traceability

| SPEC id      | FR           | operationId       | Test file                                       | Status      |
| ------------ | ------------ | ----------------- | ----------------------------------------------- | ----------- |
| S6-NOTIFY-01 | FR-22, FR-23 | listNotifications | backend/test/unit/s6-notification-query.spec.ts | implemented |
| S6-NOTIFY-02 | FR-22        | getNotification   | backend/test/unit/s6-notification-query.spec.ts | implemented |

Integration coverage for both rows: `backend/test/integration/s6-notification-query.spec.ts`.
