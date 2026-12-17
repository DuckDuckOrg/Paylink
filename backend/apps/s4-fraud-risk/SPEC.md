# SPEC - S4 Fraud & Risk

Behavioral contract for `s4-fraud-risk`. Tests cite SPEC ids; a test that never failed is not evidence.

Sources: `docs/api/openapi.yaml`, `docs/api/api-endpoints.md`, `docs/requirements.md`,
`docs/design/class/*.puml`.

Rules:

- One section per endpoint. Fill every `TBD` in the implementing issue before writing tests.
- Code and SPEC disagree: fix one deliberately. A SPEC change is reviewed, not a test edit.
- Status is `stub` until the route stops returning 501, then `implemented` with a test file.

## S4-FRAUD-01 - listLimitRules

- Route: `GET /admin/limit-rules`
- Module: Fraud Checks
- FRs: FR-18, FR-24
- Auth: bearer (global security)
- Request: none
- Parameters: query:verificationTier, query:effectiveAt, query:limit, query:cursor
- Success: `200` - Paginated limit rules.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants:
  - Read-only: no audit, idempotency or outbox row is written.
  - `verificationTier` is `BASIC` or `VERIFIED`; `limit` is an integer 1-100
    (default 25); `effectiveAt` is an ISO date-time; `cursor` is at most 512
    characters.
  - `effectiveAt` keeps rules with `effectiveFrom <= effectiveAt` and
    (`effectiveTo` is null or `effectiveTo > effectiveAt`).
  - Deterministic order: `effectiveFrom` desc, then `version` desc, then
    `limitRuleId` desc.
  - `nextCursor` is null on the last page. A cursor is opaque base64url JSON
    carrying the last row's sort key and issue time; it expires 24 hours after
    issue. A malformed or expired cursor is `400 VALIDATION_ERROR`.
  - Money fields are two-place decimal strings and dates are ISO-8601 UTC
    strings.
- Side effects / transaction: None; one read-only database query.
- Idempotency: Not applicable (safe GET).
- Example:

  ```json
  {
    "items": [
      {
        "limitRuleId": "6f1c2a5e-7a0e-4a1c-9d3f-2b4e5c6d7a8b",
        "verificationTier": "BASIC",
        "version": 2,
        "minPaymentEgp": "5.00",
        "maxPaymentEgp": "10000.00",
        "singlePaymentCapEgp": "10000.00",
        "dailyAllowanceEgp": "5000.00",
        "effectiveFrom": "2026-12-01T00:00:00.000Z",
        "effectiveTo": null,
        "createdByStaffId": "b1e6c7d8-9a0b-4c1d-8e2f-3a4b5c6d7e8f"
      }
    ],
    "nextCursor": null
  }
  ```

## S4-FRAUD-02 - createLimitRule

- Route: `POST /admin/limit-rules`
- Module: Fraud Checks
- FRs: FR-18, FR-24, FR-25
- Auth: bearer (global security)
- Request: CreateLimitRuleRequest (application/json)
- Parameters: header:X-Step-Up-Token, header:Idempotency-Key
- Success: `201` - Limit rule version created.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `409` Conflict; `422` UnprocessableEntity; `503` ServiceUnavailable (S1 step-up verifier unavailable or not configured)
- Invariants:
  - `verificationTier` is `BASIC` or `VERIFIED`. Money fields match
    `^\d{1,12}\.\d{2}$` and are exact EGP strings.
  - Bounds (FR-18, requirements 2.6): `minPaymentEgp >= 5.00`,
    `maxPaymentEgp <= 10000.00`, `minPaymentEgp <= maxPaymentEgp`,
    `singlePaymentCapEgp <= maxPaymentEgp`, `dailyAllowanceEgp > 0`, and
    `effectiveTo` is null or `> effectiveFrom`.
  - `version` is server-assigned per tier: the current maximum inside the write
    transaction plus one. The unique `(verificationTier, version)` constraint is
    the race backstop; a bounded retry recomputes it and exhaustion is
    `409 STATE_CONFLICT`. The DTO whitelist rejects a client-sent version.
  - S1's route policy requires role `ADMIN` for create (and `ADMIN` or
    `AUDITOR` for list). S4 reads the gateway-generated `x-actor-id` /
    `x-actor-type` / `x-session-id` context: create requires actor type `STAFF`
    (the principal type for admin users) and a UUID actor id; otherwise
    `403 FORBIDDEN`. `x-actor-roles` is informational and never a second role
    source.
  - A new version affects only later quotes and later daily counters.
  - Step-up: S4 verifies `LIMIT_RULE_CREATE` through S1's internal
    `POST /api/v1/internal/auth/step-up/verify` before the business write.
    S1 consumes the token in its own local transaction; S4's rule write is a
    separate local transaction. There is no distributed transaction and a
    failed S4 write does not restore the token.
  - `422` is documented but S4-1 has no documented semantic case, so none is
    invented.
- Side effects / transaction:
  - One local S4 transaction commits the limit rule, its audit record and the
    idempotency completion together.
  - An optional `Idempotency-Key` is claimed by unique insert in its own local
    transaction before the work; the claim is completed in the effect
    transaction.
  - Audit: one `audit_record` with `action = LIMIT_RULE_CREATE`, entity
    `LimitRule`, the gateway actor, the change context as reason, and
    `retentionUntil` seven years out.
  - No outbox event is produced.
- Idempotency:
  - Scope `(actorType, actorId, 'POST /admin/limit-rules', key)`; the key is
    8-128 visible ASCII characters and is bound to a SHA-256 payload hash.
  - Same key and hash: replay the stored status and body, including after the
    original committed.
  - Same key, different hash: `409 IDEMPOTENCY_KEY_REUSED`; the original result
    is never overwritten and no conflict row is stored.
  - Same key and hash while `IN_FLIGHT`: `409 STATE_CONFLICT`; a half-written
    result is never returned. A transient claim/read race is retried a bounded
    number of times and exhaustion is also `409 STATE_CONFLICT`, never a 500.
  - A failed create keeps the claim `IN_FLIGHT`, so the key is burned: the same
    key returns `409 STATE_CONFLICT` and the caller retries with a new key. The
    claim is never released automatically because a timeout can hide a
    committed effect, and releasing it could create a second rule version.
  - Retention: `idempotency_record.retention_until` is the compliance date 90
    days after the claim (hot window), not a TTL. Audit is retained seven years.
- Example:

  ```json
  {
    "verificationTier": "VERIFIED",
    "minPaymentEgp": "5.00",
    "maxPaymentEgp": "10000.00",
    "singlePaymentCapEgp": "10000.00",
    "dailyAllowanceEgp": "30000.00",
    "effectiveFrom": "2026-12-05T00:00:00.000Z",
    "effectiveTo": null
  }
  ```

  `201` returns the created `LimitRule` view with `version`, `limitRuleId` and
  `createdByStaffId` filled by the server.

## Traceability

| SPEC id     | FR                  | operationId     | Test file                                | Status      |
| ----------- | ------------------- | --------------- | ---------------------------------------- | ----------- |
| S4-FRAUD-01 | FR-18, FR-24        | listLimitRules  | backend/test/unit/s4-limit-rules.spec.ts | implemented |
| S4-FRAUD-02 | FR-18, FR-24, FR-25 | createLimitRule | backend/test/unit/s4-limit-rules.spec.ts | implemented |
