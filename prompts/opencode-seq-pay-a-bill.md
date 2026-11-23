# PayLink bill payment sequence

---

## User

context: You are designing the PayLink backend. Refer to the attached @docs/requirements.md for its business context and states inside @docs/design/state.puml for states of the payment.

task: Create a PlantUML sequence diagram describing the bill payment process from customer confirmation until the payment reaches its appropriate state.

constraints:

- Include the customer, API Gateway, Core Service, wallet/ledger, Payment Processing, and Biller Integration Hub.
- Show the main payment processing steps.
- Include biller communication and payment result handling.

output: Provide valid PlantUML source code with appropriate participants, messages, and alternative flows.

Save inside @docs/design/seq-pay-a-bill.puml

---

## Assistant

_Thinking:_

Let me look at the attached files to understand the context. The user wants a PlantUML sequence diagram for the bill payment process from customer confirmation until the payment reaches its appropriate state. Let me first check the existing files.

The attached file docs/design/seq-pay-a-bill.puml is mentioned as attached but empty? Let me read it.

Constraints:

- Include the customer, API Gateway, Core Service, wallet/ledger, Payment Processing, and Biller Integration Hub.
- Show main payment processing steps.
- Include biller communication and payment result handling.
- Provide valid PlantUML source code with appropriate participants, messages, and alternative flows.
- Save inside docs/design/seq-pay-a-bill.puml

Let me explore the repository structure first.

I'll examine the existing design files and repository structure first.

