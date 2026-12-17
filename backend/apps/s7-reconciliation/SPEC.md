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
- Invariants: Read-only. `businessDate` is a strict `YYYY-MM-DD` calendar day, `billerId`
  a UUID and `status` a `ReconciliationRunStatus`; filters combine with AND. `limit`
  defaults to 25 and is bounded 1..100. Ordering is deterministic:
  `startedAt DESC, runId DESC`. `cursor` is opaque, scoped to this endpoint and
  expires 24 hours after issue; an invalid or expired cursor is `400`. The
  cursor is a positional hint: scope and expiry are integrity checks, not a
  security boundary. `total` uses the same filters as the page and is counted
  separately, so it may change between requests under concurrent writes. Items
  expose only the `ReconciliationReport` contract fields. `startedAt` is
  immutable after creation, so an update cannot move a run between pages; status
  changes can still move a run into or out of a filtered page because keyset
  pagination has no snapshot isolation.
- Side effects / transaction: None. One page read and one count read.
- Idempotency: Read-only; repeating the request returns the same page.
- Example:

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
        "generatedAt": "2026-12-04T02:00:00.000Z",
        "completedAt": "2026-12-04T02:00:00.000Z"
      }
    ],
    "nextCursor": null,
    "total": 1
  }
  ```

## S7-RECON-02 - getReconciliationReport

- Route: `GET /reconciliation/reports/{runId}`
- Module: Reconciliation Engine
- FRs: FR-26
- Auth: bearer (global security)
- Request: none
- Parameters: path:runId
- Success: `200` - Reconciliation report.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: `runId` must be a UUID (`400` otherwise). An absent run is `404`. The
  report carries run metadata, the settlement record summary and every discrepancy
  of the run, OPEN and RESOLVED, ordered `detectedAt ASC, discrepancyId ASC`.
  `paymentRef` is nullable when the discrepancy has no matching PayLink payment
  reference. `generatedAt` is `completedAt` when present, else `startedAt`;
  `discrepancyCount` is the number of returned discrepancies.
- Side effects / transaction: None. One run read and one discrepancy read.
- Idempotency: Read-only.
- Example:

  ```json
  {
    "runId": "…",
    "runNo": 14,
    "billerId": "…",
    "businessDate": "2026-12-03",
    "status": "COMPLETED",
    "settlementTotalEgp": "184230.50",
    "discrepancyCount": 1,
    "generatedAt": "2026-12-04T02:00:00.000Z",
    "completedAt": "2026-12-04T02:00:00.000Z",
    "settlementRecord": {
      "fileName": "netco-2026-12-03.csv",
      "totalEgp": "184230.50",
      "importedAt": "2026-12-04T01:00:00.000Z",
      "status": "PROCESSED"
    },
    "discrepancies": []
  }
  ```

## S7-RECON-03 - listReconciliationDiscrepancies

- Route: `GET /reconciliation/discrepancies`
- Module: Reconciliation Engine
- FRs: FR-26
- Auth: bearer (global security)
- Request: none
- Parameters: query:runId, query:status, query:type, query:paymentRef, query:limit, query:cursor
- Success: `200` - Paginated discrepancies.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: Read-only. `runId` is a UUID, `status`/`type` are enum values and
  `paymentRef` an exact string; filters combine with AND. Ordering is deterministic:
  `detectedAt DESC, discrepancyId DESC`. `cursor` is opaque, scoped to this
  endpoint and expires 24 hours after issue; an invalid or expired cursor is
  `400`. The cursor is a positional hint, not a security boundary. `total` uses
  the same filters as the page and is counted separately, so it may change
  between requests under concurrent writes. `detectedAt` is immutable after
  creation; status changes can
  still move a discrepancy into or out of a filtered page because keyset
  pagination has no snapshot isolation.
- Side effects / transaction: None. One page read and one count read.
- Idempotency: Read-only.
- Example:

  ```json
  {
    "items": [
      {
        "discrepancyId": "…",
        "runId": "…",
        "paymentRef": "PL-2026-000123",
        "discrepancyType": "STALE_SUCCESS",
        "status": "OPEN",
        "detectedAt": "2026-12-04T02:00:00.000Z",
        "resolvedByStaffId": null,
        "resolutionNotes": null
      }
    ],
    "nextCursor": null,
    "total": 1
  }
  ```

## S7-ANALYTICS-01 - getDailyTotals

- Route: `GET /admin/analytics/daily-totals`
- Module: Admin Analytics
- FRs: FR-28
- Auth: bearer (global security)
- Request: none
- Parameters: query:date, query:billerId
- Success: `200` - Daily totals.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: `date` is required and a strict `YYYY-MM-DD`; it names one Cairo
  operating day (`Africa/Cairo`) and is converted to a half-open UTC range from
  Cairo midnight to the next Cairo midnight, independent of the server timezone.
  `billerId` is an optional UUID filter. Only `recon_projection` rows with
  `aggregateType = PaymentAnalytics` and `eventType = payment.analytics.recorded`
  are analytics aggregates; ordinary payment events are never parsed as buckets.
  Each aggregate id contributes its newest snapshot only, so repeated records for
  one payment cannot double count. Payload biller ids are canonical lowercase
  UUIDs and the projection consumer normalizes them before storing. A snapshot
  must carry `billerId`, a supported
  `state`, a non-negative integer `paymentCount` and two-place EGP strings for
  `paymentAmountEgp`, `feeEgp` and `commissionEgp`; malformed values are rejected,
  never coerced. Payment metrics (`paymentCount`, `paymentAmountEgp`, `feeEgp`,
  `commissionEgp`) come only from `COMPLETED` snapshots; failure metrics
  (`failureCount`, `failureAmountEgp`) come only from `FAILED` and `REJECTED`
  ones. All other states are excluded. Money is an exact two-place EGP string; an
  empty day returns zeros. `asOf` is the newest projection write time and
  `lagSeconds` its ingestion delay; both are null on an empty day. The producer
  of these snapshots is a separate follow-up: until it exists, the endpoint
  reports zeros with a null watermark.
- Side effects / transaction: None. One projection read.
- Idempotency: Read-only.
- Example:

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

## Internal reconciliation pipeline

Not an HTTP endpoint. The scheduler reconciles the previous Cairo business day.

- Settlement import: `SettlementFileImporter.importFile` verifies the SHA-256 checksum, parses through the biller format adapter, and persists `settlement_record` plus `settlement_line` rows. The record is `IMPORTED` first and `PROCESSED` after the lines commit; a retry resumes from an `IMPORTED` record. Reusing a file name with different content is `409`.
- Biller formats: the canonical CSV adapter is the internal test format. ElectroCo, AquaCo, TopUpNet and NetCo adapters are not configured until real settlement samples exist.
- Payment snapshots: only `recon_projection` rows with `aggregateType = PaymentSnapshot` and `eventType = payment.snapshot.recorded` are read; the newest `(asOf, projectionId)` per payment wins. The payload carries `paymentRef`, `state`, two-place `amountEgp` and `feeEgp`, and an optional `billerReference`. S7 never reads S3 or S2 tables.
- Run: one run per settlement record (unique `settlementRecordId`). `reconcile` returns the existing run on retry. A run moves `RUNNING` to `COMPLETED` or `FAILED`. Discrepancies are inserted with `skipDuplicates` on `(paymentRef, discrepancyType, runId)`.
- Run audit: `RECONCILIATION_RUN_STARTED`, `..._COMPLETED` and `..._FAILED` are SYSTEM audit rows written in the same local transaction as the run state, with 7-year retention. A retried finish writes no second row.
- Classification: `MISSING`, `STALE_SUCCESS`, `LATE_CAPTURE`, `AMOUNT_MISMATCH`, `STATUS_MISMATCH` per `DiscrepancyClassifier` rules. A stale success after a released Failed payment is never settled.
- No balance mutation and no money movement.
- Scheduler: every minute, disabled when `EVENTS_CONSUMER_ENABLED=false`, reconciles pending records for the previous Cairo day; one failing record is logged and does not stop the rest.

## Trust boundary

S1 is the only public edge and owns authentication and role authorization for
all four routes (`AuthorizationGuard` plus `ROUTE_POLICY`): `SUPPORT`/`AUDITOR`
for reconciliation reads and `ADMIN`/`AUDITOR` for daily totals. S1 strips any
client-supplied `x-actor-*` headers and forwards only the verified principal.
S7 trusts that actor context but performs no authentication itself, so the
service must stay on the internal network: Compose publishes no host port for
S7 (`expose` only). Direct access to the S7 port would bypass the gateway and is
never a supported deployment.

## Traceability

| SPEC id         | FR    | operationId                     | Test file                                                 | Status      |
| --------------- | ----- | ------------------------------- | --------------------------------------------------------- | ----------- |
| S7-RECON-01     | FR-26 | listReconciliationReports       | backend/test/unit/s7-reconciliation-reports.spec.ts       | implemented |
| S7-RECON-02     | FR-26 | getReconciliationReport         | backend/test/unit/s7-reconciliation-report-detail.spec.ts | implemented |
| S7-RECON-03     | FR-26 | listReconciliationDiscrepancies | backend/test/unit/s7-reconciliation-discrepancies.spec.ts | implemented |
| S7-ANALYTICS-01 | FR-28 | getDailyTotals                  | backend/test/unit/s7-daily-totals.spec.ts                 | implemented |
