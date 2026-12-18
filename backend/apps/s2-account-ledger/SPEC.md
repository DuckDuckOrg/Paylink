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
- Invariants: caller owns the wallet (CUSTOMER by `customer_id`, AGENT by `agent_id`) or is SUPPORT; wallet existence is checked before ownership (404 vs 403); money is returned as two-place decimal strings; available and held come from `wallet_balance_projection`, which is a rebuildable cache over immutable ledger lines and active holds.
- Side effects / transaction: read-only. If the projection row is missing it is rebuilt from ledger lines (principal credits minus debits) and active `fund_hold` rows, then saved.
- Idempotency: safe GET; no financial effect.
- Example: `GET /api/v1/wallets/{walletId}` returns `{"walletId":"...","walletType":"CUSTOMER_WALLET","currency":"EGP","status":"ACTIVE","availableEgp":"1480.00","heldEgp":"250.00","sourcePosition":"91823","rebuiltAt":"2026-12-04T18:00:00.000Z"}`.

## S2-WALLET-04 - getWalletHistory

- Route: `GET /wallets/{walletId}/transactions`
- Module: Accounts & Wallet
- FRs: FR-3
- Auth: bearer (global security)
- Request: none
- Parameters: path:walletId, query:from, query:to, query:type, query:limit, query:cursor
- Success: `200` - Paginated ledger lines.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: same ownership rule as S2-WALLET-03; items are the wallet ledger account's lines, newest first by `occurred_at` then `line_id`; `from`/`to` filter `occurred_at`, `type` filters the transaction type, `from > to` is 400; cursor is opaque base64url of `(occurred_at, line_id)` and an invalid cursor is 400; limit is 1..100 (default 25).
- Side effects / transaction: read-only.
- Idempotency: safe GET; the cursor is stable for an unchanged ledger.
- Example: `{"items":[{"ledgerLineId":"...","transactionType":"HOLD","direction":"DEBIT","effect":"HOLD","amountEgp":"250.00","paymentRef":"PL-2026-000123","occurredAt":"2026-12-04T17:59:00.000Z"}],"nextCursor":null}`.

## S2-WALLET-05 - topUpWallet

- Route: `POST /wallets/{walletId}/top-ups`
- Module: Accounts & Wallet
- FRs: FR-4, FR-10
- Auth: bearer (global security)
- Request: TopUpRequest (application/json)
- Parameters: path:walletId, header:Idempotency-Key
- Success: `201` - Top-up posted.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict; `422` UnprocessableEntity; `502` BadGateway
- Invariants: `Idempotency-Key` is required; actor is CUSTOMER or AGENT from the trusted gateway headers; `amountEgp` is a positive two-place decimal string; CARD requires `card` and forbids `customerId`, AGENT_CASH requires `customerId` and forbids `card`; CARD is for the customer owning the wallet, AGENT_CASH is for an agent and the target wallet must belong to `customerId`; the agent float wallet and ledger account must already exist; card token is never stored or audited (last4 only); no hold/settle/release or refund-credit logic is involved.
- Side effects / transaction: CARD follows `Tx C-A -> external gateway -> Tx C-B`. Tx C-A claims the idempotency row and prechecks wallet/owner state. The gateway call runs with no DB transaction and always uses the same deterministic `chargeKey` for the key. Tx C-B locks idempotency, wallet, ledger account and projection, then atomically writes the TOPUP `ledger_transaction` plus two balanced `ledger_line` rows, the `top_up` row, the projection update, audit and outbox, and completes the idempotency row with the 201 view. Definitive DECLINED uses short Tx C-D: lock/recheck idempotency, store the 422 snapshot and complete, with no financial write. AGENT_CASH is one local transaction: claim, lock the agent float and target wallet, check float funds and account states, post the same double-entry records (debit agent float, credit customer wallet), update both projections, audit, outbox and idempotency completion together.
- State rules: FROZEN wallet or BLOCKED owner before the charge is `422 ACCOUNT_BLOCKED` and the card is not charged. After an AUTHORIZED capture, a BLOCKED owner is still credited and the audit records it; a FROZEN wallet is not auto-credited, the idempotency row stays `IN_FLIGHT`, and exactly one audit+outbox notice is written. Recovery is by retrying the same key and payload after unfreeze (the gateway returns the authorized status); operations may also replay it. No background worker is added.
- Idempotency: scoped by `(actorType, actorId, endpoint, key)` with a 7-year `retention_until`. Same key and payload replays the stored status/snapshot without a second charge or credit; same key with a different payload is `409` and never reaches the gateway. `UNKNOWN`, `PENDING` and non-terminal `NOT_FOUND` are inconclusive: `502`, no credit, claim kept `IN_FLIGHT`. `NOT_FOUND` is reissued only outside a DB transaction, only with the same `chargeKey`, and only because the gateway contract declares it terminal; a stored 201 is never overwritten. Autonomous reissue without the card token is impossible: a client retry must supply the original token, which the gateway binds to the key.
- Example: `POST /api/v1/wallets/{walletId}/top-ups` with `Idempotency-Key` and `{"source":"CARD","amountEgp":"500.00","card":{"token":"tok_...","last4":"4242"}}` returns 201 `{"topUpId":"...","amountEgp":"500.00","source":"CARD","ledgerTransactionId":"...","createdAt":"..."}`.