**Tool: read**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml"
}
```

Read file docs/design/seq-pay-a-bill.puml, 0 lines

**Tool: read**

**Input:**

```json
{
  "path": "docs/design/state.puml"
}
```

Read file docs/design/state.puml, lines 1-98
1: @startuml payment_state_machine
2: title State Diagram - PayLink Payment Lifecycle (Section 2.5 / FR-11)
3:
4: state "Initiated" as Initiated
5: state "FundsHeld" as FundsHeld
6: state "SentToBiller" as SentToBiller
7: state "Unknown" as Unknown
8: state "PendingBatch" as PendingBatch
9: state "Completed" as Completed
10: state "Failed" as Failed
11: state "RefundRequested" as RefundRequested
12: state "Refunded" as Refunded
13: state "Rejected" as Rejected
14:
15: [*] --> Initiated : T1 request accepted\n(durable idempotency record)
16:
17: Initiated --> FundsHeld : T2 checks pass, available >= quoted total
18: Initiated --> Rejected : T3 check/funds fail\n(no ledger line)
19:
20: FundsHeld --> SentToBiller : T4 dispatch\n(unique payment reference)
21:
22: SentToBiller --> Completed : T5 success response /\nvalid callback / status query
23: SentToBiller --> Failed : T6 explicit refusal\nrelease + RefundRecord(HOLD_RELEASE)
24: SentToBiller --> Unknown : T7 live-biller timeout (10 s)
25: SentToBiller --> PendingBatch : T8 NetCo enqueued\n(file sent at cut-off)
26:
27: Unknown --> Unknown : T9 re-query at +1/+5/+15 min\n(CAS, attempt < 3)
28: Unknown --> Completed : T10 success found\n(callback / re-query / file)
29: Unknown --> Failed : T11 refusal or no payment\nby T+1 reconciliation
30:
31: PendingBatch --> Completed : T12 result file says success
32: PendingBatch --> Failed : T13 result file says failure
33: PendingBatch --> Unknown : T14 no result by T+2\n(support escalation, funds stay held)
34:
35: Completed --> RefundRequested : T15 refund requested
36: Failed --> RefundRequested : T16 only if funds were captured
37:
38: RefundRequested --> Refunded : T17 support approves\n(reverse principal, fee, commission)
39: RefundRequested --> Completed : T18 support rejects\n(restore prior state)
40: RefundRequested --> Failed : T18 support rejects\n(restore prior state)
41:
42: Rejected --> [*]
43: Completed --> [*]
44: Failed --> [*]
45: Refunded --> [*]
46:
47: note right of Initiated
48: FR-10 / C8: scoped (actor, endpoint, key)
49: idempotency record is written atomically
50: with the payment. Redis is cache only.
51: end note
52:
53: note right of SentToBiller
54: Every transition is compare-and-set on
55: (payment_reference, expected_state).
56: A callback or batch row applies only if
57: its event ID is unconsumed AND the move
58: is legal from the current state (FR-30).
59: end note
60:
61: note left of Unknown
62: FR-13 / QA7: bounded 1/5/15 min re-queries
63: via queryStatus(reference), then T+1
64: reconciliation. A stale success after a
65: released Failed payment never settles:
66: it becomes a discrepancy (FR-26).
67: end note
68:
69: note left of PendingBatch
70: NetCo is batch-only: no real-time timeout
71: and no inquiry. Funds stay held until the
72: result file or T+2 escalation. Notify on
73: batch submit and final result (FR-22).
74: end note
75:
76: note bottom of Failed
77: FR-27: hold release is a ledger
78: reversal, not a second credit. Write
79: RefundRecord(type=HOLD_RELEASE) as an
80: audit record only. A real refund occurs
81: here only if funds were actually captured.
82: end note
83:
84: note bottom of Refunded
85: T17: support-approved reversal of
86: principal, service fee and agent
87: commission, with audit and notification.
88: end note
89:
90: note as CommitRule
91: FR-31 / C7: each accepted transition writes
92: state history, audit record and outbox event
93: in the same atomic transaction as its ledger
94: effect. Terminal states: Rejected, Completed,
95: Failed, Refunded (except explicit refund paths).
96: end note
97:
98: @enduml

**Tool: glob**

**Input:**

```json
{
  "pattern": "docs/**/*"
}
```

/home/duck/hard-disk/Development/Assignments/Paylink/docs/requirements.md
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/seq-refund-failed-payment.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/state.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/domain-class.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/use-case.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/er.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/seq-pay-a-bill.puml

---

## Assistant

_Thinking:_

Let me look at the existing seq-refund-failed-payment.puml to match the style, and check if there's any linting config.

Let me check the existing sequence diagram's style and any validation setup.

**Tool: read**

**Input:**

```json
{
  "path": "docs/design/seq-refund-failed-payment.puml"
}
```

Read file docs/design/seq-refund-failed-payment.puml, lines 1-53
1: @startuml seq_refund_failed_payment
2: title Refund of a Failed Payment - FR-27
3:
4: actor Customer
5: actor "Support Employee" as Support
6: participant "API Gateway" as GW
7: participant "Payment Processing" as PP
8: participant "Ledger" as L
9: participant "Audit Trail" as A
10: participant "Notification Worker" as N
11: database "Core Database" as DB
12:
13: == Case 1: ordinary failure - hold already released, no captured funds ==
14:
15: Customer -> GW : requestRefund(paymentRef)
16: GW -> PP : refundRequest(paymentRef)
17: PP -> DB : read payment state + ledger lines
18: DB --> PP : Failed, hold released
19: PP --> GW : "No captured charge - hold already released"
20: PP -> DB : RefundRecord(type=HOLD_RELEASE) + audit (no credit line)
21: PP -> N : informational event
22: N --> Customer : SMS + push: nothing to refund
23:
24: == Case 2: late success or reconciliation mismatch - funds were captured ==
25:
26: Customer -> GW : requestRefund(paymentRef)
27: GW -> PP : refundRequest(paymentRef)
28: PP -> DB : read payment state + ledger lines
29: DB --> PP : settlement lines exist
30: PP -> DB : CAS to RefundRequested + history + audit + outbox
31: Support -> GW : approveRefund(ref, step-up 2FA)
32: GW -> PP : approve(ref, supportActor)
33: PP -> L : reverse principal + fee + commission (double-entry)
34: L -> A : record reversal in same transaction
35: PP -> DB : state Refunded + RefundRecord + idempotency + outbox (one commit)
36: PP -> N : refund completed event
37: N --> Customer : SMS + push: refund complete
38:
39: note over PP, DB
40: FR-27: a hold release is a ledger
41: reversal plus an audit record, never a
42: second credit. A real reversal happens
43: only if funds were actually captured.
44: A stale success on a released payment
45: creates a discrepancy (FR-26), not money.
46: end note
47:
48: note right of GW
49: FR-29: support approval requires
50: step-up 2FA and default-deny RBAC.
51: end note
52:
53: @enduml

**Tool: shell**

**Input:**

```json
{
  "command": "ls -la && find . -maxdepth 2 -type f \\( -name \"package.json\" -o -name \"Makefile\" -o -name \"*.yml\" -o -name \"*.yaml\" \\) | head -50",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

total 460
drwxr-xr-x 5 duck users 4096 Nov 23 19:53 .
drwxr-xr-x 7 duck users 4096 Nov 22 12:37 ..
drwxr-xr-x 3 duck users 4096 Nov 23 19:58 docs
drwxr-xr-x 6 duck users 4096 Nov 23 20:29 .git
-rw-r--r-- 1 duck users 377484 Nov 22 12:37 PayLink Year Work Project - Student Brief.pdf
-rw-r--r-- 1 duck users 68653 Nov 22 21:55 Paylink.zip
drwxr-xr-x 3 duck users 4096 Nov 23 19:24 prompts

---

## Assistant

_Thinking:_

The file is empty, so I need to create the sequence diagram. Let me check the other diagrams to match naming/style/conventions (aliases etc.).

**Tool: read**

**Input:**

```json
{
  "path": "docs/design/use-case.puml",
  "limit": 60
}
```

Read file docs/design/use-case.puml, lines 1-60
1: @startuml use_case_diagram
2: title Use Case Diagram - PayLink Payment & Wallet System
3:
4: left to right direction
5:
6: ' ============================================================
7: ' Actors (US-01..US-31 "As a ..." roles)
8: ' Roles named together in one story use actor generalization:
9: ' first role = parent, later role(s) = specialization.
10: ' ============================================================
11: actor "Customer" as Customer
12: actor "Basic Customer" as BasicCustomer
13: actor "Verified Customer" as VerifiedCustomer
14: actor "Agent-assisted Customer" as AgentAssistedCustomer
15: Customer <|-- BasicCustomer
16: Customer <|-- VerifiedCustomer
17: Customer <|-- AgentAssistedCustomer
18:
19: actor "Retail Agent" as RetailAgent
20: actor "Admin" as Admin
21:
22: actor "Support Employee" as SupportEmployee
23: actor "Finance Operator" as FinanceOperator
24: SupportEmployee <|-- FinanceOperator
25:
26: actor "Regulator" as Regulator
27: actor "Auditor" as Auditor
28: Regulator <|-- Auditor
29:
30: actor "System Operator" as SystemOperator
31: actor "Operations Team Member" as OperationsTeam
32: actor "System Integrator" as SystemIntegrator
33: actor "Developer" as Developer
34: actor "Compliance Officer" as ComplianceOfficer
35: actor "Fraud Analyst" as FraudAnalyst
36:
37: ' External / time-triggered actors
38: actor "Simulated Card Gateway" as CardGateway
39: actor "TopUpNet (external biller)" as TopUpNet
40: actor "SMS & Push Gateway" as NotifGateway
41: actor "Settlement Files" as SettlementFiles
42: actor "Clock / Timer" as Timer
43:
44: ' ============================================================
45: ' Use cases - one per user story of docs/requirements.md
46: ' ============================================================
47: rectangle "PayLink Payment & Wallet System" {
48: usecase "US-01 Register account" as UC01
49: usecase "US-02 Upgrade verification tier" as UC02
50: usecase "US-03 View balance and history" as UC03
51: usecase "US-04 Top up wallet" as UC04
52: usecase "US-05 Ledger-backed balance changes" as UC05
53: usecase "US-06 Manage billers and services" as UC06
54: usecase "US-07 View biller catalog and input fields" as UC07
55: usecase "US-08 Bill inquiry before payment" as UC08
56: usecase "US-09 Pay bill from wallet" as UC09
57: usecase "US-10 Idempotent payment request" as UC10
58: usecase "US-11 Enforce payment lifecycle" as UC11
59: usecase "US-12 Hold funds before biller call" as UC12
60: usecase "US-13 Resolve unknown biller timeout" as UC13
[Output truncated. Continue reading with offset: 61]

**Tool: shell**

**Input:**

```json
{
  "command": "which plantuml java 2>/dev/null; find / -name \"plantuml*.jar\" 2>/dev/null | head",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

/nix/store/nb790q4mwmk63kz2z7l1g540nwlwhzja-plantuml-1.2026.9/bin/plantuml
/etc/profiles/per-user/duck/bin/java
/nix/store/nb790q4mwmk63kz2z7l1g540nwlwhzja-plantuml-1.2026.9/lib/plantuml.jar
/nix/store/pb2mq0pn2zd84105hly6nx7w9h8ngbsa-home-manager-path/lib/plantuml.jar
/nix/store/789qgrx8rk0639ww55a90liqxlhw5hbj-home-manager-path/lib/plantuml.jar
/nix/store/ilzsj1iwvqr34hbddz7wfp5hd9zb89iv-user-environment/lib/plantuml.jar
/nix/store/41f89fxihk7dpdl87a98pk528vlqgffc-home-manager-path/lib/plantuml.jar
/nix/store/3ywcw4bfmsysadvc937qfnkbcav6vyxg-user-environment/lib/plantuml.jar
/nix/store/fv099pfampvhw6ghj3q2g2p7xm93mvm4-user-environment/lib/plantuml.jar

---

## Assistant

_Thinking:_

PlantUML is available. I'll create the diagram and validate with plantuml -checkonly or by generating an SVG.

Let me design the diagram:

Participants (per constraints):

- Customer (actor)
- API Gateway (GW)
- Core Service (Core) — maybe Core API? The constraint says "Core Service". Let me use "Core Service" as participant.
- Wallet / Ledger (Ledger)
- Payment Processing (PP)
- Biller Integration Hub (Hub)
- External billers (ElectroCo/AquaCo, TopUpNet, NetCo) — Include biller communication. Could include one participant "Biller (ElectroCo / AquaCo / TopUpNet / NetCo)" or separate ones. Since need to include biller communication and payment result handling, better include external biller participants and a callback / async aspects.
- Core Database (DB) maybe needed for atomic commit and idempotency.
- Notification Worker (N) maybe; "payment result handling" — includes notifications and result handling. But constraints only require listed 6 participants, we can add more if useful. Keep not too crowded but thorough.

Key flow from customer confirmation:

1. Customer -> GW: confirmPayment(reference, quote, idempotency key)
2. GW -> Core: authorize + route (2FA/RBAC)
3. Core -> PP: pay(quote, request, idempotency key)
4. PP -> DB: check idempotency (durable record) — alt duplicate returns stored result
5. PP -> Core/DB: CAS to Initiated (T1): payment row + history + audit + outbox + idempotency (atomic commit)
6. PP -> Ledger: check funds and fraud checks via PP self or Core -> fraud; hold funds (T2) double-entry hold
7. alt checks fail -> Rejected (T3), no ledger line, notification failure
8. PP -> Hub: pay(reference, amount) (T4) after hold commit; dispatch to biller adapter with resilience guard
9. Hub -> Biller: payment request in adapter format
10. alt success immediate (ElectroCo/AquaCo): Biller --> Hub success; T5 Completed: settle hold, capture fee, commission
11. else refusal/error: T6 Failed release hold + RefundRecord(HOLD_RELEASE)
12. else timeout (live biller 10 s): T7 Unknown; schedule re-queries 1/5/15 min; later queryStatus, resolve to Completed or Failed at T+1
13. else TopUpNet async submission: Hub --> PP "Accepted (pending)"; callback via GW -> Hub -> PP; dedup by (biller,event_id); T5 Completed / T6 Failed. Note stale callback after Released is discrepancy.
14. else NetCo: T8 PendingBatch, enqueue, notify batch submitted; at cut-off file; T+1 result file -> Completed/Failed; no result by T+2 -> Unknown escalation.
15. On result: PP -> Ledger settle hold / release hold; Ledger -> Audit; PP -> DB CAS transition + history + audit + outbox + idempotency in one commit; outbox -> Notification Worker: SMS + push.
16. PP --> GW --> Customer: response status (Completed/Failed/Unknown/PendingBatch).

The diagram should be valid PlantUML with appropriate participants, messages and alternative flows. Need to be careful with PlantUML syntax: use `alt`/`else`/`end`, `opt`, `par`, `loop`, `activate`/`deactivate` maybe minimal. Notes with `note over`. Use `\n` in messages for line breaks? In existing state.puml they use `\n` in labels. PlantUML sequence diagram supports `\n` in message text. Safe.

Let me plan a fairly comprehensive but readable diagram:

```
@startuml seq_pay_a_bill
title Pay a Bill - Customer Confirmation to Terminal / Pending State (FR-9, FR-11..FR-14, FR-22, FR-31)

actor Customer
participant "API Gateway" as GW
participant "Core Service" as Core
participant "Payment Processing" as PP
participant "Wallet / Ledger" as Ledger
participant "Biller Integration Hub" as Hub
participant "Biller (ElectroCo / AquaCo / TopUpNet / NetCo)" as Biller
participant "Core Database" as DB
participant "Notification Worker" as Notify

== Confirm & accept (Initiated) ==
Customer -> GW : confirmPayment(ref, quoteId, amount, idempotencyKey)
GW -> Core : authorize(token, RBAC, 2FA) + route pay
Core -> PP : pay(request, quote, idempotencyKey)
PP -> DB : lookup (actor, endpoint, key)
alt duplicate key, same payload
  DB --> PP : stored result
  PP --> GW : original response (no new charge)
  GW --> Customer : stored status
else new key (or same key, same payload in-flight)
  DB --> PP : none / in-flight marker
  PP -> PP : lock locked fee quote (version, promo, 5-min validity)
  PP -> DB : CAS to Initiated + history + audit + outbox + idempotency (commit T1)
  ...
```

Actually maybe split checks: fraud/limit checks. We can show as self-call or note. Core Service participant could be shown doing authorization and maybe orchestration? The constraint says "Core Service" and "Payment Processing" separately, meaning Core Service is the container and Payment Processing is a module inside. Fine.

Frames with `group`? Sequence diagrams in PlantUML support `== separator ==`, `alt`, `else`, `end`, `opt`, `loop`, `par`, `break`, `critical`, `note over`. Use these.

Consider using `box` to group PayLink participants? PlantUML supports `box "PayLink Core Service" #...` ... `end box`. But might complicate; can group Logical boundary. Might be nice: `box "PayLink Backend" #E5F0FA` around participants. But ref diagram style in repo does not use box. Keep simple.

Detailed messages with state transitions referencing T1..T14 and FR numbers.

Let me draft carefully:

```
@startuml seq_pay_a_bill
title Pay a Bill - Sequence Diagram (FR-9, FR-11..FR-14, FR-22, FR-31)

actor Customer
participant "API Gateway" as GW
participant "Core Service" as Core
participant "Payment Processing" as PP
participant "Wallet / Ledger" as Ledger
database "Core Database" as DB
participant "Biller Integration Hub" as Hub
participant "Biller adapter target\n(ElectroCo / AquaCo / TopUpNet / NetCo)" as Biller
participant "Notification Worker" as Notify

== Accept payment - T1 / T2 / T3 ==

Customer -> GW : confirmPayment(reference, quoteId, idempotencyKey)
GW -> Core : verify token, 2FA/RBAC
Core -> PP : pay(request, lockedQuote)
PP -> DB : lookup idempotency (actor, endpoint, key) + payload hash

alt duplicate key, same payload
    DB --> PP : stored response
    PP --> Core : original result (no new ledger or biller call)
    Core --> GW : stored result
    GW --> Customer : original status
else key with different payload
    DB --> PP : conflict
    PP --> Core : 409 conflict reason
    Core --> GW : conflict
    GW --> Customer : error: key reuse with changed payload
else new key
    DB --> PP : none
    PP -> DB : CAS to Initiated (T1): payment + history + audit + outbox + idempotency (one commit)
    PP -> PP : fraud checks: blocked, amount/tier daily limit, velocity (6th/60s)
    PP -> Ledger : getBalances(wallet) / available >= quoted total

    alt check fails or insufficient funds
        PP -> DB : CAS Initiated -> Rejected (T3) + history + audit + outbox (commit)
        PP --> Core : rejection with reason
        Core --> GW : rejected
        GW --> Customer : rejected: reason
        Notify ... failure notification? Actually Rejected no state notification? FR-22 notifications on completion, failure, NetCo batch submission, final result, refund. Rejected not explicitly; could send failure notification. State machine says T3 rejection reason returned; audit logged; no ledger. I can include notification of rejection but maybe not necessary. Better keep: no funds moved, terminal Rejected. Might add `PP ->> DB` outbox event with failure reason and notify -> Customer. But notification spec includes Failed not Rejected. Keep simple.
    else checks pass
        PP -> Ledger : holdFunds(wallet, total, reference) - double-entry hold (T2)
        Ledger -> DB : hold lines + audit + allowance reserved (atomic commit)
        Ledger --> PP : held
        PP -> DB : CAS FundsHeld (T2) + history + audit + outbox (same commit)
        PP -> Hub : pay(reference, amount, biller, service) - after hold commit (T4)
        ...
```

Need to show T4 FundsHeld -> SentToBiller CAS before call or after dispatch? Spec T4: "Adapter dispatch | Reference generated and stored | FundsHeld -> SentToBiller | Bill call after hold commit". So `PP -> DB CAS to SentToBiller` then `PP -> Hub pay`. Then Hub calls Biller.

Then result handling branches. Need to include:

- immediate success, explicit failure/decline, live timeout -> Unknown with re-query loop, TopUpNet async callback, NetCo batch path.

Use `alt live biller (ElectroCo / AquaCo)`:

```
Hub -> Biller : submit payment in adapter format (REST/JSON or SOAP/XML), 10 s timeout
alt success response
    Biller --> Hub : success
    Hub --> PP : payment result: success
    PP -> DB : consume event id + CAS SentToBiller -> Completed (T5) ...
    PP -> Ledger : settleHold(reference): settle hold to clearing; capture fee; accrue 40% agent commission
    Ledger -> DB : double-entry lines + audit (same tx)
    ...
else explicit refusal / error
    Biller --> Hub : decline/error
    Hub --> PP : failure result
    PP -> Ledger : releaseHold(reference) - ledger reversal, RefundRecord(HOLD_RELEASE), no second credit
    PP -> DB : CAS to Failed (T6) ...
else no authoritative answer within 10 s
    Biller --x Hub : timeout / circuit breaker
    Hub --> PP : timeout
    PP -> DB : CAS to Unknown (T7) + retry state (+1/+5/+15), funds stay held
    loop at +1, +5, +15 min (CAS, attempt < 3)
        PP -> Hub : queryStatus(reference)
        Hub -> Biller : queryStatus(reference)
        Biller --> Hub : status
        Hub --> PP : status
        alt success found
            PP -> Ledger : settleHold (T10)
            PP -> DB : CAS Unknown -> Completed + history/audit/outbox/idem
        else refusal found
            PP -> Ledger : releaseHold (T11)
            PP -> DB : CAS Unknown -> Failed
        else still unknown
            PP -> DB : CAS Unknown -> Unknown: attempt+1, next due (T9)
        end
    end
    opt T+1 reconciliation still unresolved
        PP -> DB : escalate to support, funds remain held (audit) T11
    end
end
```

Hmm, this is getting deep. Nested `alt` inside `loop` inside `alt` is fine in PlantUML. But diagram might be huge. That's acceptable for the design doc given complex domain.

Then `else TopUpNet (async REST)`:

```
Hub -> Biller : submit payment (non-blocking, 10 s submission timeout)
Biller --> Hub : accepted (final result pending)
Hub --> PP : submission accepted - still SentToBiller, funds held
...
Biller -> GW : signed callback (event_id, nonce, timestamp) at later time
GW -> Hub : forward verified callback
Hub -> DB : dedup (biller, event_id) durable + CAS legal transition
alt unconsumed success + legal
   Hub --> PP : success callback
   PP -> Ledger : settleHold...
   PP -> DB : CAS SentToBiller -> Completed T5
else duplicate / stale after Failed
   Hub -> DB : ignore; record discrepancy FR-26
end
opt no callback: Unknown resolver queryStatus at 1/5/15 min -> T5/T11
```

Need to be careful about the callback path: GW -> Hub forwarding verified callback (per C-09). Webhook Ingress verifies in gateway. Fine.

Then `else NetCo (CSV batch)`:

```
PP -> DB : CAS SentToBiller -> PendingBatch (T8) + retry state T+2, funds stay held
PP -> Hub : enqueue(reference, amount)  -- actually order: T4 dispatch -> SentToBiller, then T8 NetCo enqueued -> PendingBatch. Might show PP -> Hub enqueue; Hub -> Biller: CSV file at cut-off
Hub -> Biller : add batch row; send one CSV at cut-off
Hub --> PP : batch submitted (notify)
alt result file T+1 success -> T12 Completed: settle hold
else result file T+1 failure -> T13 Failed: release hold
else no result by T+2 -> T14 Unknown + support escalation, funds stay held
end
```

Then after all branches, common result handling:

```
== Result handling & notification ==
PP -> DB : outbox event published (completed/failed/pendingBatch/batchResult)
DB --> Notify : event
Notify -> Customer : SMS + push (dedup per event, channel; ≤4 attempts)
PP --> Core : resolved / pending status
Core --> GW : status
GW --> Customer : API response: status + reference
```

But placing common result handling after the alt block can lead to inaccurate sequencing for already-returned responses (e.g. duplicate key returns early within alt). It's fine if the common tail applies to the main path, and we can make response arrows inside branches (e.g., for immediate result) then common tail for async. Simpler: use early `break` for duplicates? PlantUML supports `break` inside alt. Using `break` ends the flow in that path; that's elegant:

```
alt duplicate key, same payload
   DB --> PP : stored response
   break no new work
     PP --> GW : stored result
     GW --> Customer : original status
   end
...
```

But `break` semantics in PlantUML draws a frame "break" which may be weird with nesting. Keep simple without break; instead show common tail for the main path and note that duplicate/conflict paths return early. Hmm. Better structure: put the idempotency handling as a separate `alt` at the top with early returns, and then a main `== ... ==` section with its own flow. Using `break` within the alt branches might be valid syntax. Let me check PlantUML `break` support. Yes, PlantUML sequence supports `break` (since 2019?). It draws a box labelled "break". We can use `break return stored response` etc. That is valid. But might be less readable.

Alternative: Use `alt` with early returns arrows and then continue main path in `else new key` branch only. Then put result-handling tail inside the `else new key` branch. That avoids break. Structure:

```
== Accept ==
Customer -> GW ...
...
alt duplicate key with same payload
  ... return
else key reused with different payload
  ... conflict
else new key
  ... whole main flow with nested alt for outcomes
  == Common result handling ==
  ...
end
```

That's a large outer alt but valid. Use `note` for atomic commit rules.

Maybe simplify idempotency with `opt` instead:

```
PP -> DB : lookup idempotency...
alt existing record
  DB --> PP : stored response
  PP --> GW : stored response
  GW --> Customer : original status (no duplicate charge)
end
alt payload hash conflict
  ...
end
opt new key: accepted
  ... main flow ...
end
```

But then main flow would be inside `opt` label "new key accepted", that's fine actually. However nested alt inside opt is fine.

I think explicit outer alt is clearest.

Let me also include Core Service role: it performs gateway routing plus maybe calls fraud checks? The required participants include "Core Service" and "Payment Processing"; the Core Service is the container. I'll use it for auth enforcement and response routing. Maybe show `Core -> PP` for pay, and `Core -> Ledger`? No, Payment Processing orchestrates ledger.

Should I include a separate "Fraud Checks" participant? Not required; keep as self-call in PP with note.

Need to ensure "wallet/ledger" participant is named with slash: `participant "Wallet / Ledger" as Ledger` — PlantUML handles slash in quoted alias display. Yes.

Let me consider the specific requirement "from customer confirmation until the payment reaches its appropriate state". So start at confirmation, end at Completed/Failed/Unknown/PendingBatch/Rejected. Show terminal states. Good.

Potential validation: run `plantuml -checkonly docs/design/seq-pay-a-bill.puml` then render SVG to /tmp to eyeball layout maybe. Let's write the file.

I'll write a well-structured diagram. Let me carefully construct it with valid syntax, avoiding special characters that break PlantUML (colon inside message after `:` is fine; semicolons not needed). Use `\n` for newlines in messages. Parentheses fine. Quotes in messages? Keep messages without quotes to avoid parsing issues (PlantUML messages are free text; quotes may appear but avoid). Use `->>` for solid arrow, `-->>` for dashed. Use `!`? no.

Numbers like `+1/+5/+15` fine. `T+2` fine.

Participants:

```
@startuml seq_pay_a_bill
title Sequence Diagram - Pay a Bill (FR-9, FR-11..FR-14, FR-22, FR-31)

actor Customer
participant "API Gateway" as GW
participant "Core Service" as Core
participant "Payment Processing" as PP
participant "Wallet / Ledger" as Ledger
database "Core Database" as DB
participant "Biller Integration Hub" as Hub
participant "Biller target\n(ElectroCo / AquaCo / TopUpNet / NetCo)" as Biller
participant "Notification Worker" as Notify
```

Would `"Biller target\n(...)"` render newline in participant box? PlantUML displays `\n` in labels, likely yes. Could use `participant "Biller Adapter Target" as Biller` and note explains. Simpler: `participant "External Biller" as Biller` and note text with the four billers. Use that to keep clean.

Messages:

```
== 1. Accept request and write Initiated (T1) ==

Customer -> GW : confirmPayment(paymentRef, quoteId, amount, idempotencyKey)
GW -> Core : validate token, 2FA + default-deny RBAC
Core -> PP : pay(request, locked quote, idempotencyKey)
PP -> DB : lookup idempotency (actor, endpoint, key, payloadHash)

alt duplicate key, same payload
    DB --> PP : stored response
    PP --> Core : original result
    Core --> GW : original result
    GW --> Customer : original status - no duplicate charge
else key reused with different payload
    DB --> PP : conflict
    PP --> Core : conflict reason
    Core --> GW : 409 conflict
    GW --> Customer : error - key reuse rejected
else new key
    DB --> PP : none
    PP -> PP : use locked quote (fee version, promotion, 5-min validity)
    PP -> DB : T1 CAS to Initiated + payment + history + audit + outbox + idempotency (one commit)

    == 2. Checks and two-phase hold (T2 / T3) ==

    PP -> PP : fraud checks - blocked account, amount/tier daily limit, velocity
    PP -> Ledger : getBalances(wallet) and check available >= quoted total
    Ledger --> PP : available / held

    alt guard fails or funds insufficient
        PP -> DB : T3 CAS Initiated -> Rejected + reason + history + audit + outbox (commit)
        PP --> Core : rejected with reason - no ledger line
        Core --> GW : Rejected
        GW --> Customer : Rejected - reason, no funds moved
    else checks pass
        PP -> Ledger : holdFunds(wallet, quotedTotal, paymentRef) - double-entry hold
        Ledger -> DB : hold lines + daily allowance reserved + audit (atomic commit)
        Ledger --> PP : hold confirmed
        PP -> DB : T2 CAS Initiated -> FundsHeld + history + audit + outbox (same commit)

        == 3. Dispatch to biller (T4) ==

        PP -> DB : T4 CAS FundsHeld -> SentToBiller (unique reference stored)
        PP -> Hub : pay(biller, service, paymentRef, amount)
        Hub -> Hub : per-biller timeout, pool and circuit breaker guard

        alt live biller - ElectroCo / AquaCo
            Hub -> Biller : submit payment in adapter format (REST/JSON or SOAP/XML)
            alt success response
                Biller --> Hub : success
                Hub --> PP : authoritative success
                PP -> Ledger : settleHold(paymentRef) - clear hold, capture service fee, accrue 40% agent commission
                Ledger -> DB : double-entry settlement lines + audit (same tx)
                PP -> DB : T5 CAS SentToBiller -> Completed + history + audit + outbox (commit)
                PP --> Core : Completed
            else explicit refusal / validation error
                Biller --> Hub : decline / error
                Hub --> PP : authoritative failure
                PP -> Ledger : releaseHold(paymentRef) - reverse hold, RefundRecord(HOLD_RELEASE), no second credit
                Ledger -> DB : release lines + audit (same tx)
                PP -> DB : T6 CAS SentToBiller -> Failed + history + audit + outbox (commit)
                PP --> Core : Failed
            else no answer within 10 s
                Biller --x Hub : timeout / no authoritative answer
                Hub --> PP : timeout
                PP -> DB : T7 CAS SentToBiller -> Unknown + retry state, funds stay held
                loop re-query at +1, +5, +15 min (attempt < 3, CAS)
                    PP -> Hub : queryStatus(paymentRef)
                    Hub -> Biller : queryStatus(paymentRef)
                    Biller --> Hub : status
                    Hub --> PP : status result
                    alt success found
                        PP -> Ledger : settleHold(paymentRef), fee and commission
                        PP -> DB : T10 CAS Unknown -> Completed + history + audit + outbox (commit)
                    else refusal found
                        PP -> Ledger : releaseHold(paymentRef) - HOLD_RELEASE
                        PP -> DB : T11 CAS Unknown -> Failed + history + audit + outbox (commit)
                    else still unknown
                        PP -> DB : T9 attempt+1, nextDue + history (funds stay held)
                    end
                end
                opt T+1 reconciliation still unresolved
                    PP -> DB : T11/T14 resolve or escalate to support - audit, never auto-release
                end
            end
        else async biller - TopUpNet
            Hub -> Biller : submit payment (REST/JSON, non-blocking, 10 s submission timeout)
            Biller --> Hub : accepted - final result pending
            Hub --> PP : submission accepted, still SentToBiller, funds held
            ...
```

For callback path: the callback arrives via API Gateway, Biller -> GW. But the Biller participant is off to the right; arrow crossing over Hub to GW is fine.

```
            Biller -> GW : signed callback (biller, event_id, signature, nonce, timestamp)
            GW -> Hub : forward verified callback (signature/nonce/timestamp verified)
            Hub -> DB : dedup insert (biller, event_id) durable
            alt first valid success and transition legal
                DB --> Hub : unconsumed
                Hub --> PP : success callback
                PP -> Ledger : settleHold(paymentRef), fee and commission
                PP -> DB : T5 CAS SentToBiller -> Completed + history + audit + outbox (commit)
                PP --> Core : Completed
            else duplicate, replay or stale after release
                DB --> Hub : already consumed / illegal transition
                Hub -> DB : ignore and flag reconciliation discrepancy (FR-26)
            end
            opt no callback - Unknown resolver
                PP -> DB : T7 CAS to Unknown, schedule queryStatus at +1/+5/+15 min
                PP -> Hub : queryStatus(paymentRef)
                Hub -> Biller : queryStatus(paymentRef)
                Biller --> Hub : final status
                Hub --> PP : final status
                PP -> Ledger : settleHold or releaseHold by status
                PP -> DB : T10 -> Completed or T11 -> Failed (commit)
            end
        else batch biller - NetCo
            PP -> DB : T8 CAS SentToBiller -> PendingBatch + T+2 deadline, funds stay held
            PP -> Hub : enqueue(reference, amount)
            Hub -> Biller : collect row; send one CSV file at cut-off (no real-time timeout)
            Hub --> PP : batch submitted (notification event)
            alt result file - success at T+1
                Biller --> Hub : result file row: success for paymentRef
                Hub --> PP : batch result success
                PP -> Ledger : settleHold(paymentRef), fee and commission
                PP -> DB : T12 CAS PendingBatch -> Completed + history + audit + outbox (commit)
                PP --> Core : Completed
            else result file - failure at T+1
                Biller --> Hub : result file row: failure for paymentRef
                Hub --> PP : batch result failure
                PP -> Ledger : releaseHold(paymentRef) - HOLD_RELEASE
                PP -> DB : T13 CAS PendingBatch -> Failed + history + audit + outbox (commit)
                PP --> Core : Failed
            else no result file by T+2
                PP -> DB : T14 escalate to support - funds remain held, audit
                PP --> Core : Unknown - support escalation
            end
        end

        == 4. Result handling and response ==

        PP -> DB : publish outbox result event (state + reason)
        DB --> Notify : consume event (dedup per event and channel)
        Notify -> Customer : SMS + push: final or pending status (3 retries max)
        Core --> GW : resolved or pending status
        GW --> Customer : HTTP response: state + paymentRef
    end
end
```

Wait, notification for NetCo PendingBatch event should happen at submission, not only after final result. I included "batch submitted (notification event)" arrow. That's fine.

Also "PP --> Core" inside branches followed by "Core --> GW" at tail is a bit odd but acceptable: PP returns state to Core which then returns to GW after outbox event. Actually Customer already got confirmPayment response? In real system, API responds after hold+dispatch with pending status; but requirement says "from customer confirmation until payment reaches appropriate state" — fine to return final status at end for illustration.

Maybe need notification on timeout/Unknown? FR-22 says notifications on completion, failure, NetCo batch submission, NetCo final result, refund. Unknown not explicitly. The tail says final or pending status; acceptable. Might refine to "SMS + push on Completed, Failed, batch submit/result (FR-22)" in note.

Need to include note about atomic commit and CAS ordering:

```
note over PP, DB
  FR-31 / C7: each accepted transition commits
  state + history + ledger effect + audit + outbox
  + idempotency + retry state atomically.
  Transitions are CAS on (paymentRef, expectedState).
end note
```

Where to place notes? At end of diagram maybe. Add two notes: one on commit rule, one on ordering of callbacks (FR-30), one on bounded holds (C9). Keep concise.

Also: should we include Core Service between PP and Ledger? No.

Potential issue: In the async TopUpNet branch, after `Hub --> PP : submission accepted`, a callback arrow from Biller to GW while inside `alt` is fine.

Potential issue: `PP -> PP : ...` self messages fine.

Potential issue: `Biller --x Hub : timeout` — cross arrow valid (`--x`). In PlantUML, `--x` is dashed with cross. Fine. Could use `Biller -->x Hub`? Syntax `Biller --x Hub` is valid.

Potential issue: semicolons in text? None. Slash fine. `40%` fine.

Potential issue: parentheses in messages fine.

Potential issue: using `== 1. ... ==` separators inside nested blocks — valid? PlantUML separators can appear anywhere; should be fine. Let's validate with plantuml -checkonly and a render.

One concern: `database` participant symbol for Core Database, fine.

Let me trim redundancy to keep the diagram readable. It's long but covers all required. Maybe reduce notifications tail duplication. I'll write it.

Let me also consider adding `autonumber`? Not necessary; existing diagrams don't use autonumber.

Let's write the file.

Now I'll create the sequence diagram file.

**Tool: write**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml",
  "content": "@startuml seq_pay_a_bill\ntitle Sequence Diagram - Pay a Bill (FR-9, FR-11..FR-14, FR-22, FR-31)\n\nactor Customer\nparticipant \"API Gateway\" as GW\nparticipant \"Core Service\" as Core\nparticipant \"Payment Processing\" as PP\nparticipant \"Wallet / Ledger\" as Ledger\ndatabase \"Core Database\" as DB\nparticipant \"Biller Integration Hub\" as Hub\nparticipant \"External Biller\\n(ElectroCo / AquaCo / TopUpNet / NetCo)\" as Biller\nparticipant \"Notification Worker\" as Notify\n\n== 1. Accept request and open Initiated (T1) ==\n\nCustomer -> GW : confirmPayment(paymentRef, quoteId, amount, idempotencyKey)\nGW -> Core : validate token, 2FA + default-deny RBAC\nCore -> PP : pay(request, locked quote, idempotencyKey)\nPP -> DB : lookup idempotency (actor, endpoint, key, payloadHash)\n\nalt duplicate key, same payload\n    DB --> PP : stored response\n    PP --> Core : original result\n    Core --> GW : original result\n    GW --> Customer : original status - no duplicate charge\nelse key reused with different payload\n    DB --> PP : conflict\n    PP --> Core : conflict reason\n    Core --> GW : 409 conflict\n    GW --> Customer : error - key reuse rejected\nelse new key\n    DB --> PP : none\n    PP -> PP : use locked quote (fee version, promotion, 5-min validity)\n    PP -> DB : T1 CAS to Initiated + payment + history + audit + outbox + idempotency (one commit)\n\n    == 2. Fraud checks and two-phase hold (T2 / T3) ==\n\n    PP -> PP : fraud checks - blocked account, amount/tier daily limit, velocity\n    PP -> Ledger : getBalances(wallet), check available >= quoted total\n    Ledger --> PP : available / held\n\n    alt guard fails or funds insufficient\n        PP -> DB : T3 CAS Initiated -> Rejected + reason + history + audit + outbox (commit)\n        PP --> Core : rejected - no ledger line\n        Core --> GW : Rejected\n        GW --> Customer : Rejected with reason, no funds moved\n    else checks pass\n        PP -> Ledger : holdFunds(wallet, quotedTotal, paymentRef) - double-entry hold\n        Ledger -> DB : hold lines + daily allowance reserved + audit (atomic commit)\n        Ledger --> PP : hold confirmed\n        PP -> DB : T2 CAS Initiated -> FundsHeld + history + audit + outbox (same commit)\n\n        == 3. Dispatch after hold commit (T4) ==\n\n        PP -> DB : T4 CAS FundsHeld -> SentToBiller (unique reference stored)\n        PP -> Hub : pay(biller, service, paymentRef, amount)\n        Hub -> Hub : per-biller timeout, pool and circuit breaker guard\n\n        alt live biller - ElectroCo / AquaCo\n            Hub -> Biller : submit payment in adapter format (REST/JSON or SOAP/XML)\n            alt success response\n                Biller --> Hub : success\n                Hub --> PP : authoritative success\n                PP -> Ledger : settleHold(paymentRef) - clear hold, capture fee, accrue 40% agent commission\n                Ledger -> DB : double-entry settlement lines + audit (same tx)\n                PP -> DB : T5 CAS SentToBiller -> Completed + history + audit + outbox (commit)\n                PP --> Core : Completed\n            else explicit refusal or validation error\n                Biller --> Hub : decline / error\n                Hub --> PP : authoritative failure\n                PP -> Ledger : releaseHold(paymentRef) - reverse hold, RefundRecord(HOLD_RELEASE), no second credit\n                Ledger -> DB : release lines + audit (same tx)\n                PP -> DB : T6 CAS SentToBiller -> Failed + history + audit + outbox (commit)\n                PP --> Core : Failed\n            else no authoritative answer within 10 s\n                Biller --x Hub : timeout / no answer\n                Hub --> PP : timeout\n                PP -> DB : T7 CAS SentToBiller -> Unknown + retry state, funds stay held\n                PP --> Core : Unknown - funds held\n                loop re-query at +1, +5, +15 min (attempt < 3, CAS)\n                    PP -> Hub : queryStatus(paymentRef)\n                    Hub -> Biller : queryStatus(paymentRef)\n                    Biller --> Hub : status\n                    Hub --> PP : status result\n                    alt success found\n                        PP -> Ledger : settleHold(paymentRef) - clear hold, capture fee and commission\n                        PP -> DB : T10 CAS Unknown -> Completed + history + audit + outbox (commit)\n                    else refusal found\n                        PP -> Ledger : releaseHold(paymentRef) - HOLD_RELEASE\n                        PP -> DB : T11 CAS Unknown -> Failed + history + audit + outbox (commit)\n                    else still unknown\n                        PP -> DB : T9 attempt+1, nextDue + history (funds stay held)\n                    end\n                end\n                opt unresolved at T+1\n                    PP -> DB : T11/T14 resolve or escalate to support - audit, never auto-release\n                end\n            end\n        else async biller - TopUpNet\n            Hub -> Biller : submit payment (REST/JSON, non-blocking, 10 s submission timeout)\n            Biller --> Hub : accepted - final result pending\n            Hub --> PP : submission accepted, still SentToBiller, funds held\n            Biller -> GW : signed callback (biller, event_id, signature, nonce, timestamp)\n            GW -> Hub : forward verified callback\n            Hub -> DB : dedup insert (biller, event_id) durable\n            alt first valid success and transition legal\n                DB --> Hub : unconsumed\n                Hub --> PP : success callback\n                PP -> Ledger : settleHold(paymentRef) - clear hold, capture fee and commission\n                PP -> DB : T5 CAS SentToBiller -> Completed + history + audit + outbox (commit)\n                PP --> Core : Completed\n            else duplicate, replay or stale after release\n                DB --> Hub : already consumed / illegal transition\n                Hub -> DB : ignore and flag reconciliation discrepancy (FR-26)\n            end\n            opt no callback - Unknown resolver\n                PP -> DB : T7 CAS to Unknown and schedule queryStatus at +1/+5/+15 min\n                PP -> Hub : queryStatus(paymentRef)\n                Hub -> Biller : queryStatus(paymentRef)\n                Biller --> Hub : final status\n                Hub --> PP : final status\n                PP -> Ledger : settleHold or releaseHold according to status\n                PP -> DB : T10 Completed or T11 Failed + history + audit + outbox (commit)\n            end\n        else batch biller - NetCo\n            PP -> DB : T8 CAS SentToBiller -> PendingBatch + T+2 deadline, funds stay held\n            PP -> Hub : enqueue(paymentRef, amount)\n            Hub -> Biller : collect row and send one CSV file at cut-off (no real-time timeout)\n            Hub --> PP : batch submitted - notify customer\n            alt result file reports success at T+1\n                Biller --> Hub : result row: success for paymentRef\n                Hub --> PP : batch result success\n                PP -> Ledger : settleHold(paymentRef) - clear hold, capture fee and commission\n                PP -> DB : T12 CAS PendingBatch -> Completed + history + audit + outbox (commit)\n                PP --> Core : Completed\n            else result file reports failure at T+1\n                Biller --> Hub : result row: failure for paymentRef\n                Hub --> PP : batch result failure\n                PP -> Ledger : releaseHold(paymentRef) - HOLD_RELEASE\n                PP -> DB : T13 CAS PendingBatch -> Failed + history + audit + outbox (commit)\n                PP --> Core : Failed\n            else no result file by T+2\n                PP -> DB : T14 escalate to support - funds remain held, audit\n                PP --> Core : Unknown - support escalation\n            end\n        end\n\n        == 4. Result handling and response ==\n\n        PP -> DB : publish outbox result event (state + reason)\n        DB --> Notify : consume event (dedup per event and channel)\n        Notify -> Customer : SMS + push of outcome (max 4 attempts, payment state unchanged)\n        Core --> GW : resolved or pending state\n        GW --> Customer : response: state + paymentRef\n    end\nend\n\nnote over PP, DB\n  FR-31 / C7: each accepted transition commits state,\n  history, ledger effect, audit, outbox, idempotency\n  and retry state in one transaction. Every move is\n  compare-and-set on (paymentRef, expectedState).\nend note\n\nnote over Hub, Biller\n  FR-30: a callback or batch row applies only if its\n  event ID is unconsumed and the transition is legal.\n  A stale success after Failed creates a discrepancy,\n  never a second credit (FR-26).\nend note\n\nnote over Ledger, DB\n  C3 / C9: funds are held before the biller call;\n  failure releases the hold with RefundRecord(HOLD_RELEASE).\n  Live bills resolve by T+1, NetCo by T+2; unresolved\n  holds escalate to support and are never auto-released.\nend note\n\n@enduml\n"
}
```

Wrote file successfully: docs/design/seq-pay-a-bill.puml

---

## Assistant

_Thinking:_

Now validate with plantuml.

Let me validate the PlantUML syntax and rendering.

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -checkonly docs/design/seq-pay-a-bill.puml && plantuml -tsvg -o /tmp/opencode docs/design/seq-pay-a-bill.puml && ls -lh /tmp/opencode/seq-pay-a-bill.svg",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

ls: cannot access '/tmp/opencode/seq-pay-a-bill.svg': No such file or directory

Exited with code 2

---

## Assistant

_Thinking:_

Hmm, the checkonly passed? Chained with && so if checkonly failed, no render. But error was from ls, meaning render succeeded but file path different? PlantUML -o /tmp/opencode with input docs/design/... might output to /tmp/opencode/docs/design/seq-pay-a-bill.svg. Let me check.

**Tool: shell**

**Input:**

```json
{
  "command": "find /tmp/opencode -name \"*.svg\" -ls; plantuml -checkonly docs/design/seq-pay-a-bill.puml; echo \"checkonly exit=$?\"",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

393704 80 -rw-r--r-- 1 duck users 80421 Nov 23 21:08 /tmp/opencode/seq_pay_a_bill.svg
checkonly exit=0

---

## Assistant

_Thinking:_

PlantUML rendered under the diagram name from @startuml (`seq_pay_a_bill.svg`), not filename. Syntax valid. Let me inspect the rendered SVG visually to check layout/overlaps? Could convert to PNG and read image. Let me render PNG and view it to make sure it isn't broken or overly wide. Use plantuml -tpng -o /tmp/opencode then read the image with the read tool.

Syntax is valid. Let me visually inspect the rendering to confirm layout quality.

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -tpng -o /tmp/opencode docs/design/seq-pay-a-bill.puml && identify /tmp/opencode/seq_pay_a_bill.png 2>/dev/null || ls -lh /tmp/opencode/seq_pay_a_bill.png",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

-rw-r--r-- 1 duck users 227K Nov 23 21:08 /tmp/opencode/seq_pay_a_bill.png

---

## Assistant

**Tool: read**

**Input:**

```json
{
  "path": "/tmp/opencode/seq_pay_a_bill.png"
}
```

Image read successfully
/tmp/opencode/seq_pay_a_bill.png

---

## Assistant

_Thinking:_

Can't view images. But checkonly and render pass. Need to maybe verify layout via SVG text extraction? Not necessary. But maybe want to check overall diagram height: SVG dimensions. Let's grep the SVG header for width/height.

**Tool: shell**

**Input:**

```json
{
  "command": "head -c 600 /tmp/opencode/seq_pay_a_bill.svg; echo; git status --short",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" data-diagram-type="SEQUENCE" style="width:3327px;height:4282px;background:#FFFFFF;" width="3327px" height="4282px" viewBox="0 0 3327 4282" zoomAndPan="magnify" preserveAspectRatio="none" contentStyleType="text/css"><?plantuml 1.2026.9?><defs/><g font-family="sans-serif" lengthAdjust="spacing"><g class="title" data-source-line="1"><text x="1436.221" y="28.552" fill="#000" font-size="14" textLength="453.416" font-weight="700">Sequence Diagram - Pay a Bill (FR-9, FR-11..FR-14, FR-22, FR-31)</text></g>
?? "PayLink Year Work Project - Student Brief.pdf"
?? Paylink.zip
?? docs/
?? prompts/

---

## Assistant

_Thinking:_

The diagram is 3327x4282 — quite tall but reasonable for a complex sequence diagram. Might be too wide, but nine participants with long messages. Could consider splitting into multiple pages, but the requirement asks for a single diagram with all participants.

Let me double check the final file content and maybe refine a couple of details:

1. Core Service participant is used in authorization and response; good.
2. API Gateway, Core Service, Wallet/Ledger, Payment Processing, Biller Integration Hub all included.
3. Billers included.
4. Result handling included with notifications.
5. Alternative flows: idempotency cases, checks fail, immediate success, decline, timeout with re-query loop, async callback, batch outcomes, notification.

One nuance: "from customer confirmation until the payment reaches its appropriate state" — our flow starts at confirmPayment, ends with response. Good.

One detail: T7 for TopUpNet no callback branch: we say "T7 CAS to Unknown" from SentToBiller; that's correct for live biller timeout, but TopUpNet callback absence would also eventually be Unknown via timeout resolver. Fine.

Another detail: For NetCo we have Hub -> Biller "send one CSV at cut-off" immediately after enqueue within the same flow; it's a simplification but acceptable. Could add a `... later ...` note. Might improve accuracy: add `... cut-off / T+1 ...` in message. The message already says "at cut-off". Fine.

Also note that repository files are untracked; no git commit requested. Fine.

Let me maybe check PlantUML rendering of notes at bottom: notes placed at end of flow might render near bottom, fine.

Do we need to save output inside @docs/design/seq-pay-a-bill.puml — done.

Could there be a lint check installed? No package.json. Fine.

Now final response: concise, mention file created, content summary, validation performed. Provide maybe not full source in response since saved; user asked "Provide valid PlantUML source code ... Save inside ...". They may expect the source code in response too. But since saved, I can state it's saved and validated. To be safe, should I include the entire source in the response? It's ~170 lines; user likely just wants file. The task says "output: Provide valid PlantUML source code with appropriate participants... Save inside @docs/design/seq-pay-a-bill.puml". Most natural in coding agent: write file, report done. I'll mention key flows and validation, not paste full file (avoid duplication). Maybe include a short snippet? Not needed.

Let me finalize.

Created `docs/design/seq-pay-a-bill.puml` with a validated PlantUML sequence diagram.

**Participants:** Customer, API Gateway, Core Service, Payment Processing, Wallet/Ledger, Core Database, Biller Integration Hub, external billers, Notification Worker.

**Flows covered:**

- Confirmation → idempotency handling (duplicate/reused key/new key) → atomic `Initiated` commit (T1)
- Fraud/limit checks → `Rejected` (T3) or double-entry hold → `FundsHeld` (T2) → dispatch to `SentToBiller` (T4)
- Live billers: success → `Completed` with fee/commission settlement (T5), refusal → `Failed` with hold release and `RefundRecord(HOLD_RELEASE)` (T6), 10 s timeout → `Unknown` with bounded 1/5/15 min re-queries (T7–T11)
- TopUpNet: async submission, signed callback dedup by `(biller, event_id)`, stale/replayed callback handling, and no-callback re-query path
- NetCo: `PendingBatch` (T8), batch submission notification, result-file success/failure (T12/T13), T+2 support escalation (T14)
- Result handling: outbox publication, deduplicated SMS/push, and status returned to the customer

Notes capture atomic commit/CAS rules (FR-31), callback ordering (FR-30), and bounded-hold rules (C3/C9). Syntax verified with `plantuml -checkonly` and a successful SVG/PNG render.

---

## User

@grilling
context:
The initial @docs/design/seq-pay-a-bill.puml a preliminary design. Use requirements.md, especially Sections 2.2, 2.4, 2.5 and 2.6, as the authoritative specification.

task:
Critically review and correct the sequence diagram for paying a bill.

constraints:

- Show authentication, authorization, durable idempotency, payload hash validation and fraud/limit checks.
- Validate the 5-minute quote and locked fee-rule version.
- Show the atomic Initiated and FundsHeld commits before external biller communication.
- Show double-entry hold entries, audit, state history and outbox.
- Model the four biller behaviors:
  - ElectroCo: immediate REST response.
  - AquaCo: SOAP-style validation and immediate final response.
  - TopUpNet: asynchronous submission and signed callback.
  - NetCo: daily batch submission and delayed result file.
- Show Unknown after a 10-second live-biller timeout, with re-queries at 1, 5 and 15 minutes.
- Show PendingBatch for NetCo and T+2 escalation.
- Show success settlement, fee capture and agent commission accrual.
- Show failure hold release and RefundRecord(HOLD_RELEASE).
- Show notifications through the outbox and asynchronous worker.
- Enforce Section 2.5 transitions and compare-and-set behavior.
- Do not invent transitions or financial operations.

output:

1. List the problems found in the initial diagram.
2. Explain the corrections briefly.
3. Produce the complete corrected PlantUML source.
4. Save as @docs/design/seq-pay-a-bill.puml

---

## Assistant

_Thinking:_

We are in Plan mode with the grilling skill loaded. Need to interview user relentlessly until shared understanding. Need to critically review the initial diagram and produce plan (discussion only, no files modified). We need ask questions in rounds, whole frontier, numbered, recommended answers, wait for user's answers. Need facts from environment — we have requirements.md in context (the user provided contents) and state.puml. We can read files to find facts (allowed read-only). We should identify problems found from authoritative spec.

Let me analyze the initial diagram against Sections 2.2, 2.4, 2.5, 2.6 and constraints. Need thorough critical review. Let me think about all discrepancies.

First, recall authoritative spec details:

Section 2.2:

- Money is EGP stored as DECIMAL(14,2) exact decimals, rounding half-up once at quote creation; same rounded total for inquiry, hold, settlement, refund, audit.
- Day is Egypt local calendar day.
- Payment reference globally unique, generated when request is accepted, reused in every biller call, callback, ledger line, audit record and support lookup.
- Idempotency key scoped to (actor_id, endpoint, key), bound to payload hash. Same key different payload -> conflict.
- available = credits − debits − active holds; held = sum active holds; ledger-derived.

Section 2.3: all human actors authenticate with credentials plus 2FA. Role checks enforced at API Gateway and rechecked in Core Service before any money movement. Sensitive actions step-up 2FA.

Section 2.4 biller contracts:

- ElectroCo REST/JSON. Inquiry returns bill for valid meter number, error object otherwise. Payment immediate; final on success/refusal. Timeout 10s; queryStatus(reference). Notifications completion/failure.
- AquaCo SOAP-style XML. Validates account first. Pays exact validated amount; immediate final. 10s; queryStatus.
- TopUpNet REST/JSON non-blocking. Returns amount/fee/total. Submission async; final by signed callback or queryStatus. 10s submission timeout; callback + re-query. Pending on submission, then completion/failure.
- NetCo CSV batch. No real-time biller inquiry; amount comes from request. Collected during day, one file at cutoff, result file on later day; no real-time finality. No real-time timeout; file result authoritative; escalation at T+2. Batch submitted then final result.

Section 2.5 transition table:

- T1: — → Initiated; Payment accepted; Durable idempotency record inserted atomically; quote valid. Effect payment row + history + audit + outbox.
- T2: Initiated → FundsHeld; fraud/quote/funds checks pass; allow decision; available ≥ quoted total; quote not expired. Effect double-entry hold lines; daily allowance reserved.
- T3: Initiated → Rejected; checks fail. No ledger line.
- T4: FundsHeld → SentToBiller; adapter dispatch; reference generated and stored; bill call after hold commit.
- T5: SentToBiller → Completed; success. Settle hold, capture fee, accrue commission; notify.
- T6: SentToBiller → Failed; explicit refusal/error. Release hold + RefundRecord(HOLD_RELEASE); notify.
- T7: SentToBiller → Unknown; timeout live biller only (10s). Schedule 3 bounded re-queries; funds stay held.
- T8: SentToBiller → PendingBatch; NetCo enqueued. Schedule T+1 result pickup; funds stay held.
- T9: Unknown → Unknown; re-query due; attempt < 3; CAS prevents concurrent workers. queryStatus(reference); attempt + next-due persisted.
- T10: Unknown → Completed; success found via re-query, callback or settlement file. Settle as T5; mark callback event consumed.
- T11: Unknown → Failed; refusal or no payment by T+1; reconciliation/support decision. Release as T6.
- T12: PendingBatch → Completed; result file says success; batch row matched by unique reference. Settle as T5.
- T13: PendingBatch → Failed; result file says failure; batch row matched. Release as T6.
- T14: PendingBatch → Unknown; no result file by T+2; max hold reached; support escalation; funds remain held, never silently released.

Important: T14 goes to Unknown, NOT stays PendingBatch and NOT "T14 escalate to support" as an end state labeled Unknown with no CAS transition detail. Initial diagram: "T14 escalate to support - funds remain held, audit" then "PP --> Core : Unknown - support escalation" — implicitly from PendingBatch but no explicit CAS to Unknown and no explicit transition; also T+2 escalation by T14 is PendingBatch -> Unknown. Need show explicit CAS from PendingBatch to Unknown.

Also "T11/T14 resolve or escalate to support" in the live timeout opt is wrong: T14 belongs to PendingBatch only; T11 is Unknown->Failed by T+1 if no payment found in reconciliation. Need correct.

Ordering rule: callback or batch row applied only if event ID not consumed AND transition legal from current state. Stale success after released Failed must not settle; produces discrepancy FR-26.

Maximum hold: live resolve T+1 after 3 re-queries; NetCo by T+2 business days; unresolved escalate support audit record never auto-released.

Section 2.6:

- Fees: ElectroCo/AquaCo 2.50 flat; TopUpNet max(0.015\*amount, 1.00); NetCo 2.00 if <=200 else 4.00; promo 0.00 whole [start,end] Egypt local inclusive; total bill+fee rounded once at quote time.
- Inquiry creates quote amount, fee, total, fee-rule version, promotion ID; valid 5 minutes configurable; payment must use quoted version or re-quote with explicit customer confirmation; admin edits affect only quotes after change.
- Payment value limits min 5 max 10000; tier daily Basic 5000 Verified 30000. Daily allowance consumed when hold placed (including Held, Unknown, PendingBatch) and restored only by release or refund, computed from ledger lines, enforced atomically locked per-customer counter.
- Velocity 6th accepted attempt in rolling 60s blocks 10 min. Idempotent retries and already-rejected excluded.
- Agent commission 40% of collected service fee accrued on Completed, reversed on refund. Zero-fee promo yields zero commission.
- exact decimals no float.

Now review initial diagram problems:

1. Authentication/authorization: "GW -> Core : validate token, 2FA + default-deny RBAC" — spec says role checks enforced at Gateway AND rechecked in Core before any money movement. Initial diagram shows only one check at gateway forwarded to Core, not explicit two-layer check: gateway authenticates+authorizes, core rechecks authorization before money movement. Also 2FA is at login/session, not per payment; sensitive actions step-up 2FA (refund, fee/limit changes, block/unblock) — not needed for ordinary payment. Should clarify: gateway validates token/2FA session + RBAC; Core rechecks role and actor-scope (customer paying own bill; agent assisted payment allowed) before hold. Also if agent-assisted payment, actor_id differs from wallet owner; need mention identity/ownership check. Not explicitly in constraints but good. Danger of inventing? Agent assisted payment is in spec, fine.

2. Idempotency: initial: `PP -> DB : lookup idempotency (actor, endpoint, key, payloadHash)` — missing explicit payload hash validation; shows "duplicate key, same payload" and "key reused with different payload" but doesn't show computing/comparing hash of received payload. Need show hash computed and compared to stored hash, plus conflict reason. Also durable idempotency record inserted atomically at T1 — initial has "T1 CAS to Initiated + payment + history + audit + outbox + idempotency (one commit)" but lookup before checks; if same key with in-flight marker? Could show "in-flight" case returns 409/202? Spec doesn't define in-flight behavior beyond durable idempotency record; don't invent. Also idempotency record in Core DB authoritative, Redis cache only — initial diagram doesn't show Redis cache at all; not strictly required by constraints but could mention in note. Need include payload hash validation explicitly.

3. Quote validation: initial: `PP -> PP : use locked quote (fee version, promotion, 5-min validity)` — doesn't explicitly validate quote not expired, doesn't show fee-rule version and promotion ID locked at inquiry, doesn't show re-quote with explicit confirmation if stale/expired or admin edit changed version. Also the quote is created at inquiry (before this flow) and has amount, fee, total, fee-rule version, promotion ID; total rounded half-up once at quote time. Need show validation against 5-min window and version check. If expired/version changed -> T3 Rejected or re-quote? Spec says "payment must use quoted version or re-quote with explicit customer confirmation". Re-quote would be outside this diagram's scope (starts at confirmation) — could model as rejection with reason "re-quote required" or loop back to customer confirmation. Need decide with user. Important design decision: whether to show re-quote path or just reject/return to customer.推荐: model as T3 Rejected with reason "quote expired/version changed - re-quote required" and note that re-quote is a separate inquiry flow requiring fresh customer confirmation. But wait — T3 guard is "any guard fails" including quote not expired, so Rejected is correct. Re-quote is outside this sequence. Need confirm.

4. Fraud/limit checks: initial has a single self-call "fraud checks - blocked account, amount/tier daily limit, velocity" and a ledger balance check. Problems:
   - order: blocked account -> amount/tier limit -> velocity per S4 (configurable but documented order); daily allowance enforced atomically (locked per-customer counter), not read-then-write. Initial diagram doesn't show atomic counter update; "hold lines + daily allowance reserved + audit" at Ledger->DB but not explicit locked counter. Need show atomic per-customer counter in Core DB as part of T2 commit with hold, or check+reserve in same transaction.
   - velocity rule: 6th accepted attempt in 60s blocks 10 min; idempotent retries and rejected attempts excluded. Initial mentions velocity but not threshold/effect. Need show durable block side effect if threshold hit (which would be T3? Actually 6th attempt is rejected and account blocked — but transition table T3 Initiated->Rejected with audit; block is a side effect on account, can be part of same transaction? Need careful: velocity filter blocks account; 6th attempt rejected. This is T3 with account block side effect. Could mention in note, not necessarily full branch, but constraints say show fraud/limit checks. Need decide level of detail.
   - amount limits: min 5, max 10000, single-payment cap, tier daily Basic 5000/Verified 30000. Initial just says "amount/tier daily limit" without values. Need include values.

5. Atomic commits ordering: initial shows T2 hold lines + allowance + audit (atomic commit) then `PP -> DB : T2 CAS Initiated -> FundsHeld + history + audit + outbox (same commit)` — this looks like TWO commits: one for ledger lines and one for state transition, violating FR-31/C7 "payment state, history, ledger lines, audit, outbox, idempotency record and retry state commit atomically". Need show one atomic commit for T2 containing hold lines, state CAS, history, audit, outbox, idempotency update. Similarly T1 commit includes idempotency record and outbox; initial T1 says one commit but omitted quote/fee record? Payment row + history + audit + outbox + idempotency; fine. Also T4 "CAS FundsHeld -> SentToBiller (unique reference stored)" — spec says reference generated when request is accepted (2.2) and reused in every biller call; T4 says "Reference generated and stored" in effect. Contradiction? Let's read carefully: 2.2 says "A payment reference is globally unique, generated when the request is accepted, and reused in every biller call, callback, ledger line, audit record and support lookup." T1 "Payment accepted; idempotency record written; fee quote/version locked" — so reference should be generated at acceptance T1. But T4 Effect column says "Reference generated and stored" (guard: reference generated and stored). Hmm. The initial diagram uses paymentRef already at T1 confirmPayment and says "T4 CAS ... (unique reference stored)". The user's task says "Use requirements.md, especially Sections 2.2... authoritative". Section 2.2 wins over other sections? At top of 2.5: "This section is normative source... If another section or design file disagrees with this section, this section wins." Wait the text says: "This section is the normative source for the rules referenced by the requirements, constraints and diagrams. If another section or design file disagrees with this section, this section wins." That sentence appears at start of "Domain Rules" Section 2, so entire Section 2 (including 2.2 and 2.5) is normative. Within section, 2.2 says reference generated when request accepted; T4 says reference generated and stored. Conflict within same section. Need decide interpretation: reference generated at acceptance (T1) and persisted, then T4 guard ensures it's stored before dispatch. The customer sends paymentRef at confirmation in initial diagram — that's questionable: how can customer know the reference before acceptance? Actually 2.2 says generated when request is accepted. So the customer shouldn't supply paymentRef in confirmPayment; server generates it at T1 and returns it. The initial diagram has `confirmPayment(paymentRef, quoteId, amount, idempotencyKey)` — inventing client-supplied reference contradicts spec. Need correct: customer sends quoteId, request fields, idempotencyKey; Core generates paymentRef atomically at T1. Need confirm with user? This is a factual spec reading; I can recommend. But it's a design decision with ambiguity; grilling says decide with user. We should ask about this branch.

6. External biller communication before atomic commits? Initial shows hold commit before dispatch, good, but the split commit issue above. Also `Hub -> Hub : per-biller timeout, pool and circuit breaker guard` is fine. But live billers: initial lumps ElectroCo/AquaCo into one branch with "REST/JSON or SOAP/XML" — constraints require model four biller behaviors separately, especially AquaCo validates account first then pays exact validated amount. AquaCo's payment flow: "Validates account first; Pays exact validated amount; immediate final". Initial doesn't show validate-then-pay. Need separate branch with AquaCo validate call (maybe inquiry validation is part of payment: validate account, then pay exact validated amount). Need show. Also ElectroCo immediate REST response. Need separate branches.

7. TopUpNet: initial shows "signed callback (biller, event_id, signature, nonce, timestamp)" arriving at GW, then "GW -> Hub : forward verified callback" — spec says Webhook Ingress verifies signature, nonce, timestamp; initial doesn't show verification explicitly, just "verified". Need show verify step (with durable nonce/event id dedup) at GW/Webhook Ingress, then forward. Also dedup insert at Hub -> DB, but ordering rule: event ID consumed AND legal transition; must be consumed atomically with the transition (same commit), not a separate insert before CAS. Initial has `Hub -> DB : dedup insert` then `DB --> Hub : unconsumed` then settle and CAS — again split commits and risk consuming event before legal transition check. Need show single atomic commit: check event unconsumed + CAS state + ledger effect + outbox etc. Also failure callback path: initial only handles success callback; TopUpNet final can be failure via callback -> T6 Failed with hold release + RefundRecord(HOLD_RELEASE). Missing. Need add failure callback branch. Also "no callback" path: initial says "T7 CAS to Unknown and schedule queryStatus at +1/+5/+15" — T7 is timeout from SentToBiller; for TopUpNet, if no callback within some window? Spec says final by signed callback or queryStatus; 10s submission timeout; callback + re-query. For TopUpNet the Unknown transition could come from timeout waiting for final result. Need model: after submission accepted, if no callback arrives (within expected window), re-query via queryStatus at 1/5/15; if no authoritative answer within 10s per query, T7 -> Unknown from SentToBiller, then T9 re-queries. Need be careful not to invent transitions. Spec 2.4 says TopUpNet "final by signed callback or queryStatus", timeout 10s submission timeout; callback + re-query. T7 live biller timeout only. So after submission, when status query times out -> T7 Unknown. Initial's "opt no callback - Unknown resolver: T7 CAS to Unknown and schedule queryStatus at +1/+5/+15 min" conflates T7 and T9 — T7 transitions to Unknown and schedules 3 re-queries; subsequent queries are T9. Need separate.

8. NetCo: initial: after T4 dispatch to SentToBiller, `PP -> DB : T8 CAS SentToBiller -> PendingBatch + T+2 deadline` then `PP -> Hub : enqueue` — but T8 guard "NetCo enqueued" means enqueue happens before/at transition; order should be dispatch -> Hub enqueue -> CAS to PendingBatch. Minor. More important: initial says "result file at T+1" for success/failure; spec says result file on a later day, T+1 pickup scheduled, result authoritative; T14 no result by T+2 -> Unknown (explicit CAS). Initial "no result file by T+2: T14 escalate to support... PP --> Core : Unknown" doesn't show CAS PendingBatch -> Unknown. Also initial says "Hub --> PP : batch submitted - notify customer" but notification must go through outbox and async worker; direct notify implies synchronous. Need show outbox event -> worker -> SMS/push. Also NetCo result file should be consumed by Biller Integration Hub and applied via Async Result Listener / Payment Processing with CAS and dedup by unique reference/event ID. Initial shows Hub --> PP directly; okay but need mention event id consumption and legal transition check (T12/T13). Also T+2 escalation -> Unknown state; from Unknown, T9 re-query? NetCo doesn't have queryStatus; spec says T14 -> Unknown support escalation; funds remain held; needs support decision (T11?) Actually from Unknown, T11 is "refusal or no payment by T+1 reconciliation -> Failed". For NetCo after T14, Unknown with funds held and support escalation; could later resolve via T10 (success found from settlement file) or T11 (Failed by reconciliation/support decision). Need not invent. Could show note that resolution continues via T10/T11 after support decision.

9. Unknown live timeout: initial has loop re-query at +1,+5,+15 with T9 self-transition. Good. But missing: T7 is only live billers (ElectroCo, AquaCo, TopUpNet). Initial lumps live billers ElectroCo/AquaCo; TopUpNet separate. Fine. Missing: T+1 reconciliation -> T11 Failed if no payment; initial has "opt unresolved at T+1 : T11/T14 resolve or escalate to support" which wrongly includes T14 (NetCo-only) and doesn't explicitly show CAS Unknown -> Failed via T11 with release + RefundRecord. Need correct: at T+1 if no success found, support/reconciliation decision CAS Unknown -> Failed (T11) release hold + RefundRecord(HOLD_RELEASE) + outbox; or unresolved escalate with audit and funds stay held (max hold). Actually spec says "live billers resolve by T+1 after the three re-queries"; "unresolved holds are escalated to support with audit record, never auto-released". So at T+1: if success found -> T10 Completed; if refusal/no payment by T+1 -> T11 Failed; if still unresolved -> escalate support, remain Unknown (no auto release). Need show.

10. Success settlement: initial `PP -> Ledger : settleHold(paymentRef) - clear hold, capture fee, accrue 40% agent commission` then `Ledger -> DB : double-entry settlement lines + audit (same tx)` then `PP -> DB : T5 CAS ... (commit)` — again split commit. Need single atomic commit containing settle hold double-entry lines, fee capture, commission accrual (if agent; 0 fee promo -> 0 commission), state CAS, history, audit, outbox. Also commission only when agent-assisted; initial unconditionally accrues 40% commission — spec FR-17 says agent can pay on behalf and accrues; for direct customer payment there is no agent, so no commission. Need condition "if agent-assisted". Also fee capture: service fee per biller and promo; zero-fee promo yields zero commission. Need show exact fee rules maybe in note. Also "hold settled to clearing" wording.

11. Failure hold release: initial `PP -> Ledger : releaseHold - reverse hold, RefundRecord(HOLD_RELEASE), no second credit` + `Ledger -> DB : release lines + audit (same tx)` + `PP -> DB : T6 CAS ...` — split commit again. Need single commit with release lines, RefundRecord(HOLD_RELEASE), state CAS, history, audit, outbox. Also RefundRecord(HOLD_RELEASE) is an audit record? Spec says Failed: "Hold released; RefundRecord(type=HOLD_RELEASE) written". In state.puml note: "FR-27: hold release is a ledger reversal, not a second credit. Write RefundRecord(type=HOLD_RELEASE) as an audit record only." So show in commit.

12. Notifications: initial tail `PP -> DB : publish outbox result event` then `DB --> Notify : consume event` then `Notify -> Customer : SMS + push (max 4 attempts...)`. Problems: outbox event should be written in the same atomic commit as each transition, not published as a separate step after result (though outbox relay publishes later). Need model: outbox row written in transition commit; outbox relay publishes to broker; Notification Worker consumes, dedups per (event, channel), sends SMS+push, retries 3 times (4 attempts) without changing payment state. Initial doesn't show outbox relay (participant?) and doesn't show dedup task creation explicitly (just says dedup per event and channel). Also notifications required on PendingBatch submission, batch final result, completion, failure, refund (not refund in this flow). Initial tail sends one generic outcome notification at end for all branches, including Unknown/Rejected — FR-22 doesn't require notification for Rejected/Unknown (only Completed, Failed, PendingBatch, NetCo final result, Refunded). Need not send for Rejected; maybe not for Unknown either. Need decide with user: whether to notify Unknown. Recommend: no notification for Rejected; for Unknown maybe informational? Spec FR-22 lists specific events; not Unknown. Keep to spec: notify only on Completed, Failed, PendingBatch, batch final result. Need show per-branch outbox events rather than a single generic tail. Could use note that outbox events are written in each commit and worker sends accordingly. But to keep diagram readable, maybe show one common notification step with note listing which states trigger. Need ask user preference? Could be a design decision: per-branch vs common. Recommend common tail with explicit trigger list and note that event rows are in each commit; that's acceptable. But need avoid implying notification on Rejected. Hmm.

13. CAS/transition enforcement: initial messages say "T5 CAS ..." etc. Good, but missing explicit expected_state in CAS condition, missing illegal transition rejection/audit ("illegal or concurrent transition is rejected and audit logged"). Could add note or alt for CAS conflict (e.g. stale callback) -> no state change, audit log discrepancy. Initial has stale callback note but not explicit illegal transition handling. Need add note at least. Also T9 CAS prevents concurrent workers; initial says "CAS" in loop label but not explicit expected_state. Need include.

14. Reference generation: as noted, customer supplying paymentRef is likely wrong; generate at acceptance. Also "unique reference stored" at T4 — need align. Also reference reused in every biller call, callback, ledger line, audit record, support lookup. Need note.

15. Missing actor roles/authorization recheck before money movement: Core rechecks role before hold. Also agent-assisted context. Need include.

16. Missing fee quote details: amount, fee, total, fee-rule version, promotion ID; 5-min validity; EGP DECIMAL(14,2), half-up rounding once. Need show validation of quoted total used for hold/settlement/refund/audit. Need note.

17. Missing "available/held derived from ledger" — initial `getBalances(wallet)` from Ledger, okay, but note projection rebuildable cache maybe not needed.

18. Missing AquaCo validate step. Already noted.

19. Missing ElectroCo separate path. Already noted.

20. Missing TopUpNet "Pending on submission" notification? Spec 2.4 says "Pending on submission, then completion or failure". FR-22 notifications list doesn't include TopUpNet pending, but biller contract says "Notifications: Pending on submission, then completion or failure" — likely biller sends notifications? Hmm, in biller contract table "Notifications" column seems to describe what notifications system should send for that biller. For TopUpNet: "Pending on submission, then completion or failure". But FR-22 enumerates: completion, failure, NetCo batch submission, NetCo final result, refund. Conflict. Domain rules section normative: 2.4 says pending on submission. Could include outbox event on submission for TopUpNet. Need decide with user? Maybe ask. Recommend include notification on TopUpNet submission pending (as per 2.4), noting FR-22's list. But careful not to invent transitions. Notification is fine.

21. Missing "top-up / wallet source"? Not needed; starts at confirmation.

22. "Show atomic Initiated and FundsHeld commits before external biller communication" — need ensure no biller call before both commits. Initial does hold commit then T4 CAS then call. But T4 CAS is a separate commit after hold commit; that's fine (two commits: T2 and T4). Need show T4 CAS as atomic state update with history/audit/outbox (ledger effect none) before Hub call. Initial T4 message doesn't mention history/audit/outbox; need add. Also note "bill call after hold commit".

23. "Do not invent transitions or financial operations" — initial invents:

- "T11/T14 resolve or escalate" mixing transitions.
- "T7 CAS to Unknown and schedule queryStatus" for TopUpNet no callback — maybe okay if timeout.
- "refundRecord" placement okay.
- "409 conflict" HTTP status — not in spec but reasonable; not a transition.
- "T14 escalate to support - funds remain held, audit" then state Unknown — need explicit CAS.
- "duplicate key, same payload returns stored response" fine.
- "in-flight marker" not present in initial; fine.
- "Hub --> PP : submission accepted, still SentToBiller" — state remains SentToBiller, fine.
- "batch submitted - notify customer" direct notification not via outbox — need correct.
- "T10 Completed or T11 Failed" combined message without CAS details — need split.

24. "payment from customer confirmation until payment reaches appropriate state" — final states Completed, Failed, Unknown, PendingBatch, Rejected. Need show response to customer with state.

25. "Fees follow 2.6 including promo windows and version locked at inquiry" — need validation that admin edits affect only later quotes; payment uses quoted version. Need show "quote not expired and fee-rule version still valid/locked" — actually spec says quote valid 5 min; payment must use quoted version or re-quote with explicit confirmation; admin edits affect only later quotes. So even if admin edited rules, locked quote remains valid for its window. Therefore "fee version still valid" means quote's version is the one locked, not compare to current config. Need not require current version equality; need verify quote row exists, not expired, and use its locked fee version/promotion ID. Need clarify in diagram: validate quote by ID: belongs to actor, not expired (<5 min), locked fee-rule version + promotion ID; total already rounded once. If expired -> T3 with re-quote required. Need ask user if they want re-quote loop or reject.

26. Daily allowance: consumed when hold placed including Unknown/PendingBatch; restored only by release/refund computed from ledger lines. Need show in T2 commit: reserve allowance atomically; on failed/Unknown resolution release restores. Could note.

27. Timeout: 10s live biller timeout only; NetCo no real-time timeout. Initial "Hub -> Hub per-biller timeout" applies to all; need note NetCo exempt. Also AquaCo validates first (maybe two calls: validate + pay) each within 10s? Spec says "10 s; queryStatus". Fine.

28. Callback verification: Webhook Ingress verifies signature, nonce, timestamp; replayed/out-of-order can't change settled state. Initial only says "forward verified callback". Need explicit verify step and dedup against durable nonce store (Core DB) at ingress, not just event_id at Hub. Could include step GW -> DB : verify signature, check nonce/timestamp replay store. But Core DB participant already there. Need decide: show Webhook Ingress as part of GW; message `GW -> DB : verify signature + nonce/timestamp (durable replay store)` then forward. Good.

29. "state history, audit record and outbox event in same atomic transaction as ledger effect" — need consolidate in all commits.

30. "initiated commit includes quote/version locked" — initial T1 message doesn't mention quote/version lock; add.

31. "payment value limits min 5 max 10000" — need show in fraud check message.

32. "velocity: 6th attempt in 60s blocks 10 min; idempotent retries and rejected attempts excluded" — need show.

33. "agent commission 40% of service fee; zero-fee promo yields zero commission" — need show condition.

34. "bill amount + fee rounded once at quote time; same total for inquiry, hold, settlement, refund, audit" — need note.

Now, grilling skill: we need interview user in rounds. We have a large frontier of decisions. Need ask whole frontier in one round with recommended answers. But we must not ask about facts we can find; we already have spec. Decisions: how to handle certain ambiguities and scope.

Let's define the design tree:

Root decision: corrective scope — full rewrite vs targeted edits? The task says produce complete corrected source and save; but in Plan mode we don't write. We need plan for implementation after switching agents. Decisions:

- A. Reference generation timing: customer-supplied vs server-generated at T1. Recommendation: server-generated at T1, returned to customer; customer sends quoteId + fields + idempotency key. (Spec 2.2 says generated when request accepted.)
- B. Quote expiration handling: T3 Rejected with re-quote required vs explicit re-quote loop within diagram. Recommendation: T3 Rejected + note re-quote requires new inquiry and fresh confirmation; keep out of scope. But spec says "payment must use quoted version or re-quote with explicit customer confirmation" — maybe show `alt quote expired` -> return "re-quote required" to customer -> (outside diagram) new inquiry/confirmation. Need decide.
- C. Commit granularity: single atomic commit per transition vs separate ledger/state commits. Recommendation: single commit per transition (FR-31), showing all rows in one message. Non-negotiable per spec, maybe not a question? But grilling says decisions are user's; but facts from spec are not decisions. Since spec mandates, we can state as correction, not ask. However how to represent in diagram (one message vs boxed `group` with note) is a presentation decision. Could ask: "Should each transition commit be shown as one atomic DB message with all rows listed, or grouped with a `group` frame?" Recommendation: one message + note. Could be a question but maybe low value. Still part of frontier? Maybe.
- D. Billers: separate branches for each of four vs grouped live + notes. Constraints require model four behaviors. Recommendation: four explicit branches (ElectroCo REST, AquaCo validate+pay SOAP, TopUpNet async callback, NetCo batch). Not really a decision; constraints mandate. But presentation grouping is decided.
- E. TopUpNet no-callback / Unknown path: after submission accepted, how to enter Unknown? Recommendation: show a bounded status-query path where no callback received -> queryStatus; if a status call times out (10s) -> T7 Unknown + schedule 1/5/15 re-queries; callback can also arrive while Unknown and resolve via T10. Need user confirmation? Could ask.
- F. Failure callback for TopUpNet: include explicit T6 branch for signed failure callback. Recommendation: include. Not really decision? It's spec.
- G. T+1 live resolution: show T11 Failed via reconciliation if no payment found, plus escalation if still unresolved. Recommendation: include both in separate `alt` branches; ensure T11 CAS + release.
- H. NetCo T+2: show explicit CAS PendingBatch -> Unknown (T14) with support escalation, funds held; then note subsequent resolution via T10/T11 after support/reconciliation. Recommendation: include.
- I. Notifications: per-branch outbox events vs common tail with trigger note. Recommendation: common tail with note listing states (Completed, Failed, PendingBatch, NetCo final result; TopUpNet pending per 2.4?) and show outbox relay + worker dedup + 4 attempts. Need ask whether to include TopUpNet pending notification and whether to notify Unknown (recommend no).
- J. CAS conflict handling: include explicit alt for stale/illegal transition -> rejected + audit/discrepancy, or just note? Recommendation: explicit note + one stale callback branch already exists; maybe add generic note. Could ask.
- K. Participant set: keep 9 participants or add Outbox Relay / Auth modules? Recommendation: add "Outbox Relay" participant? Constraints list required participants; adding Notification Worker already there. Outbox Relay could be folded into DB->Notify as "outbox relay publishes". Could ask whether to add explicit Outbox Relay participant. Recommendation: no new participant; label message "Outbox Relay publishes..." from DB. But maybe clearer to add. Let's ask.
- L. Idempotency key reuse with different payload: 409 conflict vs generic conflict; recommendation keep conflict reason, no HTTP code? Minor.
- M. Audit/state history/outbox representation: include in each commit message vs note only. Recommendation include in each CAS message (verbose but explicit). Could ask.
- N. Quote validation: check fee-rule version locked at inquiry; admin edits don't affect locked quote; promotion ID. Recommendation show in validation message + note.
- O. Authentication: show Gateway auth + Core recheck explicitly. Recommendation include both messages.
- P. Agent-assisted commission: show `opt agent-assisted` branch for commission accrual; zero-fee promo -> zero commission. Recommendation include.
- Q. Reference generated at acceptance vs provided by customer — biggest.
- R. Diagram size: single large diagram vs split into multiple @startuml blocks in same file. Output says produce complete corrected PlantUML source saved as one file; likely single diagram. Recommendation single diagram; ask if they want multiple pages? Probably not needed. But grilling wants all decisions; maybe ask.

Need decide how many questions in first round. The frontier: decisions whose prerequisites are settled. All the above are independent of each other mostly, so ask whole frontier in one round. That's ~15 questions — too many? Skill says ask whole frontier in one round. But we can group related decisions into fewer questions with multiple choices. Need be relentless but not overwhelming. Let's aim ~10-12 questions, numbered, each with recommended answer. Word so "yes" accepts recommendation.

However, we should first do fact-finding via read-only tools to ground review (we already have file contents in context, but let me re-read actual file to ensure no differences, and requirements sections to cite exact lines). The user attached the file content; but system says find facts ourselves. Let's read the actual files with grep for specific sections to ensure accuracy. Use read-only tools. We can dispatch explore subagent? In Plan mode "Do not ... ask a subagent to do so" refers to modifying files; subagent for exploration is allowed? The skill says dispatch sub-agent for facts. But we have files in context. To be safe and efficient, use direct read/grep (read-only). Need not ask user for facts.

Let me read requirements.md sections 2.2, 2.4, 2.5, 2.6 and the current file to verify exact text. Use grep/read.

I'll ground the review in the authoritative spec before asking you to settle the remaining design choices.

**Tool: grep**

**Input:**

```json
{
  "pattern": "^## 2\\.|^### 2\\.|^## Domain Rules",
  "path": "docs/requirements.md"
}
```

Found 7 matches
/home/duck/hard-disk/Development/Assignments/Paylink/docs/requirements.md:
Line 32: ## 2.1 Actors and role permissions

Line 45: ## 2.2 Money, time and identity conventions

Line 54: ## 2.3 Authentication and session rules (FR-29)

Line 60: ## 2.4 Biller contracts (FR-15)

Line 71: ## 2.5 Payment lifecycle (FR-11)

Line 113: ## 2.6 Fees, limits, promotion and commission (FR-16, FR-18, FR-24)

Line 266: ## 2. Resilience & Reliability

**Tool: read**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml"
}
```

Read file docs/design/seq-pay-a-bill.puml, lines 1-179
1: @startuml seq_pay_a_bill
2: title Sequence Diagram - Pay a Bill (FR-9, FR-11..FR-14, FR-22, FR-31)
3:
4: actor Customer
5: participant "API Gateway" as GW
6: participant "Core Service" as Core
7: participant "Payment Processing" as PP
8: participant "Wallet / Ledger" as Ledger
9: database "Core Database" as DB
10: participant "Biller Integration Hub" as Hub
11: participant "External Biller\n(ElectroCo / AquaCo / TopUpNet / NetCo)" as Biller
12: participant "Notification Worker" as Notify
13:
14: == 1. Accept request and open Initiated (T1) ==
15:
16: Customer -> GW : confirmPayment(paymentRef, quoteId, amount, idempotencyKey)
17: GW -> Core : validate token, 2FA + default-deny RBAC
18: Core -> PP : pay(request, locked quote, idempotencyKey)
19: PP -> DB : lookup idempotency (actor, endpoint, key, payloadHash)
20:
21: alt duplicate key, same payload
22: DB --> PP : stored response
23: PP --> Core : original result
24: Core --> GW : original result
25: GW --> Customer : original status - no duplicate charge
26: else key reused with different payload
27: DB --> PP : conflict
28: PP --> Core : conflict reason
29: Core --> GW : 409 conflict
30: GW --> Customer : error - key reuse rejected
31: else new key
32: DB --> PP : none
33: PP -> PP : use locked quote (fee version, promotion, 5-min validity)
34: PP -> DB : T1 CAS to Initiated + payment + history + audit + outbox + idempotency (one commit)
35:
36: == 2. Fraud checks and two-phase hold (T2 / T3) ==
37:
38: PP -> PP : fraud checks - blocked account, amount/tier daily limit, velocity
39: PP -> Ledger : getBalances(wallet), check available >= quoted total
40: Ledger --> PP : available / held
41:
42: alt guard fails or funds insufficient
43: PP -> DB : T3 CAS Initiated -> Rejected + reason + history + audit + outbox (commit)
44: PP --> Core : rejected - no ledger line
45: Core --> GW : Rejected
46: GW --> Customer : Rejected with reason, no funds moved
47: else checks pass
48: PP -> Ledger : holdFunds(wallet, quotedTotal, paymentRef) - double-entry hold
49: Ledger -> DB : hold lines + daily allowance reserved + audit (atomic commit)
50: Ledger --> PP : hold confirmed
51: PP -> DB : T2 CAS Initiated -> FundsHeld + history + audit + outbox (same commit)
52:
53: == 3. Dispatch after hold commit (T4) ==
54:
55: PP -> DB : T4 CAS FundsHeld -> SentToBiller (unique reference stored)
56: PP -> Hub : pay(biller, service, paymentRef, amount)
57: Hub -> Hub : per-biller timeout, pool and circuit breaker guard
58:
59: alt live biller - ElectroCo / AquaCo
60: Hub -> Biller : submit payment in adapter format (REST/JSON or SOAP/XML)
61: alt success response
62: Biller --> Hub : success
63: Hub --> PP : authoritative success
64: PP -> Ledger : settleHold(paymentRef) - clear hold, capture fee, accrue 40% agent commission
65: Ledger -> DB : double-entry settlement lines + audit (same tx)
66: PP -> DB : T5 CAS SentToBiller -> Completed + history + audit + outbox (commit)
67: PP --> Core : Completed
68: else explicit refusal or validation error
69: Biller --> Hub : decline / error
70: Hub --> PP : authoritative failure
71: PP -> Ledger : releaseHold(paymentRef) - reverse hold, RefundRecord(HOLD_RELEASE), no second credit
72: Ledger -> DB : release lines + audit (same tx)
73: PP -> DB : T6 CAS SentToBiller -> Failed + history + audit + outbox (commit)
74: PP --> Core : Failed
75: else no authoritative answer within 10 s
76: Biller --x Hub : timeout / no answer
77: Hub --> PP : timeout
78: PP -> DB : T7 CAS SentToBiller -> Unknown + retry state, funds stay held
79: PP --> Core : Unknown - funds held
80: loop re-query at +1, +5, +15 min (attempt < 3, CAS)
81: PP -> Hub : queryStatus(paymentRef)
82: Hub -> Biller : queryStatus(paymentRef)
83: Biller --> Hub : status
84: Hub --> PP : status result
85: alt success found
86: PP -> Ledger : settleHold(paymentRef) - clear hold, capture fee and commission
87: PP -> DB : T10 CAS Unknown -> Completed + history + audit + outbox (commit)
88: else refusal found
89: PP -> Ledger : releaseHold(paymentRef) - HOLD_RELEASE
90: PP -> DB : T11 CAS Unknown -> Failed + history + audit + outbox (commit)
91: else still unknown
92: PP -> DB : T9 attempt+1, nextDue + history (funds stay held)
93: end
94: end
95: opt unresolved at T+1
96: PP -> DB : T11/T14 resolve or escalate to support - audit, never auto-release
97: end
98: end
99: else async biller - TopUpNet
100: Hub -> Biller : submit payment (REST/JSON, non-blocking, 10 s submission timeout)
101: Biller --> Hub : accepted - final result pending
102: Hub --> PP : submission accepted, still SentToBiller, funds held
103: Biller -> GW : signed callback (biller, event_id, signature, nonce, timestamp)
104: GW -> Hub : forward verified callback
105: Hub -> DB : dedup insert (biller, event_id) durable
106: alt first valid success and transition legal
107: DB --> Hub : unconsumed
108: Hub --> PP : success callback
109: PP -> Ledger : settleHold(paymentRef) - clear hold, capture fee and commission
110: PP -> DB : T5 CAS SentToBiller -> Completed + history + audit + outbox (commit)
111: PP --> Core : Completed
112: else duplicate, replay or stale after release
113: DB --> Hub : already consumed / illegal transition
114: Hub -> DB : ignore and flag reconciliation discrepancy (FR-26)
115: end
116: opt no callback - Unknown resolver
117: PP -> DB : T7 CAS to Unknown and schedule queryStatus at +1/+5/+15 min
118: PP -> Hub : queryStatus(paymentRef)
119: Hub -> Biller : queryStatus(paymentRef)
120: Biller --> Hub : final status
121: Hub --> PP : final status
122: PP -> Ledger : settleHold or releaseHold according to status
123: PP -> DB : T10 Completed or T11 Failed + history + audit + outbox (commit)
124: end
125: else batch biller - NetCo
126: PP -> DB : T8 CAS SentToBiller -> PendingBatch + T+2 deadline, funds stay held
127: PP -> Hub : enqueue(paymentRef, amount)
128: Hub -> Biller : collect row and send one CSV file at cut-off (no real-time timeout)
129: Hub --> PP : batch submitted - notify customer
130: alt result file reports success at T+1
131: Biller --> Hub : result row: success for paymentRef
132: Hub --> PP : batch result success
133: PP -> Ledger : settleHold(paymentRef) - clear hold, capture fee and commission
134: PP -> DB : T12 CAS PendingBatch -> Completed + history + audit + outbox (commit)
135: PP --> Core : Completed
136: else result file reports failure at T+1
137: Biller --> Hub : result row: failure for paymentRef
138: Hub --> PP : batch result failure
139: PP -> Ledger : releaseHold(paymentRef) - HOLD_RELEASE
140: PP -> DB : T13 CAS PendingBatch -> Failed + history + audit + outbox (commit)
141: PP --> Core : Failed
142: else no result file by T+2
143: PP -> DB : T14 escalate to support - funds remain held, audit
144: PP --> Core : Unknown - support escalation
145: end
146: end
147:
148: == 4. Result handling and response ==
149:
150: PP -> DB : publish outbox result event (state + reason)
151: DB --> Notify : consume event (dedup per event and channel)
152: Notify -> Customer : SMS + push of outcome (max 4 attempts, payment state unchanged)
153: Core --> GW : resolved or pending state
154: GW --> Customer : response: state + paymentRef
155: end
156: end
157:
158: note over PP, DB
159: FR-31 / C7: each accepted transition commits state,
160: history, ledger effect, audit, outbox, idempotency
161: and retry state in one transaction. Every move is
162: compare-and-set on (paymentRef, expectedState).
163: end note
164:
165: note over Hub, Biller
166: FR-30: a callback or batch row applies only if its
167: event ID is unconsumed and the transition is legal.
168: A stale success after Failed creates a discrepancy,
169: never a second credit (FR-26).
170: end note
171:
172: note over Ledger, DB
173: C3 / C9: funds are held before the biller call;
174: failure releases the hold with RefundRecord(HOLD_RELEASE).
175: Live bills resolve by T+1, NetCo by T+2; unresolved
176: holds escalate to support and are never auto-released.
177: end note
178:
179: @enduml

---

## Assistant

_Thinking:_

Let me read exact spec lines 45-125 for citations, and maybe FR-22/FR-30 lines.

**Tool: read**

**Input:**

```json
{
  "path": "docs/requirements.md",
  "offset": 45,
  "limit": 85
}
```

Read file docs/requirements.md, lines 45-129
45: ## 2.2 Money, time and identity conventions
46:
47: - Currency is **EGP**, stored as `DECIMAL(14,2)` exact decimals; floating point is never used for money.
48: - Rounding is **half-up to 2 decimal places**, applied once when the quote is created. The same rounded total is used for inquiry, hold, settlement, refund and audit.
49: - A "day" is the Egypt local calendar day (`Africa/Cairo`, EET/EEST). Daily limits, promotion windows, batch cut-off and reconciliation dates all use this timezone.
50: - A **payment reference** is globally unique, generated when the request is accepted, and reused in every biller call, callback, ledger line, audit record and support lookup.
51: - An **idempotency key** is scoped to `(actor_id, endpoint, key)` and bound to a payload hash. Reuse of the same key with a different payload is rejected with a clear conflict reason; it never silently overwrites the original result.
52: - `available = credits − debits − active holds` and `held = sum of active holds`, both derived from ledger lines. A materialized balance projection is a rebuildable cache and is never the source of truth.
53:
54: ## 2.3 Authentication and session rules (FR-29)
55:
56: - All human actors authenticate with credentials **plus 2FA**; OTP delivery uses the Notification Subsystem so login never blocks on the SMS gateway.
57: - Tokens have a bounded lifetime, can be refreshed and are revoked on block/unblock, role change or logout. Failed logins, OTP failures, privilege changes and step-up approvals are audit logged.
58: - Role checks are enforced at the API Gateway and rechecked in the Core Service before any money movement.
59:
60: ## 2.4 Biller contracts (FR-15)
61:
62: All four billers are required in the MVP. Adding another biller (for example `GasCo`) must touch only the Biller Integration module and configuration (QA4).
63:
64: | Biller | Protocol | Inquiry | Payment and finality | Timeout / status query | Notifications |
65: | --------- | ----------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------- |
66: | ElectroCo | REST/JSON | Returns bill for a valid meter number, error object otherwise | Immediate payment response; final on success/refusal | 10 s; `queryStatus(reference)` | Completion or failure |
67: | AquaCo | SOAP-style XML | Validates account first | Pays the exact validated amount; immediate final | 10 s; `queryStatus(reference)` | Completion or failure |
68: | TopUpNet | REST/JSON, non-blocking | Returns amount/fee/total | Submission is async; final by signed callback or `queryStatus(reference)` | 10 s submission timeout; callback + re-query | Pending on submission, then completion or failure |
69: | NetCo | CSV file batch | No real-time biller inquiry; amount comes from the request | Collected during the day, one file at cut-off, result file on a later day; no real-time finality | No real-time timeout; file result is authoritative; escalation at T+2 | Batch submitted, then final result |
70:
71: ## 2.5 Payment lifecycle (FR-11)
72:
73: Every payment is in exactly one state. Transitions are compare-and-set on `(payment_reference, expected_state)`; an illegal or concurrent transition is rejected and audit logged. Each accepted transition writes state history, audit record and outbox event in the **same atomic transaction** as its ledger effect.
74:
75: | State | Meaning | Funds |
76: | ----------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
77: | `Initiated` | Request accepted; idempotency record written; fee quote/version locked | None moved |
78: | `FundsHeld` | Hold ledger lines posted | Available reduced, held increased by the quoted total |
79: | `SentToBiller` | Unique reference dispatched to the adapter | Held |
80: | `Unknown` | Live biller gave no authoritative answer within 10 s | Held; bounded re-queries at +1, +5, +15 min |
81: | `PendingBatch` | NetCo request queued for the daily file; no real-time timeout | Held until result file or T+2 escalation |
82: | `Completed` | Biller success confirmed | Hold settled to clearing; fee captured; commission accrued |
83: | `Failed` | Biller refusal, validation error or reconciliation confirms no payment | Hold released; `RefundRecord(type=HOLD_RELEASE)` written; terminal unless funds were captured |
84: | `RefundRequested` | Refund awaiting support approval | Unchanged |
85: | `Refunded` | Reversing entries posted | Principal, fee and commission reversed |
86: | `Rejected` | Fraud, limit, quote or funds check failed before hold | None moved; terminal |
87:
88: | ID | From | Event | Guard | To | Effect |
89: | --- | ----------------- | --------------------------------- | ------------------------------------------------------------------------------ | -------------------- | ---------------------------------------------------------------------------------- |
90: | T1 | — | Payment accepted | Durable idempotency record inserted atomically; quote valid | `Initiated` | Payment row + history + audit + outbox |
91: | T2 | `Initiated` | Fraud/quote/funds checks pass | Allow decision; available ≥ quoted total; quote not expired | `FundsHeld` | Double-entry hold lines; daily allowance reserved |
92: | T3 | `Initiated` | Check fails or funds insufficient | Any guard fails | `Rejected` | Rejection reason returned; audit logged; no ledger line |
93: | T4 | `FundsHeld` | Adapter dispatch | Reference generated and stored | `SentToBiller` | Bill call after hold commit |
94: | T5 | `SentToBiller` | Success confirmed | Success response, valid callback or status query | `Completed` | Settle hold, capture fee, accrue commission; notify |
95: | T6 | `SentToBiller` | Explicit refusal/error | Biller decline | `Failed` | Release hold + `RefundRecord(HOLD_RELEASE)`; notify |
96: | T7 | `SentToBiller` | Timeout | Live biller only (10 s) | `Unknown` | Schedule 3 bounded re-queries; funds stay held |
97: | T8 | `SentToBiller` | NetCo enqueued | Biller is NetCo | `PendingBatch` | Schedule T+1 result pickup; funds stay held |
98: | T9 | `Unknown` | Re-query due | Attempt < 3; CAS prevents concurrent workers | `Unknown` | `queryStatus(reference)`; attempt + next-due persisted |
99: | T10 | `Unknown` | Success found | Re-query, callback or settlement file | `Completed` | Settle as T5; mark callback event consumed |
100: | T11 | `Unknown` | Refusal or no payment by T+1 | Reconciliation/support decision | `Failed` | Release as T6 |
101: | T12 | `PendingBatch` | Result file says success | Batch row matched by unique reference | `Completed` | Settle as T5 |
102: | T13 | `PendingBatch` | Result file says failure | Batch row matched | `Failed` | Release as T6 |
103: | T14 | `PendingBatch` | No result file by T+2 | Max hold reached | `Unknown` | Support escalation; funds remain held, never silently released |
104: | T15 | `Completed` | Refund requested | Within refund window; no existing open refund | `RefundRequested` | Refund request record; audit |
105: | T16 | `Failed` | Refund requested | Only if funds were actually captured (late success or reconciliation mismatch) | `RefundRequested` | Discrepancy record; otherwise respond "hold already released" and create no credit |
106: | T17 | `RefundRequested` | Support approves | Unique approval id; actor is support | `Refunded` | Reverse principal, fee and commission; notify; audit |
107: | T18 | `RefundRequested` | Support rejects | Actor is support | Prior terminal state | No money movement; notify; audit |
108:
109: Ordering rule: a callback or batch row is applied only if its event ID is not already consumed **and** the transition is legal from the current state. A stale `success` arriving after a released `Failed` payment must not settle funds; it produces a reconciliation discrepancy for support (FR-26). Terminal states are `Rejected`, `Completed`, `Failed` and `Refunded`, except for the explicit refund paths above.
110:
111: Maximum hold: live billers resolve by T+1 after the three re-queries; NetCo by T+2 business days. Unresolved holds are escalated to support with an audit record, never auto-released.
112:
113: ## 2.6 Fees, limits, promotion and commission (FR-16, FR-18, FR-24)
114:
115: | Biller / case | Service fee |
116: | ------------------------------- | -------------------------------------------------------------------------- |
117: | ElectroCo, AquaCo | 2.50 EGP flat |
118: | TopUpNet | `max(0.015 × payment amount, 1.00)` EGP |
119: | NetCo | 2.00 EGP when amount ≤ 200 EGP; otherwise 4.00 EGP |
120: | Active promotion for the biller | 0.00 EGP for the whole `[start, end]` window (Egypt local time, inclusive) |
121: | Total charged | Bill amount + service fee, rounded once at quote time |
122:
123: - Inquiry creates a **quote** containing amount, fee, total, fee-rule version and promotion ID. The quote is valid for 5 minutes (configurable). A payment must use the quoted version or re-quote with explicit customer confirmation; admin edits (FR-24) affect only quotes created after the change.
124: - Payment value limits: minimum 5.00 EGP, maximum 10,000.00 EGP per payment for all tiers. Tier daily allowances: Basic 5,000.00 EGP, Verified 30,000.00 EGP. A daily allowance is consumed when a hold is placed (including `Held`, `Unknown` and `PendingBatch`) and restored only by a release or refund, computed from ledger lines. It is enforced with an atomically locked per-customer counter, not a read-then-write query.
125: - Velocity rule (FR-19): the **6th** accepted payment attempt within a rolling 60 seconds blocks the account for 10 minutes. Idempotent retries and already-rejected attempts are excluded. The block is persisted in Core DB; Redis only caches it.
126: - Agent commission (FR-17): 40% of the collected service fee is accrued to the agent payable ledger account on `Completed`, reversed on refund. A zero-fee promotion yields zero commission.
127: - All figures are exact decimals; no floating point. Rounding mode is half-up to 2 decimal places.
128:
129: # Functional Requirements
[Output truncated. Continue reading with offset: 130]

---

## Assistant

_Thinking:_

Good. Now formulate first grilling round.

Need frame: I found problems; before writing final corrected source, need settle decisions. But skill says ask whole frontier, recommend answers. We can give a brief preamble listing problems found? The task asks output 1 list problems, 2 explain corrections, 3 produce source, 4 save. In plan mode, we can share findings now and then ask questions. That's good. But grilling says work in rounds until shared understanding, then don't act until user confirms. So Round 1 should include findings summary + questions.

Let me compile concise problem list (maybe 12 items) from analysis:

P1. Client supplies paymentRef at confirmation; spec says reference generated when request accepted (2.2) — premature/invented.
P2. Auth shown once at gateway; spec requires role checks at GW and rechecked in Core before money movement (2.3). No ownership/agent assisted check.
P3. Idempotency lookup lists payloadHash but never shows computing/comparing hash; conflict reason generic.
P4. Quote validation is a self-call, doesn't verify 5-min expiry, locked fee-rule version/promotion ID, half-up rounded total, or re-quote requirement (2.6).
P5. Fraud checks collapsed; missing min/max 5–10,000, tier daily 5,000/30,000, atomic locked counter, velocity 6th/60s → 10-min block, excluded retries/rejects (2.6).
P6. Atomicity broken: T2 shows separate ledger commit and state commit; T5/T6 show ledger lines then separate CAS commit. FR-31/C7 require one atomic commit including state, history, ledger, audit, outbox, idempotency/retry.
P7. T1 commit missing quote/version lock and reference generation; T4 message missing history/audit/outbox.
P8. AquaCo grouped with ElectroCo: no SOAP validate-then-pay-exact-amount, no separate branches for four billers.
P9. TopUpNet: callback verification not explicit (signature/nonce/timestamp at ingress + durable replay store); dedup insert split from CAS/ledger commit; no signed failure callback branch (T6); "no callback" path muddles T7/T9 and allows combined T10/T11.
P10. Unknown T+1 branch references T14 (NetCo-only) and doesn't show T11 CAS + release + RefundRecord; unresolved escalation not explicit.
P11. NetCo: enqueue order vs T8 CAS; T+2 shows "escalate" but no CAS PendingBatch→Unknown (T14); batch-submit notification shown directly rather than via outbox/worker; result application lacks event-id consumption/legal-transition check.
P12. Notifications: outbox event published after result as a separate step (should be written in each commit, relayed asynchronously); single generic notification implies alerts on Rejected/Unknown; no dedup per (event, channel) detail, no 3 retries/4 attempts explicit.
P13. CAS/ordering: no explicit expected_state, no illegal/concurrent transition rejection + audit; note exists but stale branch lacks explicit no-money-movement.
P14. Commission accrued unconditionally; spec says agent-assisted only, zero-fee promo → zero commission.
P15. Fee rules not shown anywhere (2.50 flat, 1.5%/1.00 min, 2.00/4.00 tiered, promo 0.00). Maybe notes.

Now questions. Need word each so "yes" accepts recommended answer. Keep to maybe 10 questions.

Q1: Reference generation. "Should the corrected diagram have Core generate the globally unique payment reference atomically in the T1 commit and return it to the customer, with the customer sending quoteId + biller fields + idempotencyKey (not paymentRef)?" Recommended yes.

Q2: Quote expiry / changed fee rules. "When the 5-min quote is expired or the quoted fee-rule version cannot be used, should the flow end with T3 Rejected + reason 're-quote required' (re-inquiry is a separate flow requiring fresh confirmation) rather than drawing a re-quote loop inside this diagram?" Recommended yes.

Q3: Commit representation. "Should each accepted transition be shown as a single atomic Core DB commit message listing state CAS + history + ledger lines + audit + outbox (+ idempotency/retry where applicable), with the Ledger participant called before that single commit to compute/post entries?" Hmm need think: Ledger is a module in Core Service, so double-entry lines are part of same transaction; sequence can show `PP -> Ledger : post hold lines` then `PP -> DB : commit(...)` — but if Ledger writes to DB separately, that implies separate commit. Need careful representation. Option A: one message to Ledger "prepare/post double-entry lines in current tx", then one DB commit message that includes ledger lines. Option B: single `PP -> DB` message listing all rows, with note that Ledger module supplies entries. Recommendation: Option A with explicit "in same transaction" annotations, or Option B? To avoid implying two commits, maybe show `PP -> Ledger : prepare double-entry lines (in current tx)` then `PP -> DB : T2 atomic commit: CAS + lines + history + audit + outbox + idempotency`. Need ask which representation user prefers. Recommend this. Question: "yes" accepts.

Q4: Four biller branches granularity. "Should the diagram use four explicit top-level alternatives (ElectroCo, AquaCo, TopUpNet, NetCo) with AquaCo shown as validate then pay exact validated amount, rather than a grouped live-biller branch?" Recommended yes. (Constraint mandates, but confirm.)

Q5: TopUpNet no-callback path. "Should TopUpNet show: submission accepted (state stays SentToBiller) → if no signed callback arrives, status query; if a status call times out at 10 s, T7 → Unknown then T9 re-queries; a late callback while Unknown resolves via T10; signed failure callback resolves via T6?" Recommended yes. Need note: callback can arrive any time and only first valid consumed.

Q6: Live T+1 resolution. "At T+1 for Unknown, should we show separate branches: success found → T10 Completed; refusal/no payment by reconciliation → T11 Failed with release + RefundRecord; still unresolved → escalate to support, state remains Unknown, funds held (no auto-release)?" Recommended yes.

Q7: NetCo T+2. "Should T+2 be modeled as explicit CAS PendingBatch → Unknown (T14) with support escalation/audit and funds held, followed by note that later support/reconciliation decision resolves via T10/T11?" Recommended yes.

Q8: Notifications. "Should outbox rows be written inside each transition commit and a single common tail show Outbox Relay → Notification Worker dedup per (event, channel) → SMS+push with 4 total attempts, explicitly limiting notifications to Completed, Failed, PendingBatch submission, NetCo final result (and TopUpNet pending per 2.4) and excluding Rejected/Unknown?" Hmm TopUpNet pending inclusion is another decision. Maybe split: Q8a representation, Q8b trigger set. Let's make Q8 about triggers: "Should we notify on TopUpNet submission-pending as 2.4 says, in addition to FR-22's list?" Recommendation yes. And Q9 about representation? Maybe combine.

Let's define:
Q8: "Should notifications be triggered only for Completed, Failed, PendingBatch submission, NetCo final result, and TopUpNet pending-on-submission (per 2.4), with no notification for Rejected/Unknown?" Recommended yes.
Q9: "Should the notification mechanism be shown as one common tail (outbox row in each commit → relay → worker dedup by (event, channel) → SMS+push, 4 attempts, state unaffected) rather than repeating per branch?" Recommended yes.

Q10: Agent commission. "Should commission accrual be conditional on agent-assisted payment and zero-fee promotion (0 commission), shown as `opt agent-assisted` inside each success settlement?" Recommended yes.

Q11: CAS conflict handling. "Should illegal/concurrent transition or stale callback be shown as an explicit `else` branch that rejects with audit/no money movement (and discrepancy for stale success) rather than only a note?" Recommended yes.

Q12: Fee rule detail. "Should fee rules and EGP DECIMAL(14,2)/half-up rounding be captured in notes rather than inline messages (to keep diagram readable)?" Recommendation: notes. Ask yes.

Q13: Granularity of re-query loop: T9 self-transition with attempt+nextDue in one commit; okay. Maybe combine with Q5/6.

Q14: Participant additions: "Should we keep the same 9 participants and fold Outbox Relay into the DB→Worker message label (no new participant)?" Recommendation yes. Could ask.

That's 13 questions — maybe too many but skill says relentless. We can group some. Let's aim 12. Need each question concise but with context. Ensure "yes" accepts recommendation.

Also maybe a question about saving/implementation: "Once settled, should I (after you switch agents) replace the file with the complete corrected source and validate with plantuml -checkonly?" That's a decision about next step; but we're in plan mode and can't implement. Could ask as final question in round 1: "Do you want the corrected source as a single @startuml block in the same file?" Recommendation yes. This matters for output. Add Q13.

Let's limit to 12 by merging Q13 with Q9? Eh.

Need no plan files. Just conversation. Let's write round with preamble "Findings" then questions. Format per skill with ❓ Q etc,Recommended arrow. Use numbers.

Be careful: grilling says "A question whose answer depends on another question still open in this round belongs to a later round, not this one." All these are independent enough. Q9 representation depends on Q8 triggers? Slightly: if notifications only for certain states, common tail still works with note; not strictly dependent. Fine.

Also "Finding facts is your job" — we did. Good.

Let's craft final response.

Need mention "I did not modify files" maybe. In plan mode, we shouldn't say "I will save" as action; we can say "after you confirm and switch agents, the corrected source will be written". Good.

Let's write.

I reviewed the current diagram against §2.2, §2.4, §2.5 and §2.6. I have **not** changed any files.

**Problems found (summary):**

1. Customer sends `paymentRef` at confirmation, but §2.2 says the reference is generated when the request is accepted.
2. Only one auth check is shown; §2.3 requires RBAC at the Gateway **and** rechecked in Core before money movement.
3. Idempotency names `payloadHash` but never shows hash computation/comparison; no durable Core DB vs Redis-cache distinction.
4. Quote validation is a vague self-call: no 5-minute expiry check, no locked fee-rule version/promotion ID, no single half-up rounded total, no re-quote rule.
5. Fraud checks are collapsed: missing 5–10,000 EGP bounds, 5,000/30,000 tier daily allowances, atomic per-customer counter, 6th-in-60s → 10-minute durable block with retries/rejects excluded.
6. Atomicity is broken: T2 shows a ledger commit and a separate state commit; T5/T6 show ledger lines, then a separate CAS commit. FR-31/C7 require one atomic commit per transition.
7. T1 omits quote/version lock and reference generation; T4 omits history/audit/outbox.
8. ElectroCo and AquaCo are grouped; AquaCo's SOAP **validate → pay exact validated amount** sequence is missing. Four billers are not modeled distinctly.
9. TopUpNet: callback verification (signature/nonce/timestamp + durable replay store) is implicit; dedup insert is split from the CAS commit; no signed **failure** callback → T6; the "no callback" path merges T7 and T9 and writes a combined T10/T11 result.
10. The live timeout branch says `T11/T14` — T14 is NetCo-only. No explicit T11 CAS + release + `RefundRecord(HOLD_RELEASE)`; unresolved T+1 escalation is vague.
11. NetCo: enqueue is shown after the T8 CAS; T+2 says "escalate" but omits the explicit `PendingBatch → Unknown` CAS (T14); batch-submit notification bypasses the outbox; result-row consumption/legal-transition check is missing.
12. Outbox event is published as a separate post-result step instead of being written in each transition commit; one generic notification implies alerts on `Rejected`/`Unknown`, which §2.5/FR-22 don't require.
13. CAS is labeled but `expected_state`, illegal/concurrent rejection + audit, and no-money-movement on stale events are not explicit.
14. 40% commission is accrued unconditionally; §2.6 restricts it to agent-assisted payments and zero fee → zero commission.
15. Fee rules (2.50 flat, 1.5%/1.00 min, 2.00/4.00, promo 0.00) and EGP DECIMAL(14,2)/half-up conventions are absent.

These settle most of the correction itself. The remaining choices are presentation/scope decisions that are yours to make:

❓ **Q1 - Payment reference ownership**: Should Core generate the globally unique `paymentRef` atomically in the T1 commit and return it, with the customer sending only `quoteId`, biller fields and `idempotencyKey`? This matches §2.2 ("generated when the request is accepted") and removes the current client-supplied-reference invention.

➡️ Yes — generate at T1, return it in the response; the customer never supplies it.

---

❓ **Q2 - Expired or unusable quote**: Should an expired 5-minute quote or unusable quoted fee-rule version end in `T3 → Rejected` with reason `re-quote required` (fresh inquiry + fresh confirmation is a separate flow), rather than drawing a re-quote loop inside this diagram?

➡️ Yes — reject at T3 with `re-quote required`; keep re-inquiry out of scope.

---

❓ **Q3 - Representing the atomic commit**: Should each accepted transition be drawn as (a) a Ledger call labelled `post double-entry lines in current transaction`, followed by (b) one Core DB commit message listing CAS on `(paymentRef, expectedState)` + state + history + ledger lines + audit + outbox (+ idempotency/retry state where applicable) — instead of separate ledger and state commits?

➡️ Yes — one atomic commit message per transition, with ledger preparation explicitly "in current transaction".

---

❓ **Q4 - Biller branch granularity**: Should the diagram use four explicit alternatives — ElectroCo (REST/JSON immediate), AquaCo (SOAP/XML validate → pay exact validated amount), TopUpNet (async submission + signed callback), NetCo (daily CSV + delayed result file) — instead of the current grouped "live biller" branch?

➡️ Yes — four explicit branches; this is required by your constraints.

---

❓ **Q5 - TopUpNet finality path**: Should TopUpNet show: non-blocking submission accepted (state stays `SentToBiller`, funds held) → if no signed callback arrives, `queryStatus(reference)` → a 10-second status timeout gives `T7 → Unknown` with 1/5/15-minute re-queries; a late valid callback while `Unknown` resolves via `T10`, and a signed failure callback resolves via `T6`?

➡️ Yes — model all three: success callback, failure callback, timeout → Unknown → re-query.

---

❓ **Q6 - Live T+1 resolution**: Should the `Unknown` path end with three explicit branches: success found → `T10 → Completed`; refusal/no payment by T+1 reconciliation → `T11 → Failed` with hold release + `RefundRecord(HOLD_RELEASE)`; still unresolved → support escalation with audit, state remains `Unknown`, funds held, no auto-release?

➡️ Yes — replace the current `T11/T14` mixed message with those branches.

---

❓ **Q7 - NetCo T+2**: Should T+2 be modeled as an explicit `CAS PendingBatch → Unknown (T14)` with support escalation, audit and funds still held, plus a note that a later support/reconciliation decision resolves it via `T10`/`T11`?

➡️ Yes — show the real T14 transition, not just an "escalate" note.

---

❓ **Q8 - Which states notify**: Should notifications be limited to `Completed`, `Failed`, `PendingBatch` submission, NetCo final result, and TopUpNet pending-on-submission (per §2.4), with **no** notification for `Rejected` or `Unknown`?

➡️ Yes — follow §2.4/FR-22's event list exactly; exclude `Rejected`/`Unknown`.

---

❓ **Q9 - Notification mechanics**: Should one common tail show the outbox row (written in each commit) → Outbox Relay → Notification Worker dedup per `(event, channel)` → SMS + push with 4 total attempts and no payment-state change, rather than repeating notification steps inside every branch?

➡️ Yes — one common tail, with each commit's outbox row explicitly listed.

---

❓ **Q10 - Agent commission**: Should fee capture be shown with an `opt agent-assisted` block that accrues 40% of the collected service fee only for agent-assisted payments, and states that a zero-fee promotion yields zero commission?

➡️ Yes — conditional commission, zero under promotion.

---

❓ **Q11 - CAS conflicts and stale events**: Should stale/duplicate callbacks and illegal or concurrent transitions be shown in explicit `else` branches that consume no money, audit the rejection, and create a reconciliation discrepancy for a stale success after `Failed` — not merely described in a note?

➡️ Yes — explicit rejection branches plus the existing note.

---

❓ **Q12 - Fee-rule detail placement**: Should the exact fee formulas and EGP DECIMAL(14,2)/half-up rounding live in notes (rather than inline on every message), while quote validation explicitly names `amount, fee, total, fee-rule version, promotion ID` and the 5-minute window?

➡️ Yes — concise notes for formulas, explicit fields in the validation message.

---

❓ **Q13 - File shape**: Should the corrected output be a single `@startuml ... @enduml` block replacing the entire current `docs/design/seq-pay-a-bill.puml`, then validated with `plantuml -checkonly`?

➡️ Yes — one complete replacement file, syntax-checked.

---

Answer yes/accepted or give your preferred alternative for each. Once we're aligned, you'll need to switch agents — I can't write the file in Plan mode.

---

## User

your knowledge is correct update the file

---

## Assistant

_Thinking:_

User confirmed "your knowledge is correct update the file". Need implement: produce complete corrected PlantUML source, save to docs/design/seq-pay-a-bill.puml, validate. Need also output problems list + corrections briefly + complete source (task asks output 1-4). Need create high-quality diagram incorporating all recommendations.

Let's design final diagram carefully.

Participants (9):

```
actor Customer
participant "API Gateway" as GW
participant "Core Service" as Core
participant "Payment Processing" as PP
participant "Wallet / Ledger" as Ledger
database "Core Database" as DB
participant "Biller Integration Hub" as Hub
participant "External Biller\nElectroCo / AquaCo / TopUpNet / NetCo" as Biller
participant "Notification Worker" as Notify
```

Maybe add note about Webhook Ingress inside GW; Outbox Relay inside DB->Notify label.

Need maybe use `box`? Not necessary. Keep simple.

Structure:

1. Authentication/authorization and idempotency

```
== 1. Confirm, authenticate, authorize, and check idempotency ==

Customer -> GW : confirmPayment(quoteId, billerFields, idempotencyKey)
GW -> GW : verify 2FA session token + default-deny RBAC (actor owns wallet or assisted-agent role)
GW -> Core : route authorized pay(request, quoteId, idempotencyKey)
Core -> Core : recheck role + actor/owner scope before money movement
Core -> PP : pay(request, quoteId, idempotencyKey, actorId)
PP -> PP : compute payloadHash = hash(endpoint, billerFields, quoteId, amount)
PP -> DB : lookup (actorId, endpoint, key) - authoritative in Core DB (Redis cache only)

alt existing key, stored hash == payloadHash
    DB --> PP : stored response
    PP --> Core : original result
    Core --> GW : original result
    GW --> Customer : original status - no new charge
else existing key, stored hash != payloadHash
    DB --> PP : conflict reason
    PP --> Core : conflict
    Core --> GW : conflict
    GW --> Customer : error - key reuse with different payload rejected
else no record
    DB --> PP : none
```

Wait "Redis cache only" - could add note. Fine.

2. Quote validation + T1:

```
== 2. Validate quoted payment and open Initiated (T1) ==

PP -> DB : read quote(quoteId): amount, fee, total, fee-rule version, promotion ID, createdAt
DB --> PP : quote (locked fee version + promotion)
PP -> PP : validate Egypt-local 5-min window, actor scope, quote total = half-up rounded bill + fee
alt quote expired / version unusable
   PP -> DB : T3 CAS Initiated?
```

Careful: T1 is the transition to Initiated, and T2 guard includes "quote not expired". T1 guard says "quote valid". So quote validation must occur before T1! Right: T1 guard "quote valid" — so if quote invalid, there is no Initiated payment and no T3 transition (T3 is Initiated->Rejected). Hmm! Need think.

Spec: T1 — from — to Initiated, guard "Durable idempotency record inserted atomically; quote valid". T2 — Initiated -> FundsHeld, guard "Allow decision; available ≥ quoted total; quote not expired". T3 — Initiated -> Rejected, "Any guard fails". State Rejected meaning "Fraud, limit, quote or funds check failed before hold". So quote failure before hold maps to T3, which requires state Initiated. But T1 guard says quote valid. Contradiction? Could interpret "quote valid" at T1 as quote exists/well-formed, and "quote not expired" rechecked at T2. To avoid inventing transitions, design: validate quote existence/structure before T1; if quote invalid (missing/mismatched actor) -> reject at API before any transition? But Rejected state requires a payment row... Hmm.

Better: treat T1 as acceptance of request with durable idempotency record and quote reference locked. Quote validity check (expiry) is part of T2 guard; if it fails, T3 Initiated -> Rejected. This is consistent with T2 guard "quote not expired" and T3 "any guard fails". T1 guard "quote valid" can be read as quote reference valid/exists at acceptance. So sequence:

- PP reads quote, checks it exists and belongs to actor, contains amount/fee/total/version/promo; lock version.
- T1 commit: generate paymentRef, insert payment row with state Initiated, quote/version locked, idempotency record with payload hash, history, audit, outbox — all one commit.
- Then T2 checks: fraud/limits/velocity, quote not expired (5-min), available >= quoted total. If any fails -> T3 CAS Initiated->Rejected + reason + history + audit + outbox, no ledger line.

That resolves Q2: expired quote -> T3 Rejected with re-quote required. Good.

Need show quote fields in validation message.

T1:

```
    PP -> Ledger : (no funds moved - Initiated)
```

No, skip.

```
    PP -> DB : T1 atomic commit: generate paymentRef; CAS to Initiated; quote + fee-rule version + promotion ID locked; payment + history + audit + outbox + idempotency(paymentRef, payloadHash)
    DB --> PP : Initiated, paymentRef
```

Wait CAS from no state — "CAS to Initiated" fine. Could say `insert payment (state Initiated)`.

Need show idempotency record inserted atomically with payment commit. Good.

3. T2/T3 checks and hold:

```
== 3. Fraud/limit/quote/funds checks and hold (T2 / T3) ==

PP -> PP : run Fraud Check Pipeline in order:
PP -> DB : blocked-account check (durable block state)
PP -> DB : amount/tier limits: 5.00-10,000.00 EGP; daily Basic 5,000 / Verified 30,000; atomically locked per-customer counter
PP -> DB : velocity: 6th accepted attempt in rolling 60 s -> durable 10-min block; retries/rejects excluded
PP -> Ledger : available = credits - debits - active holds; check available >= quoted total
Ledger --> PP : available / held (ledger-derived)
PP -> PP : recheck quote not expired (Egypt local, 5 min)
```

Maybe simplify with a few messages. Need avoid too many DB round trips? Fine.

```
alt any guard fails (blocked, limits, velocity, quote expired, funds insufficient)
    PP -> DB : T3 CAS (paymentRef, Initiated) -> Rejected + reason + history + audit + outbox (no ledger line)
    PP --> Core : Rejected (reason; re-quote required if quote expired)
    Core --> GW : Rejected
    GW --> Customer : Rejected + reason; no funds moved
else all guards pass
    PP -> Ledger : prepare double-entry hold lines for quotedTotal in current transaction
    Ledger --> PP : hold lines (wallet -> hold, EGP DECIMAL(14,2) exact)
    PP -> DB : T2 atomic commit: CAS (paymentRef, Initiated)->FundsHeld; hold lines; reserve daily allowance (locked counter); history; audit; outbox; idempotency update
    ...
```

Need mention daily allowance restored only by release/refund computed from ledger lines, note later.

4. T4 dispatch:

```
== 4. Dispatch to biller after hold commit (T4) ==

PP -> DB : T4 atomic commit: CAS (paymentRef, FundsHeld)->SentToBiller using stored paymentRef; history + audit + outbox
PP -> Hub : pay(biller, service, paymentRef, quotedTotal)
Hub -> Hub : select adapter + per-biller resilience guard (10 s for live billers, none for NetCo)
```

Need note reference reused in every biller call/callback/ledger line/audit/support lookup.

5. Four branches.

Branch A ElectroCo:

```
alt ElectroCo - REST/JSON, immediate final response
    Hub -> Biller : pay(reference, amount) - REST/JSON
    alt success / refusal
        Biller --> Hub : immediate final response (success or refusal)
        Hub --> PP : result (success or refusal)
        alt success
            PP -> Ledger : prepare settle: clear hold to clearing, capture service fee (2.50), accrue 40% commission if agent-assisted
            Ledger --> PP : settlement lines
            PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller)->Completed; settlement lines; fee capture; commission if agent; history; audit; outbox; mark callback/event consumed if any
            PP --> Core : Completed
        else refusal
            PP -> Ledger : prepare releaseHold(reference) - reverse hold, no second credit
            Ledger --> PP : release lines
            PP -> DB : T6 atomic commit: CAS -> Failed; release lines; RefundRecord(type=HOLD_RELEASE); history; audit; outbox
            PP --> Core : Failed
        end
    else no authoritative answer within 10 s
        Biller --x Hub : timeout
        Hub --> PP : timeout
        PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller)->Unknown; schedule 3 re-queries; history; audit; outbox; retry state
        PP --> Core : Unknown (funds held)
        ... common unknown block ...
    end
```

But we need common Unknown handling for ElectroCo, AquaCo, TopUpNet timeouts. To avoid duplication, could factor into a `group Unknown resolution` after the four branches? Sequence diagrams can't easily jump. Could use note: "Unknown resolution below applies to all live billers" and then after the four top-level alt block, show common Unknown resolution with `opt payment state is Unknown`. That's cleaner than repeating inside each branch. Need ensure diagram still shows Unknown after 10s timeout with re-queries at 1/5/15. We can show T7 in each live branch (3 lines) then a common `== 6. Unknown resolution (live billers) ==` section after branches with loop. That reduces duplication.

But then TopUpNet branch also can enter Unknown; common section covers. NetCo T14 -> Unknown too, but NetCo has no re-query; note says T14 Unknown handled by support/reconciliation, not queryStatus. Need separate handling. Common Unknown section can have `alt live biller Unknown` with loop T9 and T+1, and `else NetCo T14 Unknown` with support decision. Good.

Let's restructure:

Branches top-level:

- ElectroCo: success/refusal/timeout (T5/T6/T7)
- AquaCo: SOAP validate account first, then pay exact validated amount; success/refusal/timeout (T5/T6/T7). Need show validation error -> T6 Failed with release.
- TopUpNet: submission accepted; callback success/failure; timeout path T7. Need callback verification at GW before Hub.
- NetCo: T8 CAS to PendingBatch then enqueue; batch submit; result file success/failure T12/T13; T14 CAS PendingBatch->Unknown.

Then common sections:

- `== 6. Unknown resolution (live billers: ElectroCo / AquaCo / TopUpNet) ==` with loop 1/5/15 T9, T10/T11, T+1.
- `== 7. T+2 NetCo escalation ==`? Actually T14 handled in NetCo branch; can note subsequent resolution there, or include in common `Unknown` section as `else NetCo (T14) - no queryStatus; support/reconciliation applies T10/T11`. Good.
- `== 8. Notifications and response ==` common tail.

Concern: callbacks can arrive from TopUpNet while state Unknown; common Unknown section handles T10 from callback. Fine.

Need ensure per-branch result handling includes outbox rows in commits; notification tail handles actual sends.

NetCo branch details:

```
else NetCo - CSV batch, no real-time inquiry or timeout
    PP -> Hub : enqueue(paymentRef, amount) - unique reference
    Hub --> PP : enqueued for daily file
    PP -> DB : T8 atomic commit: CAS (paymentRef, SentToBiller)->PendingBatch; schedule T+1 result pickup and T+2 deadline; history; audit; outbox; retry state
    Hub -> Biller : add row; send one CSV file at Egypt-local cut-off
    Biller --> Hub : batch accepted (no real-time finality)
    Hub --> PP : batch submitted event -> outbox notification
    alt result file at T+1 reports success for reference
        Biller --> Hub : result file: success for paymentRef
        Hub -> DB : consume batch row event ID; verify legal transition (PendingBatch)
        Hub --> PP : success result
        PP -> Ledger : prepare settle (hold -> clearing + fee + commission if agent)
        PP -> DB : T12 atomic commit: CAS (paymentRef, PendingBatch)->Completed; settle lines; fee; commission; history; audit; outbox
...
    else no result file by T+2
        PP -> DB : T14 atomic commit: CAS (paymentRef, PendingBatch)->Unknown; T+2 support escalation; history; audit; outbox; retry state; funds stay held
        PP --> Core : Unknown (escalated, funds held)
    end
```

Need result file failure T13 with release + RefundRecord. Also duplicate/illegal batch row branch:

```
    else duplicate or stale batch row
        Hub -> DB : event ID already consumed / transition illegal
        Hub -> DB : audit rejection + reconciliation discrepancy (no money movement)
    end
```

But alt already has success/failure/no-file; add `else duplicate/stale row` maybe within result file alt. Could add note instead to avoid overcomplication, but Q11 says explicit else. We'll include in callback branch and a generic note for batch rows.

TopUpNet branch details:

```
else TopUpNet - REST/JSON non-blocking, final by callback or queryStatus
    Hub -> Biller : submit payment (reference, amount) - 10 s submission timeout
    Biller --> Hub : accepted - pending, no final answer
    Hub --> PP : submission accepted; state remains SentToBiller, funds held
    Biller -> GW : signed callback (biller, event_id, signature, nonce, timestamp)
    GW -> DB : verify signature, nonce freshness, timestamp; durable replay check
    alt valid and first occurrence
        GW -> Hub : forward verified callback
        Hub -> PP : callback result (success or failure)
        alt success
            PP -> Ledger : prepare settle...
            PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller)->Completed; settle lines; fee; commission if agent; mark event consumed; history; audit; outbox
            PP --> Core : Completed
        else failure
            PP -> Ledger : prepare releaseHold...
            PP -> DB : T6 atomic commit: CAS -> Failed; release lines; RefundRecord(HOLD_RELEASE); mark event consumed; history; audit; outbox
            PP --> Core : Failed
        end
    else replay / invalid signature / stale after terminal
        GW -> DB : ignore; audit; flag reconciliation discrepancy
        Biller --x?
    end
    opt no callback received - status query path
        PP -> Hub : queryStatus(paymentRef)
        Hub -> Biller : queryStatus(reference)
        Biller --> Hub : status or timeout
        alt final status success
            ... T5 CAS
        else final status failure
            ... T6 CAS
        else 10 s status timeout
            PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller)->Unknown; schedule 1/5/15 re-queries; history; audit; outbox; retry state
            PP --> Core : Unknown (funds held)
        end
    end
```

Problem: callback could arrive after T7 Unknown; then T10 applies, not T5. Need note: "if state is Unknown when a valid callback arrives, apply T10/T11 in section 6 instead". In TopUpNet branch, guard for T5 is "state SentToBiller". Need include CAS expected_state SentToBiller; if state changed to Unknown, CAS fails and callback processed via T10 (common section). Good. Add note.

Also callback verification: Webhook Ingress at GW verifies and forwards; spec says Webhook Ingress verifies signature, nonce, timestamp; durable `(biller,event_id)` dedup in Core DB is authoritative. We show GW -> DB verify replay, then Hub -> PP, and in commit mark event consumed. Good.

AquaCo branch:

```
else AquaCo - SOAP-style XML, validate then pay exact validated amount
    Hub -> Biller : validateAccount(accountRef) - SOAP/XML
    Biller --> Hub : validation result (validated amount or error)
    alt validation error
        Hub --> PP : validation error (explicit refusal)
        PP -> Ledger : prepare releaseHold(reference) ...
        PP -> DB : T6 atomic commit...
        PP --> Core : Failed
    else account validated
        Hub -> Biller : pay(paymentRef, validatedAmount) - SOAP/XML
        Biller --> Hub : immediate final response (success or refusal)
        ... T5/T6/T7 ...
    end
```

Timeout branch for AquaCo: need T7 with common Unknown. Could add `else no answer within 10 s` nested in success/refusal alt. To avoid massive duplication, maybe define a `group` for common live-result handling? PlantUML sequence has `group` frames but no reusable macros easily. Could use `!define` macros? PlantUML supports preprocessor `!function` / `!definelong` maybe. But keep straightforward; duplication acceptable.

To reduce duplication, we can create a note "Live result handling (T5/T6/T7) below is identical for ElectroCo and AquaCo" and show each branch with compact messages:
ElectroCo branch:

```
    Hub -> Biller : pay(reference, amount) - REST/JSON
    Biller --> Hub : immediate final response
    Hub --> PP : authoritative success/refusal
    alt success
        PP -> Ledger : prepare settle...
        PP -> DB : T5 atomic commit...
        PP --> Core : Completed
    else refusal
        ...
        T6 ...
    end
    opt no authoritative answer within 10 s
        Biller --x Hub : timeout
        Hub --> PP : timeout
        PP -> DB : T7 atomic commit...
        PP --> Core : Unknown
    end
```

Note: using `opt` for timeout means it's optional path; fine. But success/refusal alt assumes response arrived; timeout opt conflicts logically. Could use `alt immediate answer` wrapping response and nested success/refusal, `else timeout` with T7. That's more correct. We'll do that for ElectroCo and AquaCo.

Unknown common section:

```
== 6. Unknown resolution - live billers (ElectroCo / AquaCo / TopUpNet) ==

opt payment is Unknown (T7, funds held)
    loop re-query due at +1, +5, +15 min (attempt < 3)
        PP -> Hub : queryStatus(paymentRef)
        Hub -> Biller : queryStatus(reference)
        Biller --> Hub : status
        Hub --> PP : status
        alt success found (re-query or callback)
            PP -> Ledger : prepare settle...
            PP -> DB : T10 atomic commit: CAS (paymentRef, Unknown)->Completed; settle lines; fee; commission if agent; mark callback event consumed; history; audit; outbox
            PP --> Core : Completed
        else refusal found
            PP -> Ledger : prepare releaseHold...
            PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown)->Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
            PP --> Core : Failed
        else still unknown
            PP -> DB : T9 atomic commit: CAS (paymentRef, Unknown)->Unknown with attempt+1 and nextDue; history; audit; retry state (funds stay held)
        end
    end
    alt no payment confirmed by T+1 reconciliation / support decision
        PP -> Ledger : prepare releaseHold... (if T11 reached) -- already above
        PP -> DB : T11 ...
    else still unresolved at T+1
        PP -> DB : escalation record: audit, funds remain held, no auto-release
    end
end
```

But T11 already inside loop on refusal found; T+1 no-payment-by-reconciliation also T11. Need avoid duplicate T11 commit. Could restructure loop to only T9/T10/T11-on-refusal, then after loop separate T+1 reconciliation block:

```
    loop at 1/5/15
        ...
        alt success -> T10
        else explicit refusal -> T11
        else still unknown -> T9
        end
    end
    opt T+1 reconciliation: no success found
        PP -> Ledger : prepare release...
        PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown)->Failed ...
    end
    opt T+1 still unresolved
        PP -> DB : support escalation + audit; state Unknown; funds held
    end
```

But if loop already transitioned to Completed/Failed, later opts wouldn't apply; we can add guards in labels: `opt still Unknown at T+1`. Fine.

Need include callback while Unknown triggers T10/T11: add note in loop alt "re-query, callback or settlement file".

NetCo T14 Unknown is not handled by queryStatus; add note in Unknown section:

```
note over PP, DB
  T14 NetCo Unknown is support-owned: no queryStatus; resolve via T10/T11 after support or settlement decision. Funds stay held.
end note
```

Could put in NetCo branch instead.

Notification tail:

```
== 7. Outbox relay, notifications and response ==

DB --> Notify : Outbox Relay publishes events written by the commits above
Notify -> Notify : dedup per (event, channel); create SMS + push tasks
Notify -> Customer : SMS + push for Completed / Failed / PendingBatch / NetCo final result / TopUpNet pending
opt gateway failure
    Notify -> Notify : retry 3 times (4 attempts) with backoff; mark undelivered; payment state unchanged
end
Core --> GW : resolved or pending state + paymentRef
GW --> Customer : response: state + paymentRef
```

Need note that no notification for Rejected/Unknown.

Wait: for Rejected branch, response already returned earlier. For common tail, Core --> GW again would duplicate. We can frame the tail as "for accepted payments" and note early returns for idempotency/conflict/rejection. Add `== 7. ... ==` with note. Acceptable.

Need notes at end covering:

- Money/quote: EGP DECIMAL(14,2), half-up once at quote, same total for inquiry/hold/settlement/refund/audit; quote fields; 5-min Egypt local; admin edits only later quotes (Q12).
- Atomic commit/CAS: FR-31/C7; CAS (paymentRef, expectedState); illegal/concurrent rejected + audit; event ID consumed + legal transition (Q11).
- Fees/limits/velocity/commission (Q12).
- Reference reuse & ledger derivation.
- Bounded holds.

Need keep diagram valid. Let's write carefully, then validate with plantuml -checkonly and render.

Potential PlantUML syntax concerns:

- `alt` inside `alt` okay.
- `opt` inside `loop` okay.
- `note over` okay.
- `\n` in participant labels okay.
- Message text with parentheses, commas, `->`? Avoid `->` inside text (could confuse? Usually fine after colon). Use words.
- Use `==` separators inside blocks okay (validated earlier).
- `Biller --x Hub : timeout` valid.
- `PP -> PP : ...` self messages fine.
- Need avoid `end` mismatch. Count blocks carefully.

Let me write full file in one write. I'll draft with indentation to track blocks.

Draft:

```
@startuml seq_pay_a_bill
title Sequence Diagram - Pay a Bill (FR-9, FR-11..FR-14, FR-22, FR-29, FR-31)

actor Customer
participant "API Gateway" as GW
participant "Core Service" as Core
participant "Payment Processing" as PP
participant "Wallet / Ledger" as Ledger
database "Core Database" as DB
participant "Biller Integration Hub" as Hub
participant "External Biller\nElectroCo / AquaCo / TopUpNet / NetCo" as Biller
participant "Notification Worker" as Notify

== 1. Confirm, authenticate, authorize, and check idempotency ==

Customer -> GW : confirmPayment(quoteId, billerFields, idempotencyKey)
GW -> GW : validate 2FA session token and default-deny RBAC (owner or assisted agent)
GW -> Core : route pay(request, quoteId, idempotencyKey, actorId)
Core -> Core : recheck role and actor/owner scope before any money movement
Core -> PP : pay(request, quoteId, idempotencyKey, actorId)
PP -> PP : compute payloadHash over (actorId, endpoint, billerFields, quoteId)
PP -> DB : lookup idempotency (actorId, endpoint, key) in Core DB; Redis is cache only

alt existing key and stored hash equals payloadHash
    DB --> PP : stored response (paymentRef, state, reason)
    PP --> Core : original result
    Core --> GW : original result
    GW --> Customer : original status - no duplicate charge or biller call
else existing key and stored hash differs
    DB --> PP : clear conflict reason
    PP --> Core : conflict
    Core --> GW : conflict
    GW --> Customer : error - key reuse with different payload rejected
else no durable record
    DB --> PP : none

    == 2. Validate quote and open Initiated (T1) ==

    PP -> DB : read quote(quoteId): amount, fee, total, fee-rule version, promotion ID, createdAt
    DB --> PP : quote with locked fee-rule version and promotion ID
    PP -> PP : verify actor scope, exact EGP DECIMAL(14,2) amounts and half-up rounded total
    PP -> DB : T1 atomic commit: generate paymentRef; insert payment in Initiated; lock quote version; payment + history + audit + outbox + idempotency(record with payloadHash)
    DB --> PP : paymentRef, Initiated

    == 3. Fraud, limits, quote expiry and funds checks (T2 / T3) ==

    PP -> DB : blocked-account filter (durable block state)
    PP -> DB : amount filter 5.00-10,000.00 EGP; tier daily 5,000 / 30,000 via atomically locked per-customer counter
    PP -> DB : velocity filter: 6th accepted attempt in rolling 60 s blocks 10 min; retries and rejected attempts excluded
    PP -> Ledger : get ledger-derived available and held; check available >= quoted total
    Ledger --> PP : available, held
    PP -> PP : recheck quote not expired (Egypt-local 5-minute window)

    alt any guard fails (blocked, limit, velocity, expired quote, insufficient funds)
        PP -> DB : T3 atomic commit: CAS (paymentRef, Initiated) -> Rejected; reason; history; audit; outbox; no ledger line
        PP --> Core : Rejected (reason; re-quote required if quote expired)
        Core --> GW : Rejected
        GW --> Customer : Rejected with reason - no funds moved
    else all guards pass
        PP -> Ledger : prepare double-entry hold lines for quotedTotal in current transaction
        Ledger --> PP : hold lines (wallet debited, hold credited, exact EGP DECIMAL(14,2))
        PP -> DB : T2 atomic commit: CAS (paymentRef, Initiated) -> FundsHeld; hold lines; reserve daily allowance on locked counter; history; audit; outbox; idempotency update

        == 4. Dispatch after both commits (T4) ==

        PP -> DB : T4 atomic commit: CAS (paymentRef, FundsHeld) -> SentToBiller using stored paymentRef; history; audit; outbox
        PP -> Hub : pay(biller, service, paymentRef, quotedTotal)
        Hub -> Hub : select adapter and resilience guard (10 s timeout for live billers, none for NetCo)

        alt ElectroCo - REST/JSON, immediate final response
            Hub -> Biller : pay(reference, amount) - REST/JSON
            alt authoritative answer received
                Biller --> Hub : immediate final response
                Hub --> PP : success or explicit refusal
                alt success
                    PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% commission if agent-assisted
                    Ledger --> PP : double-entry settlement lines
                    PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox
                    PP --> Core : Completed
                else explicit refusal
                    PP -> Ledger : prepare releaseHold(reference) - reverse hold, never a second credit
                    Ledger --> PP : release lines
                    PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                    PP --> Core : Failed
                end
            else no authoritative answer within 10 s
                Biller --x Hub : timeout
                Hub --> PP : timeout
                PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state
                PP --> Core : Unknown - funds held
            end
        else AquaCo - SOAP-style XML, validate before exact payment
            Hub -> Biller : validateAccount(accountRef) - SOAP/XML
            Biller --> Hub : validated amount or validation error
            alt validation error
                Hub --> PP : explicit validation refusal
                PP -> Ledger : prepare releaseHold(reference)
                Ledger --> PP : release lines
                PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                PP --> Core : Failed
            else account validated
                Hub -> Biller : pay(paymentRef, validatedAmount) - SOAP/XML
                alt authoritative answer received
                    Biller --> Hub : immediate final response
                    Hub --> PP : success or explicit refusal
                    alt success
                        PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% commission if agent-assisted
                        Ledger --> PP : double-entry settlement lines
                        PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox
                        PP --> Core : Completed
                    else explicit refusal
                        PP -> Ledger : prepare releaseHold(reference)
                        Ledger --> PP : release lines
                        PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                        PP --> Core : Failed
                    end
                else no authoritative answer within 10 s
                    Biller --x Hub : timeout
                    Hub --> PP : timeout
                    PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state
                    PP --> Core : Unknown - funds held
                end
            end
        else TopUpNet - REST/JSON non-blocking, final by signed callback or queryStatus
            Hub -> Biller : submit payment (paymentRef, amount) - 10 s submission timeout
            Biller --> Hub : accepted - pending, no final answer
            Hub --> PP : submission accepted - state stays SentToBiller, funds held
            Biller -> GW : signed callback (biller, event_id, signature, nonce, timestamp)
            GW -> DB : verify signature, nonce freshness, timestamp and durable replay store
            alt valid first occurrence and transition legal from SentToBiller
                GW -> Hub : forward verified callback
                Hub --> PP : callback result
                alt success callback
                    PP -> Ledger : prepare settle: hold to clearing, capture max(1.5%, 1.00 EGP) fee, accrue commission if agent-assisted
                    Ledger --> PP : double-entry settlement lines
                    PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission if agent; consume event ID; history; audit; outbox
                    PP --> Core : Completed
                else failure callback
                    PP -> Ledger : prepare releaseHold(reference)
                    Ledger --> PP : release lines
                    PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); consume event ID; history; audit; outbox
                    PP --> Core : Failed
                end
            else replay, bad signature or stale after terminal state
                GW -> DB : ignore event; audit rejection; flag reconciliation discrepancy (no money movement)
            end
            opt no callback and status queried
                PP -> Hub : queryStatus(paymentRef)
                Hub -> Biller : queryStatus(reference)
                alt final success
                    Biller --> Hub : success
                    Hub --> PP : success
                    PP -> Ledger : prepare settle: clear hold, capture fee and commission if agent-assisted
                    PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission; history; audit; outbox
                    PP --> Core : Completed
                else final refusal
                    Biller --> Hub : refusal
                    Hub --> PP : refusal
                    PP -> Ledger : prepare releaseHold(reference)
                    PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                    PP --> Core : Failed
                else status call times out at 10 s
                    Biller --x Hub : timeout
                    Hub --> PP : timeout
                    PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state
                    PP --> Core : Unknown - funds held
                end
            end
        else NetCo - CSV batch, no real-time inquiry or timeout
            PP -> Hub : enqueue(paymentRef, amount)
            Hub --> PP : enqueued for Egypt-local cut-off
            PP -> DB : T8 atomic commit: CAS (paymentRef, SentToBiller) -> PendingBatch; schedule T+1 result pickup and T+2 deadline; history; audit; outbox; retry state - funds stay held
            Hub -> Biller : add row and send one CSV file at cut-off
            Biller --> Hub : batch accepted - no real-time finality
            Hub --> PP : batch submitted event outbox notification
            alt result file at T+1 has row matching paymentRef
                Biller --> Hub : result file row (success or failure)
                Hub -> DB : consume batch event ID and verify legal transition from PendingBatch
                alt result success
                    Hub --> PP : success
                    PP -> Ledger : prepare settle: clear hold, capture 2.00 or 4.00 EGP fee, commission if agent-assisted
                    Ledger --> PP : double-entry settlement lines
                    PP -> DB : T12 atomic commit: CAS (paymentRef, PendingBatch) -> Completed; settle lines; fee; commission; history; audit; outbox
                    PP --> Core : Completed
                else result failure
                    Hub --> PP : failure
                    PP -> Ledger : prepare releaseHold(reference)
                    Ledger --> PP : release lines
                    PP -> DB : T13 atomic commit: CAS (paymentRef, PendingBatch) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                    PP --> Core : Failed
                else duplicate or stale row
                    Hub -> DB : event ID consumed or transition illegal - ignore, audit, flag discrepancy (no money movement)
                end
            else no result file by T+2
                PP -> DB : T14 atomic commit: CAS (paymentRef, PendingBatch) -> Unknown; support escalation; history; audit; outbox; retry state - funds remain held
                PP --> Core : Unknown - escalated, no auto-release
            end
        end

        == 5. Unknown resolution - live billers (ElectroCo / AquaCo / TopUpNet) ==

        opt state is Unknown after T7, funds held
            loop re-query due at +1, +5 and +15 minutes (attempt < 3, CAS)
                PP -> Hub : queryStatus(paymentRef)
                Hub -> Biller : queryStatus(reference)
                Biller --> Hub : status
                Hub --> PP : status result
                alt success found by re-query, callback or settlement file
                    PP -> Ledger : prepare settle: clear hold, capture fee and commission if agent-assisted
                    Ledger --> PP : double-entry settlement lines
                    PP -> DB : T10 atomic commit: CAS (paymentRef, Unknown) -> Completed; settle lines; fee; commission; consume callback event ID; history; audit; outbox
                    PP --> Core : Completed
                else explicit refusal found
                    PP -> Ledger : prepare releaseHold(reference)
                    Ledger --> PP : release lines
                    PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                    PP --> Core : Failed
                else still unknown
                    PP -> DB : T9 atomic commit: CAS (paymentRef, Unknown) -> Unknown with attempt+1 and nextDue; history; audit; retry state - funds stay held
                end
            end
            opt still Unknown at T+1 with no payment confirmed
                PP -> Ledger : prepare releaseHold(reference)
                Ledger --> PP : release lines
                PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                PP --> Core : Failed
            end
            opt still unresolved after T+1
                PP -> DB : support escalation record with audit; state Unknown; funds stay held; never auto-released
            end
        end

        note over PP, DB
          T14 NetCo Unknown is support-owned:
          no queryStatus re-queries. A later
          support or settlement decision
          resolves it via T10 or T11.
        end note

        == 6. Outbox relay, notifications and response ==

        DB --> Notify : Outbox Relay publishes rows written in each transition commit
        Notify -> Notify : deduplicate per (event, channel) and create SMS + push tasks
        Notify -> Customer : SMS + push on Completed, Failed, PendingBatch submit, NetCo final result and TopUpNet pending
        opt gateway failure
            Notify -> Notify : retry 3 times (4 attempts) with backoff, then mark undelivered; payment state unchanged
        end
        Core --> GW : resolved or pending state with paymentRef
        GW --> Customer : response: state + paymentRef
    end
end

notes...
```

Need check "T12 duplicate or stale row" branch: placed inside `alt result file at T+1 has row matching paymentRef`; "duplicate or stale row" would be a row that doesn't lead to T12/T13. Fine.

Potential issue: `PP -> DB : ... 5,000 / 30,000 ...` with comma fine.

Potential issue: `max(1.5%, 1.00 EGP)` — 1.5% equals 0.015; spec says 0.015 × amount. Better write `max(0.015 x amount, 1.00 EGP)` avoid `%`? `%` fine in text but use `x` to avoid confusion. Use `max(0.015 x amount, 1.00 EGP)`.

Need ensure no unsupported `x` issues. Fine.

Need notes at end:

```
note over PP, DB
  FR-31 / C7: each accepted transition is one atomic
  commit containing CAS on (paymentRef, expectedState),
  state, history, ledger lines, audit, outbox and
  idempotency or retry state where applicable.
  Illegal or concurrent CAS is rejected and audited;
  no money moves. Event IDs are consumed in the same
  commit and only when the transition is legal.
end note

note over Customer, Core
  FR-29 / 2.3: 2FA session and default-deny RBAC at the
  Gateway, rechecked in Core before any money movement.
  Agent-assisted payments are allowed; a customer cannot
  pay from another customer's wallet.
end note

note over PP, Ledger
  FR-8 / 2.6: money is EGP in DECIMAL(14,2) exact decimals. Rounding is
  half-up to 2 decimals once at quote creation; the same
  rounded total is used for inquiry, hold, settlement,
  refund and audit. Quote: amount, fee, total, fee-rule
  version, promotion ID; 5-minute Egypt-local validity.
  Admin edits affect only quotes created after the change.
end note

note over PP, DB
  FR-16 / FR-18 / FR-19: fees 2.50 flat for ElectroCo and
  AquaCo, max(0.015 x amount, 1.00) for TopUpNet, 2.00 or
  4.00 for NetCo, 0.00 during promotion. Daily allowance is
  reserved on hold and restored only by release or refund;
  velocity block is durable (Redis caches only).
end note

note over Ledger, Biller
  C3 / C9: no biller call before the T1, T2 and T4 commits.
  Failure is a hold reversal plus RefundRecord(HOLD_RELEASE),
  never a second credit. Live holds resolve by T+1, NetCo
  by T+2; unresolved holds escalate to support with audit.
end note

note right of Notify
  FR-22: no notification is sent for Rejected or Unknown.
  Notifications never change payment state.
end note
```

Need avoid too many notes making diagram huge; okay.

Now validate. Let's write file.

I'll now replace the file with the corrected diagram, then syntax-check it.

**Tool: write**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml",
  "content": "@startuml seq_pay_a_bill\ntitle Sequence Diagram - Pay a Bill (FR-9, FR-11..FR-14, FR-22, FR-29, FR-31)\n\nactor Customer\nparticipant \"API Gateway\" as GW\nparticipant \"Core Service\" as Core\nparticipant \"Payment Processing\" as PP\nparticipant \"Wallet / Ledger\" as Ledger\ndatabase \"Core Database\" as DB\nparticipant \"Biller Integration Hub\" as Hub\nparticipant \"External Biller\\nElectroCo / AquaCo / TopUpNet / NetCo\" as Biller\nparticipant \"Notification Worker\" as Notify\n\n== 1. Confirm, authenticate, authorize and check idempotency ==\n\nCustomer -> GW : confirmPayment(quoteId, billerFields, idempotencyKey)\nGW -> GW : validate 2FA session token and default-deny RBAC (owner or assisted agent)\nGW -> Core : route pay(request, quoteId, idempotencyKey, actorId)\nCore -> Core : recheck role and actor/owner scope before any money movement\nCore -> PP : pay(request, quoteId, idempotencyKey, actorId)\nPP -> PP : compute payloadHash over (actorId, endpoint, billerFields, quoteId)\nPP -> DB : lookup idempotency (actorId, endpoint, key) in Core DB; Redis is cache only\n\nalt existing key and stored hash equals payloadHash\n    DB --> PP : stored response (paymentRef, state, reason)\n    PP --> Core : original result\n    Core --> GW : original result\n    GW --> Customer : original status - no duplicate charge or biller call\nelse existing key and stored hash differs\n    DB --> PP : clear conflict reason\n    PP --> Core : conflict\n    Core --> GW : conflict\n    GW --> Customer : error - key reuse with different payload rejected\nelse no durable record\n    DB --> PP : none\n\n    == 2. Validate quote and open Initiated (T1) ==\n\n    PP -> DB : read quote(quoteId): amount, fee, total, fee-rule version, promotion ID, createdAt\n    DB --> PP : quote with locked fee-rule version and promotion ID\n    PP -> PP : verify actor scope, exact EGP DECIMAL(14,2) amounts and half-up rounded total\n    PP -> DB : T1 atomic commit: generate paymentRef; insert payment in Initiated; lock quote version; payment + history + audit + outbox + idempotency record with payloadHash\n    DB --> PP : paymentRef, Initiated\n\n    == 3. Fraud, limits, quote expiry and funds checks (T2 / T3) ==\n\n    PP -> DB : blocked-account filter (durable block state)\n    PP -> DB : amount filter 5.00-10,000.00 EGP; tier daily 5,000 / 30,000 via atomically locked per-customer counter\n    PP -> DB : velocity filter: 6th accepted attempt in rolling 60 s blocks 10 min; retries and rejected attempts excluded\n    PP -> Ledger : get ledger-derived available and held; check available >= quoted total\n    Ledger --> PP : available, held\n    PP -> PP : recheck quote not expired (Egypt-local 5-minute window)\n\n    alt any guard fails (blocked, limit, velocity, expired quote, insufficient funds)\n        PP -> DB : T3 atomic commit: CAS (paymentRef, Initiated) -> Rejected; reason; history; audit; outbox; no ledger line\n        PP --> Core : Rejected (reason; re-quote required if quote expired)\n        Core --> GW : Rejected\n        GW --> Customer : Rejected with reason - no funds moved\n    else all guards pass\n        PP -> Ledger : prepare double-entry hold lines for quotedTotal in current transaction\n        Ledger --> PP : hold lines (wallet debited, hold credited, exact EGP DECIMAL(14,2))\n        PP -> DB : T2 atomic commit: CAS (paymentRef, Initiated) -> FundsHeld; hold lines; reserve daily allowance on locked counter; history; audit; outbox; idempotency update\n\n        == 4. Dispatch after both commits (T4) ==\n\n        PP -> DB : T4 atomic commit: CAS (paymentRef, FundsHeld) -> SentToBiller using stored paymentRef; history; audit; outbox\n        PP -> Hub : pay(biller, service, paymentRef, quotedTotal)\n        Hub -> Hub : select adapter and resilience guard (10 s timeout for live billers, none for NetCo)\n\n        alt ElectroCo - REST/JSON, immediate final response\n            Hub -> Biller : pay(reference, amount) - REST/JSON\n            alt authoritative answer received\n                Biller --> Hub : immediate final response\n                Hub --> PP : success or explicit refusal\n                alt success\n                    PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% commission if agent-assisted\n                    Ledger --> PP : double-entry settlement lines\n                    PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox\n                    PP --> Core : Completed\n                else explicit refusal\n                    PP -> Ledger : prepare releaseHold(reference) - reverse hold, never a second credit\n                    Ledger --> PP : release lines\n                    PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox\n                    PP --> Core : Failed\n                end\n            else no authoritative answer within 10 s\n                Biller --x Hub : timeout\n                Hub --> PP : timeout\n                PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state\n                PP --> Core : Unknown - funds held\n            end\n        else AquaCo - SOAP-style XML, validate before exact payment\n            Hub -> Biller : validateAccount(accountRef) - SOAP/XML\n            Biller --> Hub : validated amount or validation error\n            alt validation error\n                Hub --> PP : explicit validation refusal\n                PP -> Ledger : prepare releaseHold(reference)\n                Ledger --> PP : release lines\n                PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox\n                PP --> Core : Failed\n            else account validated\n                Hub -> Biller : pay(paymentRef, validatedAmount) - SOAP/XML\n                alt authoritative answer received\n                    Biller --> Hub : immediate final response\n                    Hub --> PP : success or explicit refusal\n                    alt success\n                        PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% commission if agent-assisted\n                        Ledger --> PP : double-entry settlement lines\n                        PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox\n                        PP --> Core : Completed\n                    else explicit refusal\n                        PP -> Ledger : prepare releaseHold(reference)\n                        Ledger --> PP : release lines\n                        PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox\n                        PP --> Core : Failed\n                    end\n                else no authoritative answer within 10 s\n                    Biller --x Hub : timeout\n                    Hub --> PP : timeout\n                    PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state\n                    PP --> Core : Unknown - funds held\n                end\n            end\n        else TopUpNet - REST/JSON non-blocking, final by signed callback or queryStatus\n            Hub -> Biller : submit payment (paymentRef, amount) - 10 s submission timeout\n            Biller --> Hub : accepted - pending, no final answer\n            Hub --> PP : submission accepted - state stays SentToBiller, funds held\n            Biller -> GW : signed callback (biller, event_id, signature, nonce, timestamp)\n            GW -> DB : verify signature, nonce freshness, timestamp and durable replay store\n            alt valid first occurrence and transition legal from SentToBiller\n                GW -> Hub : forward verified callback\n                Hub --> PP : callback result\n                alt success callback\n                    PP -> Ledger : prepare settle: hold to clearing, capture max(0.015 x amount, 1.00 EGP) fee, accrue commission if agent-assisted\n                    Ledger --> PP : double-entry settlement lines\n                    PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission if agent; consume event ID; history; audit; outbox\n                    PP --> Core : Completed\n                else failure callback\n                    PP -> Ledger : prepare releaseHold(reference)\n                    Ledger --> PP : release lines\n                    PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); consume event ID; history; audit; outbox\n                    PP --> Core : Failed\n                end\n            else replay, bad signature or stale after terminal state\n                GW -> DB : ignore event; audit rejection; flag reconciliation discrepancy (no money movement)\n            end\n            opt no callback and status queried\n                PP -> Hub : queryStatus(paymentRef)\n                Hub -> Biller : queryStatus(reference)\n                alt final success\n                    Biller --> Hub : success\n                    Hub --> PP : success\n                    PP -> Ledger : prepare settle: clear hold, capture fee and commission if agent-assisted\n                    PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission; history; audit; outbox\n                    PP --> Core : Completed\n                else final refusal\n                    Biller --> Hub : refusal\n                    Hub --> PP : refusal\n                    PP -> Ledger : prepare releaseHold(reference)\n                    PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox\n                    PP --> Core : Failed\n                else status call times out at 10 s\n                    Biller --x Hub : timeout\n                    Hub --> PP : timeout\n                    PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state\n                    PP --> Core : Unknown - funds held\n                end\n            end\n        else NetCo - CSV batch, no real-time inquiry or timeout\n            PP -> Hub : enqueue(paymentRef, amount)\n            Hub --> PP : enqueued for Egypt-local cut-off\n            PP -> DB : T8 atomic commit: CAS (paymentRef, SentToBiller) -> PendingBatch; schedule T+1 result pickup and T+2 deadline; history; audit; outbox; retry state - funds stay held\n            Hub -> Biller : add row and send one CSV file at cut-off\n            Biller --> Hub : batch accepted - no real-time finality\n            Hub --> PP : batch submitted event outbox notification\n            alt result file at T+1 has row matching paymentRef\n                Biller --> Hub : result file row (success or failure)\n                Hub -> DB : consume batch event ID and verify legal transition from PendingBatch\n                alt result success\n                    Hub --> PP : success\n                    PP -> Ledger : prepare settle: clear hold, capture 2.00 or 4.00 EGP fee, commission if agent-assisted\n                    Ledger --> PP : double-entry settlement lines\n                    PP -> DB : T12 atomic commit: CAS (paymentRef, PendingBatch) -> Completed; settle lines; fee; commission; history; audit; outbox\n                    PP --> Core : Completed\n                else result failure\n                    Hub --> PP : failure\n                    PP -> Ledger : prepare releaseHold(reference)\n                    Ledger --> PP : release lines\n                    PP -> DB : T13 atomic commit: CAS (paymentRef, PendingBatch) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox\n                    PP --> Core : Failed\n                else duplicate or stale row\n                    Hub -> DB : event ID consumed or transition illegal - ignore, audit, flag discrepancy (no money movement)\n                end\n            else no result file by T+2\n                PP -> DB : T14 atomic commit: CAS (paymentRef, PendingBatch) -> Unknown; support escalation; history; audit; outbox; retry state - funds remain held\n                PP --> Core : Unknown - escalated, no auto-release\n            end\n        end\n\n        == 5. Unknown resolution - live billers (ElectroCo / AquaCo / TopUpNet) ==\n\n        opt state is Unknown after T7, funds held\n            loop re-query due at +1, +5 and +15 minutes (attempt < 3, CAS)\n                PP -> Hub : queryStatus(paymentRef)\n                Hub -> Biller : queryStatus(reference)\n                Biller --> Hub : status\n                Hub --> PP : status result\n                alt success found by re-query, callback or settlement file\n                    PP -> Ledger : prepare settle: clear hold, capture fee and commission if agent-assisted\n                    Ledger --> PP : double-entry settlement lines\n                    PP -> DB : T10 atomic commit: CAS (paymentRef, Unknown) -> Completed; settle lines; fee; commission; consume callback event ID; history; audit; outbox\n                    PP --> Core : Completed\n                else explicit refusal found\n                    PP -> Ledger : prepare releaseHold(reference)\n                    Ledger --> PP : release lines\n                    PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox\n                    PP --> Core : Failed\n                else still unknown\n                    PP -> DB : T9 atomic commit: CAS (paymentRef, Unknown) -> Unknown with attempt+1 and nextDue; history; audit; retry state - funds stay held\n                end\n            end\n            opt still Unknown at T+1 with no payment confirmed\n                PP -> Ledger : prepare releaseHold(reference)\n                Ledger --> PP : release lines\n                PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox\n                PP --> Core : Failed\n            end\n            opt still unresolved after T+1\n                PP -> DB : support escalation record with audit; state Unknown; funds stay held; never auto-released\n            end\n        end\n\n        note over PP, DB\n          T14 NetCo Unknown is support-owned:\n          no queryStatus re-queries. A later\n          support or settlement decision\n          resolves it via T10 or T11.\n        end note\n\n        == 6. Outbox relay, notifications and response ==\n\n        DB --> Notify : Outbox Relay publishes rows written in each transition commit\n        Notify -> Notify : deduplicate per (event, channel) and create SMS + push tasks\n        Notify -> Customer : SMS + push on Completed, Failed, PendingBatch submit, NetCo final result and TopUpNet pending\n        opt gateway failure\n            Notify -> Notify : retry 3 times (4 attempts) with backoff, then mark undelivered; payment state unchanged\n        end\n        Core --> GW : resolved or pending state with paymentRef\n        GW --> Customer : response: state + paymentRef\n    end\nend\n\nnote over Customer, Core\n  FR-29 / 2.3: 2FA session and default-deny RBAC at the\n  Gateway, rechecked in Core before any money movement.\n  Agent-assisted payments are allowed; a customer cannot\n  pay from another customer's wallet.\nend note\n\nnote over PP, Ledger\n  FR-8 / 2.6: money is EGP in DECIMAL(14,2) exact decimals. Rounding is\n  half-up to 2 decimals once at quote creation; the same\n  rounded total is used for inquiry, hold, settlement,\n  refund and audit. Quote: amount, fee, total, fee-rule\n  version, promotion ID; 5-minute Egypt-local validity.\n  Admin edits affect only quotes created after the change.\nend note\n\nnote over PP, DB\n  FR-31 / C7: each accepted transition is one atomic commit\n  containing CAS on (paymentRef, expectedState), state,\n  history, ledger lines, audit, outbox and idempotency or\n  retry state where applicable. Illegal or concurrent CAS\n  is rejected and audited; no money moves. Event IDs are\n  consumed in the same commit and only when the transition\n  is legal from the current state.\nend note\n\nnote over PP, DB\n  FR-16 / FR-18 / FR-19: fees are 2.50 EGP flat for\n  ElectroCo and AquaCo, max(0.015 x amount, 1.00) for\n  TopUpNet, 2.00 or 4.00 for NetCo, and 0.00 during a\n  promotion. Daily allowance is reserved on hold and\n  restored only by release or refund. The velocity block\n  is durable in Core DB; Redis only caches flags.\nend note\n\nnote over Ledger, Biller\n  C3 / C9: no biller call before the T1, T2 and T4 commits.\n  Failure is a hold reversal plus RefundRecord(HOLD_RELEASE),\n  never a second credit. Live holds resolve by T+1 and\n  NetCo by T+2; unresolved holds escalate to support with\n  audit and are never auto-released.\nend note\n\nnote right of Notify\n  FR-22: no notification is sent for Rejected or Unknown.\n  Notifications never change payment state.\nend note\n\n@enduml\n"
}
```

Wrote file successfully: docs/design/seq-pay-a-bill.puml

---

## Assistant

_Thinking:_

Now validate with plantuml -checkonly and render. Need inspect for errors.

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -checkonly docs/design/seq-pay-a-bill.puml; echo \"checkonly exit=$?\"; plantuml -tsvg -o /tmp/opencode docs/design/seq-pay-a-bill.puml; echo \"render exit=$?\"; ls -lh /tmp/opencode/seq_pay_a_bill.svg",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

checkonly exit=0
render exit=0
-rw-r--r-- 1 duck users 126K Nov 23 21:17 /tmp/opencode/seq_pay_a_bill.svg

---

## Assistant

_Thinking:_

Valid. Need maybe inspect SVG for structural sanity: count of alt frames etc. Could grep text labels to ensure no missing blocks? PlantUML would error on unmatched. Fine.

Need maybe check diagram size: head of SVG.

**Tool: shell**

**Input:**

```json
{
  "command": "head -c 320 /tmp/opencode/seq_pay_a_bill.svg; echo; grep -c \"alt\" docs/design/seq-pay-a-bill.puml; grep -c \"^[[:space:]]*end\" docs/design/seq-pay-a-bill.puml",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" data-diagram-type="SEQUENCE" style="width:4604px;height:7089px;background:#FFFFFF;" width="4604px" height="7089px" viewBox="0 0 4604 7089" zoomAndPan="magnify" preserveAspectRatio="none" contentStyleType="text/css"><?plantu
14
27

---

## Assistant

_Thinking:_

Diagram is large (4604x7089) but expected for comprehensive. Could reduce width by shortening participant labels/messages? Width 4604 px is wide; maybe due to long messages. Hmm, typical sequence diagrams can be wide. Could improve readability by using shorter labels and notes. But content requirements demand detail. Maybe not necessary.

Need ensure we didn't introduce any invented transition/financial op. Let's audit:

- T1 atomic commit includes "idempotency record with payloadHash" — spec okay.
- "insert payment in Initiated; lock quote version" — okay.
- "recheck quote not expired (5-min)" — okay.
- T3 Rejected with re-quote required if expired — okay (T3 guard any guard fails).
- T2 hold lines + reserve daily allowance on locked counter — okay.
- T4 CAS using stored paymentRef — okay, aligns with 2.2 reference generated at acceptance; note T4 guard "reference generated and stored" satisfied.
- ElectroCo: REST/JSON, immediate, success T5, refusal T6, timeout T7 — okay.
- AquaCo: validate then pay exact validated amount; validation error -> T6 (state Failed means "biller refusal, validation error" per 2.5) — okay. Timeout T7 — okay.
- TopUpNet: signed callback verify; success T5, failure T6, replay ignore; queryStatus; timeout T7 — okay. Note about callback while Unknown resolving via T10 — we have T10 alt "success found by re-query, callback or settlement file" in Unknown section; good.
- NetCo: enqueue then T8; batch submit; result file T12/T13; duplicate/stale ignore; T14 CAS PendingBatch->Unknown; note later via T10/T11 — okay.
- Unknown loop: T9 self, T10, T11; T+1 no payment confirmed -> T11; still unresolved -> escalation audit (no transition, state remains Unknown) — okay.
- Notifications: outbox rows in commits; relay publishes; dedup; 4 attempts; no Rejected/Unknown notifications; TopUpNet pending per 2.4 — okay.
- Commission conditional agent-assisted; zero fee -> zero commission note? We mention commission if agent-assisted but not explicitly zero under promotion. The note about fees says 0.00 during promotion; commission note doesn't explicitly say zero. Q10 recommended "zero fee promotion yields zero commission". Need add explicit phrase in note or messages. Let's add to fee note: "A zero-fee promotion yields zero commission." Also commission is 40% of collected service fee; messages say "accrue 40% commission if agent-assisted" but not "of collected fee". Need refine to "accrue 40% of collected fee if agent-assisted". Could update all occurrences via replaceAll. Let's do targeted edits.

Also "fee capture" for ElectroCo/AquaCo note says 2.50 EGP flat; okay. TopUpNet `max(0.015 x amount, 1.00 EGP)`; okay. NetCo 2.00/4.00.

Need add "agent commission reversed on refund"? Not in this flow (no refund). Fine.

Need add "daily allowance restored only by release or refund" already.

Need add note that state history/audit/outbox are in same tx as ledger effect — already.

Need add explicit "illegal or concurrent CAS rejected and audit logged; no money moves" — already.

Need add "paymentRef reused in every biller call, callback, ledger line, audit record and support lookup" — not explicit. Could add to note over Ledger, Biller or participant note. Important §2.2. Add to C3/C9 note: "The same paymentRef is reused in every biller call, callback, ledger line, audit record and support lookup." Let's add.

Need "available/held derived from ledger; projection cache rebuildable" — message says ledger-derived available and held; okay.

Need "Cash" no.

Let's make small edits:

1. Replace all "accrue 40% commission if agent-assisted" with "accrue 40% of collected fee if agent-assisted" (4 occurrences? ElectroCo 1, AquaCo 1; TopUpNet "accrue commission if agent-assisted" multiple; generic "commission if agent-assisted" etc.). Let's inspect occurrences with grep.

Let me tighten a few spec details before finalizing.

**Tool: grep**

**Input:**

```json
{
  "pattern": "commission|zero-fee|paymentRef is reused",
  "path": "docs/design/seq-pay-a-bill.puml"
}
```

Found 12 matches
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/seq-pay-a-bill.puml:
Line 76: PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% commission if agent-assisted

Line 78: PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox

Line 107: PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% commission if agent-assisted

Line 109: PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox

Line 134: PP -> Ledger : prepare settle: hold to clearing, capture max(0.015 x amount, 1.00 EGP) fee, accrue commission if agent-assisted

Line 136: PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission if agent; consume event ID; history; audit; outbox

Line 153: PP -> Ledger : prepare settle: clear hold, capture fee and commission if agent-assisted

Line 154: PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission; history; audit; outbox

Line 181: PP -> Ledger : prepare settle: clear hold, capture 2.00 or 4.00 EGP fee, commission if agent-assisted

Line 183: PP -> DB : T12 atomic commit: CAS (paymentRef, PendingBatch) -> Completed; settle lines; fee; commission; history; audit; outbox

Line 209: PP -> Ledger : prepare settle: clear hold, capture fee and commission if agent-assisted

Line 211: PP -> DB : T10 atomic commit: CAS (paymentRef, Unknown) -> Completed; settle lines; fee; commission; consume callback event ID; history; audit; outbox

---

## Assistant

_Thinking:_

Let's do edits:

- lines 76/107: "accrue 40% of collected service fee if agent-assisted" (replaceAll for exact string "accrue 40% commission if agent-assisted" -> "accrue 40% of collected service fee if agent-assisted").
- TopUpNet line 134: "accrue 40% of collected service fee if agent-assisted" too.
- generic "capture fee and commission if agent-assisted" -> "capture service fee and accrue 40% of it if agent-assisted" (2 occurrences lines 153, 209): replaceAll.
- NetCo line 181 "commission if agent-assisted" -> "accrue 40% of collected service fee if agent-assisted".
- commit messages "commission if agent" / "commission;" can stay but maybe "commission" ambiguous; okay because note clarifies. Could leave.
- Add to fee note line near end: "A zero-fee promotion yields zero commission." and "Agent commission is 40% of the collected service fee." Could replace existing note lines.

Let's do edits.

**Tool: edit**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml",
  "oldString": "accrue 40% commission if agent-assisted",
  "newString": "accrue 40% of collected service fee if agent-assisted",
  "replaceAll": true
}
```

Edited docs/design/seq-pay-a-bill.puml (2 replacements)

---

## Assistant

**Tool: edit**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml",
  "oldString": "accrue commission if agent-assisted",
  "newString": "accrue 40% of collected service fee if agent-assisted",
  "replaceAll": true
}
```

Edited docs/design/seq-pay-a-bill.puml (1 replacement)

---

## Assistant

**Tool: edit**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml",
  "oldString": "capture fee and commission if agent-assisted",
  "newString": "capture service fee and accrue 40% of it if agent-assisted",
  "replaceAll": true
}
```

Edited docs/design/seq-pay-a-bill.puml (2 replacements)

---

## Assistant

**Tool: edit**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml",
  "oldString": "                    PP -> Ledger : prepare settle: clear hold, capture 2.00 or 4.00 EGP fee, commission if agent-assisted",
  "newString": "                    PP -> Ledger : prepare settle: clear hold, capture 2.00 or 4.00 EGP fee, accrue 40% of collected service fee if agent-assisted"
}
```

