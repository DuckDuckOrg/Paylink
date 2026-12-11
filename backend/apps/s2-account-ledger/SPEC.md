# SPEC - S2 Account & Ledger

Behavioral contract for `s2-account-ledger`. Tests cite SPEC ids; a test that never failed is not evidence.

Sources: `docs/api/openapi.yaml`, `docs/api/api-endpoints.md`, `docs/requirements.md`,
`docs/design/class/*.puml`.

Rules:

- One section per endpoint. Fill every `TBD` in the implementing issue before writing tests.
- Code and SPEC disagree: fix one deliberately. A SPEC change is reviewed, not a test edit.
- Status is `stub` until the route stops returning 501, then `implemented` with a test file.

## S2-WALLET-01 - registerCustomer

- Route: `POST /customers`
- Module: Accounts & Wallet
- FRs: FR-1
- Auth: public
- Request: RegisterCustomerRequest (application/json)
- Parameters: none
- Success: `201` - Customer created.
- Errors: `400` BadRequest; `409` Conflict; `422` UnprocessableEntity
- Invariants: phone is unique; the national ID is stored only as a hash; the password is forwarded to S1's identity store and never written to `s2_account`.
- Side effects / transaction: one customer row in S2; the S1 credential is a separate service step with a named compensation, never one transaction across services.
- Idempotency: unique phone; a repeated registration returns `409`.
- Example: `POST /api/v1/customers` with `{"phone":"01012345678","password":"correct-horse-battery","fullName":"Nour Adel","nationalId":"29001011234567"}`.

## S2-WALLET-02 - upgradeTier

- Route: `POST /customers/{customerId}/verification`
- Module: Accounts & Wallet
- FRs: FR-2
- Auth: bearer, SUPPORT + step-up 2FA (US-02)
- Request: UpgradeTierRequest (application/json)
- Parameters: path:customerId
- Success: `200` - Tier updated.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S2-WALLET-03 - getWalletBalance

- Route: `GET /wallets/{walletId}`
- Module: Accounts & Wallet
- FRs: FR-3, FR-5
- Auth: bearer (global security)
- Request: none
- Parameters: path:walletId
- Success: `200` - Wallet balance.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S2-WALLET-04 - getWalletHistory

- Route: `GET /wallets/{walletId}/transactions`
- Module: Accounts & Wallet
- FRs: FR-3
- Auth: bearer (global security)
- Request: none
- Parameters: path:walletId, query:from, query:to, query:type, query:limit, query:cursor
- Success: `200` - Paginated ledger lines.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S2-WALLET-05 - topUpWallet

- Route: `POST /wallets/{walletId}/top-ups`
- Module: Accounts & Wallet
- FRs: FR-4, FR-10
- Auth: bearer (global security)
- Request: TopUpRequest (application/json)
- Parameters: path:walletId, header:Idempotency-Key
- Success: `201` - Top-up posted.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict; `422` UnprocessableEntity; `502` BadGateway
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S2-WALLET-06 - blockAccount

- Route: `POST /accounts/{accountId}/block`
- Module: Accounts & Wallet
- FRs: FR-21, FR-25
- Auth: bearer (global security)
- Request: BlockAccountRequest (application/json)
- Parameters: path:accountId, header:X-Step-Up-Token, header:Idempotency-Key
- Success: `201` - Account blocked.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S2-WALLET-07 - unblockAccount

- Route: `POST /accounts/{accountId}/unblock`
- Module: Accounts & Wallet
- FRs: FR-21, FR-25
- Auth: bearer (global security)
- Request: UnblockAccountRequest (application/json)
- Parameters: path:accountId, header:X-Step-Up-Token, header:Idempotency-Key
- Success: `200` - Account unblocked.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S2-AUDIT-01 - searchAuditRecords

- Route: `GET /audit-records`
- Module: Audit Trail
- FRs: FR-25
- Auth: bearer (global security)
- Request: none
- Parameters: query:actorType, query:actorId, query:action, query:entityType, query:entityId, query:paymentRef, query:from, query:to, query:limit, query:cursor
- Success: `200` - Paginated audit records.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## S2-AUDIT-02 - getAuditRecord

- Route: `GET /audit-records/{auditId}`
- Module: Audit Trail
- FRs: FR-25
- Auth: bearer (global security)
- Request: none
- Parameters: path:auditId
- Success: `200` - Audit record.
- Errors: `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: TBD
- Side effects / transaction: TBD
- Idempotency: TBD
- Example: TBD

## Traceability

| SPEC id      | FR           | operationId        | Test file | Status |
| ------------ | ------------ | ------------------ | --------- | ------ |
| S2-WALLET-01 | FR-1         | registerCustomer   | -         | stub   |
| S2-WALLET-02 | FR-2         | upgradeTier        | -         | stub   |
| S2-WALLET-03 | FR-3, FR-5   | getWalletBalance   | -         | stub   |
| S2-WALLET-04 | FR-3         | getWalletHistory   | -         | stub   |
| S2-WALLET-05 | FR-4, FR-10  | topUpWallet        | -         | stub   |
| S2-WALLET-06 | FR-21, FR-25 | blockAccount       | -         | stub   |
| S2-WALLET-07 | FR-21, FR-25 | unblockAccount     | -         | stub   |
| S2-AUDIT-01  | FR-25        | searchAuditRecords | -         | stub   |
| S2-AUDIT-02  | FR-25        | getAuditRecord     | -         | stub   |
