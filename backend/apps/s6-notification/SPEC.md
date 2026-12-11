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

## Traceability

| SPEC id      | FR           | operationId       | Test file | Status |
| ------------ | ------------ | ----------------- | --------- | ------ |
| S6-NOTIFY-01 | FR-22, FR-23 | listNotifications | -         | stub   |
| S6-NOTIFY-02 | FR-22        | getNotification   | -         | stub   |