Edited docs/design/seq-pay-a-bill.puml (1 replacement)

---

## Assistant

**Tool: edit**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml",
  "oldString": "  TopUpNet, 2.00 or 4.00 for NetCo, and 0.00 during a\n  promotion. Daily allowance is reserved on hold and\n  restored only by release or refund. The velocity block\n  is durable in Core DB; Redis only caches flags.",
  "newString": "  TopUpNet, 2.00 or 4.00 for NetCo, and 0.00 during a\n  promotion. Agent commission is 40% of the collected\n  service fee; a zero-fee promotion yields zero commission.\n  Daily allowance is reserved on hold and restored only by\n  release or refund. The velocity block is durable in Core\n  DB; Redis only caches flags."
}
```

Edited docs/design/seq-pay-a-bill.puml (1 replacement)

---

## Assistant

**Tool: edit**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml",
  "oldString": "  C3 / C9: no biller call before the T1, T2 and T4 commits.\n  Failure is a hold reversal plus RefundRecord(HOLD_RELEASE),\n  never a second credit. Live holds resolve by T+1 and\n  NetCo by T+2; unresolved holds escalate to support with\n  audit and are never auto-released.",
  "newString": "  C3 / C9: no biller call before the T1, T2 and T4 commits.\n  The same paymentRef is reused in every biller call,\n  callback, ledger line, audit record and support lookup.\n  Failure is a hold reversal plus RefundRecord(HOLD_RELEASE),\n  never a second credit. Live holds resolve by T+1 and\n  NetCo by T+2; unresolved holds escalate to support with\n  audit and are never auto-released."
}
```