## S2-WALLET-06 - blockAccount

- Route: `POST /accounts/{accountId}/block`
- Module: Accounts & Wallet
- FRs: FR-21, FR-25
- Auth: bearer (global security)
- Request: BlockAccountRequest (application/json)
- Parameters: path:accountId, header:X-Step-Up-Token, header:Idempotency-Key
- Success: `201` - Account blocked.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: SUPPORT actor only, from trusted gateway headers; `subjectType` is CUSTOMER or AGENT and the account must exist; step-up action `ACCOUNT_BLOCK` is verified before the handler; `Idempotency-Key` is required; account status becomes BLOCKED in the same local transaction as the block row and audit record. Session revocation is a cross-service follow-up, not part of this slice.
- Side effects / transaction: one S2 local transaction: claim the scoped idempotency row, create AccountBlock + AuditRecord (`ACCOUNT_BLOCK`) and set the customer/agent status BLOCKED, then complete the idempotency row with the 201 view. There is no external call.
- Idempotency: scoped by `(STAFF actor, endpoint, key)` for 7 years. Same key and payload replays the stored view; same key with a different payload is 409; an already-active block on a first attempt is 409 (no CONFLICT row stored).
- Example: `POST /api/v1/accounts/{accountId}/block` with `X-Step-Up-Token`, `Idempotency-Key` and `{"subjectType":"CUSTOMER","reasonCode":"FRAUD_REVIEW","reasonText":"Customer reported unauthorized activity.","blockedUntil":"2026-12-05T18:00:00Z"}` returns 201 `{"blockId":"...","active":true,"blockedUntil":"2026-12-05T18:00:00.000Z"}`.

## S2-WALLET-07 - unblockAccount

- Route: `POST /accounts/{accountId}/unblock`
- Module: Accounts & Wallet
- FRs: FR-21, FR-25
- Auth: bearer (global security)
- Request: UnblockAccountRequest (application/json)
- Parameters: path:accountId, header:X-Step-Up-Token, header:Idempotency-Key
- Success: `200` - Account unblocked.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound; `409` Conflict
- Invariants: SUPPORT actor only, from trusted gateway headers; step-up action `ACCOUNT_UNBLOCK` is verified; `Idempotency-Key` required; the account id is resolved to CUSTOMER then AGENT; 404 when the account or its block history is absent; with no active block the last block is returned inactive (idempotent).
- Side effects / transaction: one S2 local transaction: claim idempotency, deactivate the active AccountBlock, write AuditRecord (`ACCOUNT_UNBLOCK`), restore owner status ACTIVE only when no active block remains, complete idempotency with the 200 view.
- Idempotency: same scoped key rules as S2-WALLET-06. A repeated unblock after success replays the stored view.
- Example: `POST /api/v1/accounts/{accountId}/unblock` with `X-Step-Up-Token`, `Idempotency-Key` and `{"reasonText":"Review completed, no fraud found."}` returns 200 `{"blockId":"...","active":false,"blockedUntil":null}`.

## S2-WALLET-08 - searchCustomers

- Route: `GET /customers`
- Module: Accounts & Wallet
- FRs: FR-1, FR-20
- Auth: bearer (global security); S1 forwards `x-actor-id`, `x-actor-type`, `x-actor-roles`
- Request: none
- Parameters: query:q, query:verificationTier, query:accountStatus, query:limit, query:cursor
- Success: `200` - Paginated customer summaries `{ items, nextCursor }`.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: ADMIN, SUPPORT or AGENT only (re-checked in S2). `q` matches a phone prefix or a case-insensitive full-name substring. An AGENT must send `q` with at least 3 characters. Items expose exactly `customerId`, `fullName`, `phoneMasked`, `verificationTier`, `accountStatus`; the national ID hash and raw phone are never returned. Ordered `createdAt DESC, customerId DESC`; `limit` 1..100 (default 25); cursor is opaque base64url of `(createdAt, customerId)`, scoped to this endpoint, and an invalid cursor is 400.
- Side effects / transaction: read-only. No row is written and no audit record is produced.
- Idempotency: safe GET; no `Idempotency-Key`.
- Example: `GET /api/v1/customers?q=0101&limit=25` returns `{"items":[{"customerId":"...","fullName":"Nour Adel","phoneMasked":"010****5678","verificationTier":"BASIC","accountStatus":"ACTIVE"}],"nextCursor":null}`.

## S2-WALLET-09 - listWallets

