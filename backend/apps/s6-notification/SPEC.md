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
- Auth: bearer (global security)
- Request: none
- Parameters: query:status, query:limit, query:cursor
- Success: `200` - Paginated notifications.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S6-NOTIFY-02 - getNotification

- Route: `GET /notifications/{notificationId}`
- Module: Notifications
- FRs: FR-22
- Auth: bearer (global security)
- Request: none
- Parameters: path:notificationId
- Success: `200` - Notification with delivery attempts.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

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

## Traceability

| SPEC id      | FR           | operationId       | Test file | Status |
| ------------ | ------------ | ----------------- | --------- | ------ |
| S6-NOTIFY-01 | FR-22, FR-23 | listNotifications | -         | stub   |
| S6-NOTIFY-02 | FR-22        | getNotification   | -         | stub   |