Edited docs/design/seq-pay-a-bill.puml (1 replacement)

---

## Assistant

_Thinking:_

Revalidate.

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -checkonly docs/design/seq-pay-a-bill.puml && plantuml -tsvg -o /tmp/opencode docs/design/seq-pay-a-bill.puml && head -c 220 /tmp/opencode/seq_pay_a_bill.svg",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" data-diagram-type="SEQUENCE" style="width:4604px;height:7152px;background:#FFFFFF;" width="4604px" height="7152px" viewBox=

---

## Assistant

_Thinking:_

Valid. Need final answer with requested outputs: 1 list problems found, 2 explain corrections briefly, 3 complete corrected PlantUML source, 4 saved. User asked "your knowledge is correct update the file". We already gave problem list in previous round; but final answer should include complete source per original task. Need include full source in response. That is ~280 lines; long, but task explicitly asks "Produce the complete corrected PlantUML source." We should include it. Could mention saved and validated, include source in a code block. Need balance response length; but user explicitly asked. Provide problem list concise (maybe 8 grouped items rather than 15), corrections brief, then full source.

Let's read final file to paste exactly.

**Tool: read**

**Input:**

```json
{
  "path": "docs/design/seq-pay-a-bill.puml"
}
```

Read file docs/design/seq-pay-a-bill.puml, lines 1-305
1: @startuml seq_pay_a_bill
2: title Sequence Diagram - Pay a Bill (FR-9, FR-11..FR-14, FR-22, FR-29, FR-31)
3:
4: actor Customer
5: participant "API Gateway" as GW
6: participant "Core Service" as Core
7: participant "Payment Processing" as PP
8: participant "Wallet / Ledger" as Ledger
9: database "Core Database" as DB
10: participant "Biller Integration Hub" as Hub
11: participant "External Biller\nElectroCo / AquaCo / TopUpNet / NetCo" as Biller
12: participant "Notification Worker" as Notify
13:
14: == 1. Confirm, authenticate, authorize and check idempotency ==
15:
16: Customer -> GW : confirmPayment(quoteId, billerFields, idempotencyKey)
17: GW -> GW : validate 2FA session token and default-deny RBAC (owner or assisted agent)
18: GW -> Core : route pay(request, quoteId, idempotencyKey, actorId)
19: Core -> Core : recheck role and actor/owner scope before any money movement
20: Core -> PP : pay(request, quoteId, idempotencyKey, actorId)
21: PP -> PP : compute payloadHash over (actorId, endpoint, billerFields, quoteId)
22: PP -> DB : lookup idempotency (actorId, endpoint, key) in Core DB; Redis is cache only
23:
24: alt existing key and stored hash equals payloadHash
25: DB --> PP : stored response (paymentRef, state, reason)
26: PP --> Core : original result
27: Core --> GW : original result
28: GW --> Customer : original status - no duplicate charge or biller call
29: else existing key and stored hash differs
30: DB --> PP : clear conflict reason
31: PP --> Core : conflict
32: Core --> GW : conflict
33: GW --> Customer : error - key reuse with different payload rejected
34: else no durable record
35: DB --> PP : none
36:
37: == 2. Validate quote and open Initiated (T1) ==
38:
39: PP -> DB : read quote(quoteId): amount, fee, total, fee-rule version, promotion ID, createdAt
40: DB --> PP : quote with locked fee-rule version and promotion ID
41: PP -> PP : verify actor scope, exact EGP DECIMAL(14,2) amounts and half-up rounded total
42: PP -> DB : T1 atomic commit: generate paymentRef; insert payment in Initiated; lock quote version; payment + history + audit + outbox + idempotency record with payloadHash
43: DB --> PP : paymentRef, Initiated
44:
45: == 3. Fraud, limits, quote expiry and funds checks (T2 / T3) ==
46:
47: PP -> DB : blocked-account filter (durable block state)
48: PP -> DB : amount filter 5.00-10,000.00 EGP; tier daily 5,000 / 30,000 via atomically locked per-customer counter
49: PP -> DB : velocity filter: 6th accepted attempt in rolling 60 s blocks 10 min; retries and rejected attempts excluded
50: PP -> Ledger : get ledger-derived available and held; check available >= quoted total
51: Ledger --> PP : available, held
52: PP -> PP : recheck quote not expired (Egypt-local 5-minute window)
53:
54: alt any guard fails (blocked, limit, velocity, expired quote, insufficient funds)
55: PP -> DB : T3 atomic commit: CAS (paymentRef, Initiated) -> Rejected; reason; history; audit; outbox; no ledger line
56: PP --> Core : Rejected (reason; re-quote required if quote expired)
57: Core --> GW : Rejected
58: GW --> Customer : Rejected with reason - no funds moved
59: else all guards pass
60: PP -> Ledger : prepare double-entry hold lines for quotedTotal in current transaction
61: Ledger --> PP : hold lines (wallet debited, hold credited, exact EGP DECIMAL(14,2))
62: PP -> DB : T2 atomic commit: CAS (paymentRef, Initiated) -> FundsHeld; hold lines; reserve daily allowance on locked counter; history; audit; outbox; idempotency update
63:
64: == 4. Dispatch after both commits (T4) ==
65:
66: PP -> DB : T4 atomic commit: CAS (paymentRef, FundsHeld) -> SentToBiller using stored paymentRef; history; audit; outbox
67: PP -> Hub : pay(biller, service, paymentRef, quotedTotal)
68: Hub -> Hub : select adapter and resilience guard (10 s timeout for live billers, none for NetCo)
69:
70: alt ElectroCo - REST/JSON, immediate final response
71: Hub -> Biller : pay(reference, amount) - REST/JSON
72: alt authoritative answer received
73: Biller --> Hub : immediate final response
74: Hub --> PP : success or explicit refusal
75: alt success
76: PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% of collected service fee if agent-assisted
77: Ledger --> PP : double-entry settlement lines
78: PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox
79: PP --> Core : Completed
80: else explicit refusal
81: PP -> Ledger : prepare releaseHold(reference) - reverse hold, never a second credit
82: Ledger --> PP : release lines
83: PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
84: PP --> Core : Failed
85: end
86: else no authoritative answer within 10 s
87: Biller --x Hub : timeout
88: Hub --> PP : timeout
89: PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state
90: PP --> Core : Unknown - funds held
91: end
92: else AquaCo - SOAP-style XML, validate before exact payment
93: Hub -> Biller : validateAccount(accountRef) - SOAP/XML
94: Biller --> Hub : validated amount or validation error
95: alt validation error
96: Hub --> PP : explicit validation refusal
97: PP -> Ledger : prepare releaseHold(reference)
98: Ledger --> PP : release lines
99: PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
100: PP --> Core : Failed
101: else account validated
102: Hub -> Biller : pay(paymentRef, validatedAmount) - SOAP/XML
103: alt authoritative answer received
104: Biller --> Hub : immediate final response
105: Hub --> PP : success or explicit refusal
106: alt success
107: PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% of collected service fee if agent-assisted
108: Ledger --> PP : double-entry settlement lines
109: PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox
110: PP --> Core : Completed
111: else explicit refusal
112: PP -> Ledger : prepare releaseHold(reference)
113: Ledger --> PP : release lines
114: PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
115: PP --> Core : Failed
116: end
117: else no authoritative answer within 10 s
118: Biller --x Hub : timeout
119: Hub --> PP : timeout
120: PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state
121: PP --> Core : Unknown - funds held
122: end
123: end
124: else TopUpNet - REST/JSON non-blocking, final by signed callback or queryStatus
125: Hub -> Biller : submit payment (paymentRef, amount) - 10 s submission timeout
126: Biller --> Hub : accepted - pending, no final answer
127: Hub --> PP : submission accepted - state stays SentToBiller, funds held
128: Biller -> GW : signed callback (biller, event_id, signature, nonce, timestamp)
129: GW -> DB : verify signature, nonce freshness, timestamp and durable replay store
130: alt valid first occurrence and transition legal from SentToBiller
131: GW -> Hub : forward verified callback
132: Hub --> PP : callback result
133: alt success callback
134: PP -> Ledger : prepare settle: hold to clearing, capture max(0.015 x amount, 1.00 EGP) fee, accrue 40% of collected service fee if agent-assisted
135: Ledger --> PP : double-entry settlement lines
136: PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission if agent; consume event ID; history; audit; outbox
137: PP --> Core : Completed
138: else failure callback
139: PP -> Ledger : prepare releaseHold(reference)
140: Ledger --> PP : release lines
141: PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); consume event ID; history; audit; outbox
142: PP --> Core : Failed
143: end
144: else replay, bad signature or stale after terminal state
145: GW -> DB : ignore event; audit rejection; flag reconciliation discrepancy (no money movement)
146: end
147: opt no callback and status queried
148: PP -> Hub : queryStatus(paymentRef)
149: Hub -> Biller : queryStatus(reference)
150: alt final success
151: Biller --> Hub : success
152: Hub --> PP : success
153: PP -> Ledger : prepare settle: clear hold, capture service fee and accrue 40% of it if agent-assisted
154: PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission; history; audit; outbox
155: PP --> Core : Completed
156: else final refusal
157: Biller --> Hub : refusal
158: Hub --> PP : refusal
159: PP -> Ledger : prepare releaseHold(reference)
160: PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
161: PP --> Core : Failed
162: else status call times out at 10 s
163: Biller --x Hub : timeout
164: Hub --> PP : timeout
165: PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state
166: PP --> Core : Unknown - funds held
167: end
168: end
169: else NetCo - CSV batch, no real-time inquiry or timeout
170: PP -> Hub : enqueue(paymentRef, amount)
171: Hub --> PP : enqueued for Egypt-local cut-off
172: PP -> DB : T8 atomic commit: CAS (paymentRef, SentToBiller) -> PendingBatch; schedule T+1 result pickup and T+2 deadline; history; audit; outbox; retry state - funds stay held
173: Hub -> Biller : add row and send one CSV file at cut-off
174: Biller --> Hub : batch accepted - no real-time finality
175: Hub --> PP : batch submitted event outbox notification
176: alt result file at T+1 has row matching paymentRef
177: Biller --> Hub : result file row (success or failure)
178: Hub -> DB : consume batch event ID and verify legal transition from PendingBatch
179: alt result success
180: Hub --> PP : success
181: PP -> Ledger : prepare settle: clear hold, capture 2.00 or 4.00 EGP fee, accrue 40% of collected service fee if agent-assisted
182: Ledger --> PP : double-entry settlement lines
183: PP -> DB : T12 atomic commit: CAS (paymentRef, PendingBatch) -> Completed; settle lines; fee; commission; history; audit; outbox
184: PP --> Core : Completed
185: else result failure
186: Hub --> PP : failure
187: PP -> Ledger : prepare releaseHold(reference)
188: Ledger --> PP : release lines
189: PP -> DB : T13 atomic commit: CAS (paymentRef, PendingBatch) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
190: PP --> Core : Failed
191: else duplicate or stale row
192: Hub -> DB : event ID consumed or transition illegal - ignore, audit, flag discrepancy (no money movement)
193: end
194: else no result file by T+2
195: PP -> DB : T14 atomic commit: CAS (paymentRef, PendingBatch) -> Unknown; support escalation; history; audit; outbox; retry state - funds remain held
196: PP --> Core : Unknown - escalated, no auto-release
197: end
198: end
199:
200: == 5. Unknown resolution - live billers (ElectroCo / AquaCo / TopUpNet) ==
201:
202: opt state is Unknown after T7, funds held
203: loop re-query due at +1, +5 and +15 minutes (attempt < 3, CAS)
204: PP -> Hub : queryStatus(paymentRef)
205: Hub -> Biller : queryStatus(reference)
206: Biller --> Hub : status
207: Hub --> PP : status result
208: alt success found by re-query, callback or settlement file
209: PP -> Ledger : prepare settle: clear hold, capture service fee and accrue 40% of it if agent-assisted
210: Ledger --> PP : double-entry settlement lines
211: PP -> DB : T10 atomic commit: CAS (paymentRef, Unknown) -> Completed; settle lines; fee; commission; consume callback event ID; history; audit; outbox
212: PP --> Core : Completed
213: else explicit refusal found
214: PP -> Ledger : prepare releaseHold(reference)
215: Ledger --> PP : release lines
216: PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
217: PP --> Core : Failed
218: else still unknown
219: PP -> DB : T9 atomic commit: CAS (paymentRef, Unknown) -> Unknown with attempt+1 and nextDue; history; audit; retry state - funds stay held
220: end
221: end
222: opt still Unknown at T+1 with no payment confirmed
223: PP -> Ledger : prepare releaseHold(reference)
224: Ledger --> PP : release lines
225: PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
226: PP --> Core : Failed
227: end
228: opt still unresolved after T+1
229: PP -> DB : support escalation record with audit; state Unknown; funds stay held; never auto-released
230: end
231: end
232:
233: note over PP, DB
234: T14 NetCo Unknown is support-owned:
235: no queryStatus re-queries. A later
236: support or settlement decision
237: resolves it via T10 or T11.
238: end note
239:
240: == 6. Outbox relay, notifications and response ==
241:
242: DB --> Notify : Outbox Relay publishes rows written in each transition commit
243: Notify -> Notify : deduplicate per (event, channel) and create SMS + push tasks
244: Notify -> Customer : SMS + push on Completed, Failed, PendingBatch submit, NetCo final result and TopUpNet pending
245: opt gateway failure
246: Notify -> Notify : retry 3 times (4 attempts) with backoff, then mark undelivered; payment state unchanged
247: end
248: Core --> GW : resolved or pending state with paymentRef
249: GW --> Customer : response: state + paymentRef
250: end
251: end
252:
253: note over Customer, Core
254: FR-29 / 2.3: 2FA session and default-deny RBAC at the
255: Gateway, rechecked in Core before any money movement.
256: Agent-assisted payments are allowed; a customer cannot
257: pay from another customer's wallet.
258: end note
259:
260: note over PP, Ledger
261: FR-8 / 2.6: money is EGP in DECIMAL(14,2) exact decimals. Rounding is
262: half-up to 2 decimals once at quote creation; the same
263: rounded total is used for inquiry, hold, settlement,
264: refund and audit. Quote: amount, fee, total, fee-rule
265: version, promotion ID; 5-minute Egypt-local validity.
266: Admin edits affect only quotes created after the change.
267: end note
268:
269: note over PP, DB
270: FR-31 / C7: each accepted transition is one atomic commit
271: containing CAS on (paymentRef, expectedState), state,
272: history, ledger lines, audit, outbox and idempotency or
273: retry state where applicable. Illegal or concurrent CAS
274: is rejected and audited; no money moves. Event IDs are
275: consumed in the same commit and only when the transition
276: is legal from the current state.
277: end note
278:
279: note over PP, DB
280: FR-16 / FR-18 / FR-19: fees are 2.50 EGP flat for
281: ElectroCo and AquaCo, max(0.015 x amount, 1.00) for
282: TopUpNet, 2.00 or 4.00 for NetCo, and 0.00 during a
283: promotion. Agent commission is 40% of the collected
284: service fee; a zero-fee promotion yields zero commission.
285: Daily allowance is reserved on hold and restored only by
286: release or refund. The velocity block is durable in Core
287: DB; Redis only caches flags.
288: end note
289:
290: note over Ledger, Biller
291: C3 / C9: no biller call before the T1, T2 and T4 commits.
292: The same paymentRef is reused in every biller call,
293: callback, ledger line, audit record and support lookup.
294: Failure is a hold reversal plus RefundRecord(HOLD_RELEASE),
295: never a second credit. Live holds resolve by T+1 and
296: NetCo by T+2; unresolved holds escalate to support with
297: audit and are never auto-released.
298: end note
299:
300: note right of Notify
301: FR-22: no notification is sent for Rejected or Unknown.
302: Notifications never change payment state.
303: end note
304:
305: @enduml

