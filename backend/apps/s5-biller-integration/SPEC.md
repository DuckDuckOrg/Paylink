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
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S5-CATALOG-04 - updateBiller

- Route: `PATCH /admin/billers/{billerId}`
- Module: Biller Catalog
- FRs: FR-6, FR-25
- Auth: bearer (global security)
- Request: UpdateBillerRequest (application/json)
- Parameters: path:billerId
- Success: `200` - Biller updated.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S5-CATALOG-05 - disableBiller

- Route: `POST /admin/billers/{billerId}/disable`
- Module: Biller Catalog
- FRs: FR-6, FR-25
- Auth: bearer (global security)
- Request: none
- Parameters: path:billerId
- Success: `200` - Biller disabled. Idempotent.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## Traceability

| SPEC id       | FR                 | operationId      | Test file                                                                                                                    | Status      |
| ------------- | ------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------- |
| S5-CATALOG-01 | FR-7               | listBillers      | backend/test/unit/s5-biller-catalog.service.spec.ts     | implemented |
| S5-CATALOG-02 | FR-7               | getServiceFields | backend/test/unit/s5-biller-catalog.service.spec.ts     | implemented |
| S5-CATALOG-03 | FR-6, FR-15, FR-25 | createBiller     | -                                                                                                                            | stub        |
| S5-CATALOG-04 | FR-6, FR-25        | updateBiller     | -                                                                                                                            | stub        |
| S5-CATALOG-05 | FR-6, FR-25        | disableBiller    | -                                                                                                                            | stub        |
