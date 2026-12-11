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
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S4-FRAUD-02 - createLimitRule

- Route: `POST /admin/limit-rules`
- Module: Fraud Checks
- FRs: FR-18, FR-24, FR-25
- Auth: bearer (global security)
- Request: CreateLimitRuleRequest (application/json)
- Parameters: header:X-Step-Up-Token, header:Idempotency-Key
- Success: `201` - Limit rule version created.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `409` Conflict; `422` UnprocessableEntity
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## Traceability

| SPEC id     | FR                  | operationId     | Test file | Status |
| ----------- | ------------------- | --------------- | --------- | ------ |
| S4-FRAUD-01 | FR-18, FR-24        | listLimitRules  | -         | stub   |
| S4-FRAUD-02 | FR-18, FR-24, FR-25 | createLimitRule | -         | stub   |