---

## Assistant

_Thinking:_

Need final response. Include full source (305 lines) — long but requested. Maybe I can say "Full source is in the file" and include it; user asked "Produce complete corrected PlantUML source" so yes include.

Need problem list concise grouped, corrections brief. Then code block with full source. Ensure code block content exactly file. Let's prepare.

Potential concern: response too long, but fine.

Let's craft final answer with headings:

1. Problems found (grouped)

- Reference/auth/idempotency
- Quote/money/limits
- Atomicity/CAS
- Biller behaviors
- Unknown/NetCo
- Notifications/commission

2. Corrections made (brief).

3. Complete source.

4. Saved & validated note.

Let's produce.

Updated `docs/design/seq-pay-a-bill.puml` and verified it with `plantuml -checkonly` plus a successful SVG render.

## 1. Problems found

- **Identity & idempotency:** customer supplied `paymentRef` before acceptance (§2.2 says it is generated on acceptance); only one auth check (§2.3 needs Gateway + Core recheck); `payloadHash` was named but never computed/compared.
- **Quote & money rules:** quote validation was a vague self-call with no 5-minute Egypt-local window, no fee-rule version/promotion ID, no EGP DECIMAL(14,2)/half-up total, no re-quote rule. Fee formulas, exact limits and velocity details were missing.
- **Atomicity:** T2 showed separate ledger and state commits; T5/T6 showed ledger lines in one transaction and the state CAS in another — violating FR-31/C7.
- **Transition correctness:** T1 omitted reference generation/quote lock; T4 omitted history/audit/outbox; T14 was described as an "escalate" note instead of a real `PendingBatch → Unknown` CAS; the live-timeout branch referenced NetCo-only T14; T10/T11 were merged.
- **Biller behaviors:** ElectroCo and AquaCo were grouped; AquaCo's SOAP validate → pay-exact-validated-amount was absent; TopUpNet had no signed failure callback, no explicit signature/nonce/timestamp verification, and dedup was split from the CAS commit; NetCo had no event-ID/legal-transition check and no real-time-finality caveat.
- **Result handling:** outbox publishing appeared as a separate post-result step; one generic notification implied alerts for `Rejected`/`Unknown`; commission was unconditional instead of agent-assisted-only with zero-fee → zero commission; CAS conflict/stale-event branches were notes rather than explicit no-money-movement flows.

