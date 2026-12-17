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
- Success: `201` - Customer created (`CustomerView`).
- Errors: `400` BadRequest; `409` Conflict (`DUPLICATE_RESOURCE`, `IDEMPOTENCY_KEY_REUSED` from S1 provisioning conflict); `422` UnprocessableEntity; `502` BadGateway (S1 provisioning unknown/timeout)
- Invariants: `registration_attempt.normalized_phone` is the only unique registration identifier; `provisioning_key_ciphertext` is never unique. S1 owns canonical auth identity and must enforce independent normalized-phone uniqueness for concurrent different-key attempts; `customerId == S1 actorId`; national ID stored only as a keyed HMAC-SHA-256 hash (never raw); password forwarded to S1 only and never persisted/logged/audited by S2; canonical payload bytes and key material never logged.
- Side effects / transaction: S1-first saga (no distributed tx). Tx R1 (S2, local): conflict-safe insert/load `registration_attempt` by normalized phone; store versioned provisioning key (`regk.v1.<kid>.<hmac>`), version, kid, encrypted key ciphertext, status `PENDING_S1`, retention. External (no DB tx): call `IdentityProvisioningPort.provision` with stored key/version/kid + payload. Tx R2 (S2, local, after S1 CREATED/REPLAYED): lock attempt row, create Customer(BASIC,ACTIVE,customerId=actorId)+Wallet(CUSTOMER_WALLET,ACTIVE)+LedgerAccount(CUSTOMER_WALLET)+WalletBalanceProjection(0.00/0.00)+AuditRecord+OutboxEvent, mark attempt `S2_COMMITTED` with `s1_actor_id`; commit atomically.
- State machine: `PENDING_S1` -> `S2_COMMITTED` on S1 CREATED/REPLAYED plus Tx R2; `PENDING_S1` -> `FAILED_FINAL` only on definitive S1 no-provision; timeout, network failure and ambiguous 5xx keep `PENDING_S1`. No `S1_CONFIRMED` state is persisted. An attempt is never deleted while S1 may have provisioned an identity.
- Key material: provisioning keys are encrypted with AES-256-GCM using a fresh 96-bit nonce per operation. The HMAC secret is versioned by `kid` and rotation-safe because retries decrypt the stored ciphertext instead of recomputing. Encryption keys form an ordered keyring (`S2_REGISTRATION_KEY_ENCRYPTION_SECRETS`, current first); decryption tries each retained key, and old keys are kept until every `registration_attempt` row is past its retention date (`S2_REGISTRATION_KEY_ENCRYPTION_SECRET` covers a single key).
- Recovery: after S1 confirms but before Tx R2 commits, a retry decrypts the stored key, replays it to S1, receives the same actor id and runs Tx R2 from persisted state. After Tx R2 commits, a same-payload retry replays through S1 and returns the committed `CustomerView` without new rows. A different payload returns the S1 conflict as `409`.
- Idempotency: no public Idempotency-Key. Natural key is normalized phone (S2 unique) plus S1 provisioning key replay. Same canonical payload retry reuses stored encrypted provisioning key (rotation-safe, no recompute); S1 returns same actorId (REPLAYED) and Tx R2 completes/reuses S2 row. S1 timeout/unknown => 502/503, no S2 customer commit, attempt remains `PENDING_S1`. Definitive S1 no-provision => attempt `FAILED_FINAL`, mapped error. Different canonical payload for same phone => S1 same-key/different-payload 409.
- Example: `POST /api/v1/customers` with `{"phone":"01012345678","password":"correct-horse-battery","fullName":"Nour Adel","nationalId":"29001011234567"}` returns 201 `CustomerView`.

## S2-WALLET-02 - upgradeTier

