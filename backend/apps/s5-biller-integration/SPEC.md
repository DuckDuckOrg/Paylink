# SPEC - S5 Biller Integration

Behavioral contract for `s5-biller-integration`. Tests cite SPEC ids; a test that never failed is not evidence.

Sources: `docs/api/openapi.yaml`, `docs/api/api-endpoints.md`, `docs/requirements.md`,
`docs/design/class/*.puml`.

Rules:

- One section per endpoint. Fill every `TBD` in the implementing issue before writing tests.
- Code and SPEC disagree: fix one deliberately. A SPEC change is reviewed, not a test edit.
- Status is `stub` until the route stops returning 501, then `implemented` with a test file.

## S5-CATALOG-01 - listBillers

- Route: `GET /billers`
- Module: Biller Catalog
- FRs: FR-7
- Auth: bearer (global security)
- Request: none
- Parameters: query:includeDisabled, query:limit, query:cursor
- Success: `200` - Paginated billers.
- Errors: `401` Unauthorized; `403` Forbidden
- Invariants: Disabled billers are hidden unless `includeDisabled=true`. Result is ordered deterministically by `billerId` ascending. Each biller includes its services and each service includes its input fields ordered by `displayOrder` ascending. `nextCursor` is the last returned `billerId` when another page exists, otherwise `null`. No secret fields (e.g. webhook secret) are returned.
- Side effects / transaction: Read-only. No local transaction, no outbox, no state mutation.
- Idempotency: Not applicable (safe GET).
- Example: `GET /api/v1/billers?limit=25` -> `200 { "items": [ ...billerWithServices... ], "nextCursor": null }`

## S5-CATALOG-02 - getServiceFields

- Route: `GET /billers/{billerId}/services/{serviceId}/fields`
- Module: Biller Catalog
- FRs: FR-7
- Auth: bearer (global security)
- Request: none
- Parameters: path:billerId, path:serviceId
- Success: `200` - Ordered input fields.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: Returns fields only for an existing service that belongs to the given biller. Unknown biller, unknown service, or service not owned by biller returns `404` problem+json. Fields are ordered by `displayOrder` ascending.
- Side effects / transaction: Read-only. No local transaction, no outbox, no state mutation.
- Idempotency: Not applicable (safe GET).
- Example: `GET /api/v1/billers/{billerId}/services/{serviceId}/fields` -> `200 { "items": [{ "fieldId":"...", "fieldName":"meterNumber", "dataType":"STRING", "required":true, "validationRegex":null, "displayOrder":1 }] }`

## S5-CATALOG-03 - createBiller

- Route: `POST /admin/billers`
- Module: Biller Catalog
- FRs: FR-6, FR-15, FR-25
- Auth: bearer (global security)
- Request: CreateBillerRequest (application/json)
- Parameters: header:Idempotency-Key
- Success: `201` - Biller created.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `409` Conflict; `422` UnprocessableEntity
- Invariants: Biller code must be unique (3-32 uppercase alphanumeric/underscore). Service codes must be unique per biller. Input field names must be unique per service and displayOrder must be sequential positive integers. Validation regex (if present) must be valid ECMAScript regex syntax. Response contains created biller view with nested services and input fields; no secrets (e.g. webhookSecret) are returned.
- Side effects / transaction: Single local transaction in `s5_biller`: inserts Biller, BillerServices, ServiceInputFields, AuditRecord (`ADMIN_CREATE_BILLER`), and completes IdempotencyRecord if key provided.
- Idempotency: Optional `Idempotency-Key` header. Claimed via unique insert `(STAFF, actorId, endpoint, key)`. Repeated key with identical payload replays stored response; mismatch returns `409 Conflict`.
- Example: `POST /api/v1/admin/billers` -> `201 { "billerId": "...", "code": "GASCO", "name": "GasCo", ... }`

## S5-CATALOG-04 - updateBiller

- Route: `PATCH /admin/billers/{billerId}`
- Module: Biller Catalog
- FRs: FR-6, FR-25
- Auth: bearer (global security)
- Request: UpdateBillerRequest (application/json)
- Parameters: path:billerId
- Success: `200` - Biller updated.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: Updates name, enabled status, and/or timeoutMs. Biller must exist (otherwise 404). Updating enabled status to false soft-disables the biller.
- Side effects / transaction: Single local transaction in `s5_biller`: updates Biller record and appends AuditRecord (`ADMIN_UPDATE_BILLER`).
- Idempotency: Not required.
- Example: `PATCH /api/v1/admin/billers/{billerId}` -> `200 { "billerId": "...", "name": "Updated Name", ... }`

## S5-CATALOG-05 - disableBiller

- Route: `POST /admin/billers/{billerId}/disable`
- Module: Biller Catalog
- FRs: FR-6, FR-25
- Auth: bearer (global security)
- Request: none
- Parameters: path:billerId
- Success: `200` - Biller disabled. Idempotent.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: Biller must exist (otherwise 404). Sets `enabled` to `false`. Soft disable; preserves payment history and settlement records. Subsequent calls on an already disabled biller return `200` with `enabled: false`.
- Side effects / transaction: Single local transaction in `s5_biller`: sets `enabled: false` on Biller record and appends AuditRecord (`ADMIN_DISABLE_BILLER`).
- Idempotency: Idempotent operation by nature.
- Example: `POST /api/v1/admin/billers/{billerId}/disable` -> `200 { "billerId": "...", "enabled": false, ... }`

## Traceability

| SPEC id       | FR                 | operationId      | Test file                                           | Status      |
| ------------- | ------------------ | ---------------- | --------------------------------------------------- | ----------- |
| S5-CATALOG-01 | FR-7               | listBillers      | backend/test/unit/s5-biller-catalog.service.spec.ts | implemented |
| S5-CATALOG-02 | FR-7               | getServiceFields | backend/test/unit/s5-biller-catalog.service.spec.ts | implemented |
| S5-CATALOG-03 | FR-6, FR-15, FR-25 | createBiller     | backend/test/unit/s5-biller-catalog.service.spec.ts | implemented |
| S5-CATALOG-04 | FR-6, FR-25        | updateBiller     | backend/test/unit/s5-biller-catalog.service.spec.ts | implemented |
| S5-CATALOG-05 | FR-6, FR-25        | disableBiller    | backend/test/unit/s5-biller-catalog.service.spec.ts | implemented |