## 2. Corrections made

- Core now generates `paymentRef` in the T1 commit; Gateway 2FA/RBAC plus Core recheck; durable `(actorId, endpoint, key)` lookup with real hash comparison and conflict branch.
- Quote fields, 5-minute window, EGP DECIMAL(14,2)/half-up rounding, fee formulas, 5–10,000 EGP bounds, 5,000/30,000 tier counters, and 6th-in-60s velocity block are explicit.
- Every accepted transition is one atomic commit listing CAS on `(paymentRef, expectedState)` + state + history + ledger lines + audit + outbox + idempotency/retry state. Ledger preparation is labelled "in current transaction".
- Four explicit biller branches with correct T5/T6/T7/T8/T12/T13/T14 behavior; live `Unknown` re-queries at +1/+5/+15 via T9 with T10/T11/T+1 resolution; NetCo T14 is a real CAS with support-owned follow-up via T10/T11.
- Outbox rows are written in each commit; one notification tail covers only the specified events, dedups per `(event, channel)`, retries 4 total attempts, and never changes state. Commission is conditional and zero under promotion.

## 3. Complete corrected PlantUML source

```plantuml
@startuml seq_pay_a_bill
title Sequence Diagram - Pay a Bill (FR-9, FR-11..FR-14, FR-22, FR-29, FR-31)

actor Customer
participant "API Gateway" as GW
participant "Core Service" as Core
participant "Payment Processing" as PP
participant "Wallet / Ledger" as Ledger
database "Core Database" as DB
participant "Biller Integration Hub" as Hub
participant "External Biller\nElectroCo / AquaCo / TopUpNet / NetCo" as Biller
participant "Notification Worker" as Notify

== 1. Confirm, authenticate, authorize and check idempotency ==

Customer -> GW : confirmPayment(quoteId, billerFields, idempotencyKey)
GW -> GW : validate 2FA session token and default-deny RBAC (owner or assisted agent)
GW -> Core : route pay(request, quoteId, idempotencyKey, actorId)
Core -> Core : recheck role and actor/owner scope before any money movement
Core -> PP : pay(request, quoteId, idempotencyKey, actorId)
PP -> PP : compute payloadHash over (actorId, endpoint, billerFields, quoteId)
PP -> DB : lookup idempotency (actorId, endpoint, key) in Core DB; Redis is cache only

alt existing key and stored hash equals payloadHash
    DB --> PP : stored response (paymentRef, state, reason)
    PP --> Core : original result
    Core --> GW : original result
    GW --> Customer : original status - no duplicate charge or biller call
else existing key and stored hash differs
    DB --> PP : clear conflict reason
    PP --> Core : conflict
    Core --> GW : conflict
    GW --> Customer : error - key reuse with different payload rejected
else no durable record
    DB --> PP : none

    == 2. Validate quote and open Initiated (T1) ==

    PP -> DB : read quote(quoteId): amount, fee, total, fee-rule version, promotion ID, createdAt
    DB --> PP : quote with locked fee-rule version and promotion ID
    PP -> PP : verify actor scope, exact EGP DECIMAL(14,2) amounts and half-up rounded total
    PP -> DB : T1 atomic commit: generate paymentRef; insert payment in Initiated; lock quote version; payment + history + audit + outbox + idempotency record with payloadHash
    DB --> PP : paymentRef, Initiated

    == 3. Fraud, limits, quote expiry and funds checks (T2 / T3) ==

    PP -> DB : blocked-account filter (durable block state)
    PP -> DB : amount filter 5.00-10,000.00 EGP; tier daily 5,000 / 30,000 via atomically locked per-customer counter
    PP -> DB : velocity filter: 6th accepted attempt in rolling 60 s blocks 10 min; retries and rejected attempts excluded
    PP -> Ledger : get ledger-derived available and held; check available >= quoted total
    Ledger --> PP : available, held
    PP -> PP : recheck quote not expired (Egypt-local 5-minute window)

    alt any guard fails (blocked, limit, velocity, expired quote, insufficient funds)
        PP -> DB : T3 atomic commit: CAS (paymentRef, Initiated) -> Rejected; reason; history; audit; outbox; no ledger line
        PP --> Core : Rejected (reason; re-quote required if quote expired)
        Core --> GW : Rejected
        GW --> Customer : Rejected with reason - no funds moved
    else all guards pass
        PP -> Ledger : prepare double-entry hold lines for quotedTotal in current transaction
        Ledger --> PP : hold lines (wallet debited, hold credited, exact EGP DECIMAL(14,2))
        PP -> DB : T2 atomic commit: CAS (paymentRef, Initiated) -> FundsHeld; hold lines; reserve daily allowance on locked counter; history; audit; outbox; idempotency update

        == 4. Dispatch after both commits (T4) ==

        PP -> DB : T4 atomic commit: CAS (paymentRef, FundsHeld) -> SentToBiller using stored paymentRef; history; audit; outbox
        PP -> Hub : pay(biller, service, paymentRef, quotedTotal)
        Hub -> Hub : select adapter and resilience guard (10 s timeout for live billers, none for NetCo)

        alt ElectroCo - REST/JSON, immediate final response
            Hub -> Biller : pay(reference, amount) - REST/JSON
            alt authoritative answer received
                Biller --> Hub : immediate final response
                Hub --> PP : success or explicit refusal
                alt success
                    PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% of collected service fee if agent-assisted
                    Ledger --> PP : double-entry settlement lines
                    PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox
                    PP --> Core : Completed
                else explicit refusal
                    PP -> Ledger : prepare releaseHold(reference) - reverse hold, never a second credit
                    Ledger --> PP : release lines
                    PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                    PP --> Core : Failed
                end
            else no authoritative answer within 10 s
                Biller --x Hub : timeout
                Hub --> PP : timeout
                PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state
                PP --> Core : Unknown - funds held
            end
        else AquaCo - SOAP-style XML, validate before exact payment
            Hub -> Biller : validateAccount(accountRef) - SOAP/XML
            Biller --> Hub : validated amount or validation error
            alt validation error
                Hub --> PP : explicit validation refusal
                PP -> Ledger : prepare releaseHold(reference)
                Ledger --> PP : release lines
                PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                PP --> Core : Failed
            else account validated
                Hub -> Biller : pay(paymentRef, validatedAmount) - SOAP/XML
                alt authoritative answer received
                    Biller --> Hub : immediate final response
                    Hub --> PP : success or explicit refusal
                    alt success
                        PP -> Ledger : prepare settle: hold to clearing, capture 2.50 EGP fee, accrue 40% of collected service fee if agent-assisted
                        Ledger --> PP : double-entry settlement lines
                        PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settlement lines; fee capture; commission if agent; history; audit; outbox
                        PP --> Core : Completed
                    else explicit refusal
                        PP -> Ledger : prepare releaseHold(reference)
                        Ledger --> PP : release lines
                        PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                        PP --> Core : Failed
                    end
                else no authoritative answer within 10 s
                    Biller --x Hub : timeout
                    Hub --> PP : timeout
                    PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state
                    PP --> Core : Unknown - funds held
                end
            end
        else TopUpNet - REST/JSON non-blocking, final by signed callback or queryStatus
            Hub -> Biller : submit payment (paymentRef, amount) - 10 s submission timeout
            Biller --> Hub : accepted - pending, no final answer
            Hub --> PP : submission accepted - state stays SentToBiller, funds held
            Biller -> GW : signed callback (biller, event_id, signature, nonce, timestamp)
            GW -> DB : verify signature, nonce freshness, timestamp and durable replay store
            alt valid first occurrence and transition legal from SentToBiller
                GW -> Hub : forward verified callback
                Hub --> PP : callback result
                alt success callback
                    PP -> Ledger : prepare settle: hold to clearing, capture max(0.015 x amount, 1.00 EGP) fee, accrue 40% of collected service fee if agent-assisted
                    Ledger --> PP : double-entry settlement lines
                    PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission if agent; consume event ID; history; audit; outbox
                    PP --> Core : Completed
                else failure callback
                    PP -> Ledger : prepare releaseHold(reference)
                    Ledger --> PP : release lines
                    PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); consume event ID; history; audit; outbox
                    PP --> Core : Failed
                end
            else replay, bad signature or stale after terminal state
                GW -> DB : ignore event; audit rejection; flag reconciliation discrepancy (no money movement)
            end
            opt no callback and status queried
                PP -> Hub : queryStatus(paymentRef)
                Hub -> Biller : queryStatus(reference)
                alt final success
                    Biller --> Hub : success
                    Hub --> PP : success
                    PP -> Ledger : prepare settle: clear hold, capture service fee and accrue 40% of it if agent-assisted
                    PP -> DB : T5 atomic commit: CAS (paymentRef, SentToBiller) -> Completed; settle lines; fee; commission; history; audit; outbox
                    PP --> Core : Completed
                else final refusal
                    Biller --> Hub : refusal
                    Hub --> PP : refusal
                    PP -> Ledger : prepare releaseHold(reference)
                    PP -> DB : T6 atomic commit: CAS (paymentRef, SentToBiller) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                    PP --> Core : Failed
                else status call times out at 10 s
                    Biller --x Hub : timeout
                    Hub --> PP : timeout
                    PP -> DB : T7 atomic commit: CAS (paymentRef, SentToBiller) -> Unknown; schedule 3 re-queries; history; audit; outbox; retry state
                    PP --> Core : Unknown - funds held
                end
            end
        else NetCo - CSV batch, no real-time inquiry or timeout
            PP -> Hub : enqueue(paymentRef, amount)
            Hub --> PP : enqueued for Egypt-local cut-off
            PP -> DB : T8 atomic commit: CAS (paymentRef, SentToBiller) -> PendingBatch; schedule T+1 result pickup and T+2 deadline; history; audit; outbox; retry state - funds stay held
            Hub -> Biller : add row and send one CSV file at cut-off
            Biller --> Hub : batch accepted - no real-time finality
            Hub --> PP : batch submitted event outbox notification
            alt result file at T+1 has row matching paymentRef
                Biller --> Hub : result file row (success or failure)
                Hub -> DB : consume batch event ID and verify legal transition from PendingBatch
                alt result success
                    Hub --> PP : success
                    PP -> Ledger : prepare settle: clear hold, capture 2.00 or 4.00 EGP fee, accrue 40% of collected service fee if agent-assisted
                    Ledger --> PP : double-entry settlement lines
                    PP -> DB : T12 atomic commit: CAS (paymentRef, PendingBatch) -> Completed; settle lines; fee; commission; history; audit; outbox
                    PP --> Core : Completed
                else result failure
                    Hub --> PP : failure
                    PP -> Ledger : prepare releaseHold(reference)
                    Ledger --> PP : release lines
                    PP -> DB : T13 atomic commit: CAS (paymentRef, PendingBatch) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                    PP --> Core : Failed
                else duplicate or stale row
                    Hub -> DB : event ID consumed or transition illegal - ignore, audit, flag discrepancy (no money movement)
                end
            else no result file by T+2
                PP -> DB : T14 atomic commit: CAS (paymentRef, PendingBatch) -> Unknown; support escalation; history; audit; outbox; retry state - funds remain held
                PP --> Core : Unknown - escalated, no auto-release
            end
        end

        == 5. Unknown resolution - live billers (ElectroCo / AquaCo / TopUpNet) ==

        opt state is Unknown after T7, funds held
            loop re-query due at +1, +5 and +15 minutes (attempt < 3, CAS)
                PP -> Hub : queryStatus(paymentRef)
                Hub -> Biller : queryStatus(reference)
                Biller --> Hub : status
                Hub --> PP : status result
                alt success found by re-query, callback or settlement file
                    PP -> Ledger : prepare settle: clear hold, capture service fee and accrue 40% of it if agent-assisted
                    Ledger --> PP : double-entry settlement lines
                    PP -> DB : T10 atomic commit: CAS (paymentRef, Unknown) -> Completed; settle lines; fee; commission; consume callback event ID; history; audit; outbox
                    PP --> Core : Completed
                else explicit refusal found
                    PP -> Ledger : prepare releaseHold(reference)
                    Ledger --> PP : release lines
                    PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                    PP --> Core : Failed
                else still unknown
                    PP -> DB : T9 atomic commit: CAS (paymentRef, Unknown) -> Unknown with attempt+1 and nextDue; history; audit; retry state - funds stay held
                end
            end
            opt still Unknown at T+1 with no payment confirmed
                PP -> Ledger : prepare releaseHold(reference)
                Ledger --> PP : release lines
                PP -> DB : T11 atomic commit: CAS (paymentRef, Unknown) -> Failed; release lines; RefundRecord(HOLD_RELEASE); history; audit; outbox
                PP --> Core : Failed
            end
            opt still unresolved after T+1
                PP -> DB : support escalation record with audit; state Unknown; funds stay held; never auto-released
            end
        end

        note over PP, DB
          T14 NetCo Unknown is support-owned:
          no queryStatus re-queries. A later
          support or settlement decision
          resolves it via T10 or T11.
        end note

        == 6. Outbox relay, notifications and response ==

        DB --> Notify : Outbox Relay publishes rows written in each transition commit
        Notify -> Notify : deduplicate per (event, channel) and create SMS + push tasks
        Notify -> Customer : SMS + push on Completed, Failed, PendingBatch submit, NetCo final result and TopUpNet pending
        opt gateway failure
            Notify -> Notify : retry 3 times (4 attempts) with backoff, then mark undelivered; payment state unchanged
        end
        Core --> GW : resolved or pending state with paymentRef
        GW --> Customer : response: state + paymentRef
    end
end

note over Customer, Core
  FR-29 / 2.3: 2FA session and default-deny RBAC at the
  Gateway, rechecked in Core before any money movement.
  Agent-assisted payments are allowed; a customer cannot
  pay from another customer's wallet.
end note

note over PP, Ledger
  FR-8 / 2.6: money is EGP in DECIMAL(14,2) exact decimals. Rounding is
  half-up to 2 decimals once at quote creation; the same
  rounded total is used for inquiry, hold, settlement,
  refund and audit. Quote: amount, fee, total, fee-rule
  version, promotion ID; 5-minute Egypt-local validity.
  Admin edits affect only quotes created after the change.
end note

note over PP, DB
  FR-31 / C7: each accepted transition is one atomic commit
  containing CAS on (paymentRef, expectedState), state,
  history, ledger lines, audit, outbox and idempotency or
  retry state where applicable. Illegal or concurrent CAS
  is rejected and audited; no money moves. Event IDs are
  consumed in the same commit and only when the transition
  is legal from the current state.
end note

note over PP, DB
  FR-16 / FR-18 / FR-19: fees are 2.50 EGP flat for
  ElectroCo and AquaCo, max(0.015 x amount, 1.00) for
  TopUpNet, 2.00 or 4.00 for NetCo, and 0.00 during a
  promotion. Agent commission is 40% of the collected
  service fee; a zero-fee promotion yields zero commission.
  Daily allowance is reserved on hold and restored only by
  release or refund. The velocity block is durable in Core
  DB; Redis only caches flags.
end note

note over Ledger, Biller
  C3 / C9: no biller call before the T1, T2 and T4 commits.
  The same paymentRef is reused in every biller call,
  callback, ledger line, audit record and support lookup.
  Failure is a hold reversal plus RefundRecord(HOLD_RELEASE),
  never a second credit. Live holds resolve by T+1 and
  NetCo by T+2; unresolved holds escalate to support with
  audit and are never auto-released.
end note

note right of Notify
  FR-22: no notification is sent for Rejected or Unknown.
  Notifications never change payment state.
end note

@enduml
```
