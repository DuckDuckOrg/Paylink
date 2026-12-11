# SPEC - S7 Reconciliation

Behavioral contract for `s7-reconciliation`. Tests cite SPEC ids; a test that never failed is not evidence.

Sources: `docs/api/openapi.yaml`, `docs/api/api-endpoints.md`, `docs/requirements.md`,
`docs/design/class/*.puml`.

Rules:

- One section per endpoint. Fill every `TBD` in the implementing issue before writing tests.
- Code and SPEC disagree: fix one deliberately. A SPEC change is reviewed, not a test edit.
- Status is `stub` until the route stops returning 501, then `implemented` with a test file.

## S7-RECON-01 - listReconciliationReports

- Route: `GET /reconciliation/reports`
- Module: Reconciliation Engine
- FRs: FR-26
- Auth: bearer (global security)
- Request: none
- Parameters: query:businessDate, query:billerId, query:status, query:limit, query:cursor
- Success: `200` - Paginated reconciliation runs.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S7-RECON-02 - getReconciliationReport

- Route: `GET /reconciliation/reports/{runId}`
- Module: Reconciliation Engine
- FRs: FR-26
- Auth: bearer (global security)
- Request: none
- Parameters: path:runId
- Success: `200` - Reconciliation report.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S7-RECON-03 - listReconciliationDiscrepancies

- Route: `GET /reconciliation/discrepancies`
- Module: Reconciliation Engine
- FRs: FR-26
- Auth: bearer (global security)
- Request: none
- Parameters: query:runId, query:status, query:type, query:paymentRef, query:limit, query:cursor
- Success: `200` - Paginated discrepancies.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S7-ANALYTICS-01 - getDailyTotals

- Route: `GET /admin/analytics/daily-totals`
- Module: Admin Analytics
- FRs: FR-28
- Auth: bearer (global security)
- Request: none
- Parameters: query:date, query:billerId
- Success: `200` - Daily totals.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## Traceability

| SPEC id         | FR    | operationId                     | Test file | Status |
| --------------- | ----- | ------------------------------- | --------- | ------ |
| S7-RECON-01     | FR-26 | listReconciliationReports       | -         | stub   |
| S7-RECON-02     | FR-26 | getReconciliationReport         | -         | stub   |
| S7-RECON-03     | FR-26 | listReconciliationDiscrepancies | -         | stub   |
| S7-ANALYTICS-01 | FR-28 | getDailyTotals                  | -         | stub   |