- Route: `GET /wallets`
- Module: Accounts & Wallet
- FRs: FR-3, FR-5
- Auth: bearer (global security)
- Request: none
- Parameters: query:customerId, query:agentId, query:walletType, query:status, query:limit, query:cursor
- Success: `200` - Paginated wallet summaries `{ items, nextCursor }`.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: ADMIN, SUPPORT or AGENT only (re-checked in S2). An AGENT must send `customerId` and is forced to `CUSTOMER_WALLET`; another agent's float is never listed. Items expose `walletId`, `walletType`, `currency`, `status`, `customerId`, `agentId`, `ownerLabel`. Ordered `createdAt DESC, walletId DESC`; cursor is opaque base64url of `(createdAt, walletId)` scoped to this endpoint.
- Side effects / transaction: read-only. No balance projection is read or rebuilt.
- Idempotency: safe GET; no key.
- Example: `GET /api/v1/wallets?customerId=...` returns `{"items":[{"walletId":"...","walletType":"CUSTOMER_WALLET","currency":"EGP","status":"ACTIVE","customerId":"...","agentId":null,"ownerLabel":"Nour Adel"}],"nextCursor":null}`.

## S2-AUDIT-01 - searchAuditRecords

- Route: `GET /audit-records`
- Module: Audit Trail
- FRs: FR-25
- Auth: bearer (global security)
- Request: none
- Parameters: query:actorType, query:actorId, query:action, query:entityType, query:entityId, query:paymentRef, query:from, query:to, query:limit, query:cursor
- Success: `200` - Paginated audit records.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden
- Invariants: SUPPORT or AUDITOR role only; read-only and append-only (no create/update/delete route); newest first by `occurred_at` then `audit_id`; `from`/`to` filter `occurred_at` and `from > to` is 400; opaque cursor is base64url of the last `auditId`; invalid cursor is 400; limit 1..100 (default 25); PII is redacted on output (Egyptian phone, 14-digit national ID, card PAN to last4, email) in reason, actor label and reference fields. Rows stay immutable; redaction is a view. At-rest rationale: audit rows are seven-year compliance evidence, kept immutable and protected by database encryption at rest plus role-gated access; no API response returns them unredacted.
- Side effects / transaction: read-only.
- Idempotency: safe GET.
- Example: `GET /api/v1/audit-records?action=ACCOUNT_BLOCK&limit=25` returns `{"items":[{"auditId":"...","actorType":"STAFF","actorLabel":"support:mona","action":"ACCOUNT_BLOCK","entityType":"AccountBlock","entityId":"...","paymentRef":null,"reason":"Customer reported unauthorized activity.","occurredAt":"2026-12-04T18:06:00.000Z"}],"nextCursor":null}`.

## S2-AUDIT-02 - getAuditRecord

- Route: `GET /audit-records/{auditId}`
- Module: Audit Trail
- FRs: FR-25
- Auth: bearer (global security)
- Request: none
- Parameters: path:auditId
- Success: `200` - Audit record.
- Errors: `400` BadRequest; `401` Unauthorized; `403` Forbidden; `404` NotFound
- Invariants: SUPPORT or AUDITOR role only; 404 when absent; same redaction as S2-AUDIT-01; immutable read-only record.
- Side effects / transaction: read-only.
- Idempotency: safe GET.
- Example: `GET /api/v1/audit-records/{auditId}` returns one redacted AuditRecord.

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

| SPEC id      | FR           | operationId        | Test file                                         | Status      |
| ------------ | ------------ | ------------------ | ------------------------------------------------- | ----------- |
| S2-WALLET-01 | FR-1         | registerCustomer   | backend/test/unit/s2-registration.spec.ts         | implemented |
| S2-WALLET-02 | FR-2         | upgradeTier        | backend/test/unit/s2-registration.spec.ts         | implemented |
| S2-WALLET-03 | FR-3, FR-5   | getWalletBalance   | backend/test/unit/s2-wallet-read.spec.ts          | implemented |
| S2-WALLET-04 | FR-3         | getWalletHistory   | backend/test/unit/s2-wallet-read.spec.ts          | implemented |
| S2-WALLET-05 | FR-4, FR-10  | topUpWallet        | backend/test/unit/s2-topup.spec.ts                | implemented |
| S2-WALLET-06 | FR-21, FR-25 | blockAccount       | backend/test/unit/s2-account-block-routes.spec.ts | implemented |
| S2-WALLET-07 | FR-21, FR-25 | unblockAccount     | backend/test/unit/s2-account-block-routes.spec.ts | implemented |
| S2-WALLET-08 | FR-1, FR-20  | searchCustomers    | backend/test/unit/s2-customer-wallet-search.spec.ts | implemented |
| S2-WALLET-09 | FR-3, FR-5   | listWallets        | backend/test/unit/s2-customer-wallet-search.spec.ts | implemented |
| S2-AUDIT-01  | FR-25        | searchAuditRecords | backend/test/unit/s2-audit-trail.spec.ts          | implemented |
| S2-AUDIT-02  | FR-25        | getAuditRecord     | backend/test/unit/s2-audit-trail.spec.ts          | implemented |