- Route: `POST /customers/{customerId}/verification`
- Module: Accounts & Wallet
- FRs: FR-2
- Auth: bearer, SUPPORT + step-up 2FA (US-02)
- Request: UpgradeTierRequest (application/json)
- Parameters: path:customerId, header:X-Step-Up-Token
- Success: `200` - Tier updated (`CustomerView`).
- Errors: `400` BadRequest; `401` Unauthorized/STEP_UP_REQUIRED; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: SUPPORT actor only, identified by the S1 gateway `x-actor-id` header and never by the request body; valid step-up for action `CUSTOMER_VERIFY` required; customer exists; upgrade is monotonic BASIC->VERIFIED; verification evidence is globally single-use by `evidence_hash` unique record; store evidence hash/reference only (no raw evidence/PII). `rowVersion`/CAS alone is not used as evidence dedupe.
- Side effects / transaction: one S2 local tx: lock customer row (`FOR UPDATE`), reject missing customer (404), if already VERIFIED return current view idempotently (no mutation), insert `verification_evidence_use`(evidence_hash, customer_id, audit_id) - unique conflict => 409, update customer `verificationTier=VERIFIED` + rowVersion, append AuditRecord (actor/reason/evidence hash ref, retention 7y), append OutboxEvent `CustomerTierUpgraded`; commit.
- Idempotency: no public Idempotency-Key. Step-up token is single-use (S1). Monotonic transition + row lock prevents races. Repeating for already-VERIFIED customer returns 200 current CustomerView. Same evidence hash reused => 409.
- Example: `POST /api/v1/customers/{customerId}/verification` with `X-Step-Up-Token` and `{"nationalId":"29001011234567","evidence":"KYC-REF-2026-001"}` returns 200 `CustomerView` with `verificationTier:"VERIFIED"`.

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

## S2-ROLE-01 - immutable staff role assignment

- Route: none. Internal repository contract; no HTTP endpoint is added by F4.
- Module: Accounts & Wallet (`StaffRoleRepository`)
- FRs: FR-29
- Auth: not applicable. Callers must already be authenticated by S1; the application role only executes the definer function.
- Request: `changeRole(staffId, newRole, changedByStaffId, actorLabel, reason)`.
- Parameters: none
- Success: one append-only `staff_role_change` row, one `ROLE_CHANGED` audit row and the `staff_user.role` projection committed together in `s2_account`.
- Errors: staff not found; unchanged role; direct `UPDATE` or `DELETE` of `staff_user.role`; any `UPDATE` or `DELETE` of `staff_role_change`.
- Invariants: S2 owns authorization roles; `s1_access.user.role` is the authentication session snapshot and is never a second writable role source. `role` is immutable in application code: the current value is a projection maintained only by `s2_account.apply_staff_role_change`. History records previous/new role, who, when, why and the audit id. The application role has no `UPDATE(role)` or `DELETE` grant and is not a member of the writer role; the writer only acts as the definer function's owner.
- Side effects / transaction: one local S2 transaction at `READ COMMITTED`: call `s2_account.apply_staff_role_change` as the application role, lock the staff row, insert audit, insert append-only history, update the projection, commit. No event is emitted or consumed and there is no cross-service compensation because no service boundary is crossed.
- Idempotency: not a public endpoint. A repeated identical change is rejected as unchanged rather than appending a duplicate history row; unique audit linkage prevents two histories for one audit id.
- Retention: role history and `ROLE_CHANGED` audit rows are retained seven years as compliance records, never as a TTL. The append-only trigger blocks ad-hoc deletes, so archival must commit its manifest first and delete through a controlled definer path.
- Example: changing staff `s-1` from `SUPPORT` to `ADMIN` with reason `promotion approved` appends the previous/new values, writes `ROLE_CHANGED`, and makes the projection read `ADMIN`.
- Status: implemented. Tests: `backend/test/unit/s2-role-immutability.spec.ts`, `backend/test/integration/s2-role-immutability.spec.ts`.

## Traceability

| SPEC id      | FR           | operationId        | Test file                                                                                             | Status      |
| ------------ | ------------ | ------------------ | ----------------------------------------------------------------------------------------------------- | ----------- |
| S2-WALLET-01 | FR-1         | registerCustomer   | backend/test/unit/s2-registration.spec.ts                                                             | implemented |
| S2-WALLET-02 | FR-2         | upgradeTier        | backend/test/unit/s2-registration.spec.ts                                                             | implemented |
| S2-WALLET-03 | FR-3, FR-5   | getWalletBalance   | -                                                                                                     | stub        |
| S2-WALLET-04 | FR-3         | getWalletHistory   | -                                                                                                     | stub        |
| S2-WALLET-05 | FR-4, FR-10  | topUpWallet        | -                                                                                                     | stub        |
| S2-WALLET-06 | FR-21, FR-25 | blockAccount       | -                                                                                                     | stub        |
| S2-WALLET-07 | FR-21, FR-25 | unblockAccount     | -                                                                                                     | stub        |
| S2-AUDIT-01  | FR-25        | searchAuditRecords | -                                                                                                     | stub        |
| S2-AUDIT-02  | FR-25        | getAuditRecord     | -                                                                                                     | stub        |
| S2-ROLE-01   | FR-29        | -                  | backend/test/unit/s2-role-immutability.spec.ts, backend/test/integration/s2-role-immutability.spec.ts | implemented |
