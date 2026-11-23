# PayLink failed payment refund diagram

---

## User

context:
PayLink supports customer refund requests and support-approved refunds. Refer to @docs/requirements.md

task:
Create a PlantUML sequence diagram describing a customer requesting a refund for a failed bill payment.

constraints:

- Include Customer, API Gateway, Payment Processing, Wallet/Ledger and Support Employee.
- Show refund request, approval and financial reversal.
- Include the relevant payment state changes.

output:
Provide valid PlantUML source code.

---

## User

context:
PayLink supports customer refund requests and support-approved refunds. Refer to @docs/requirements.md

task:
Create a PlantUML sequence diagram describing a customer requesting a refund for a failed bill payment.

constraints:

- Include Customer, API Gateway, Payment Processing, Wallet/Ledger and Support Employee.
- Show refund request, approval and financial reversal.
- Include the relevant payment state changes.

output:
Provide valid PlantUML source code.

Save as @docs/design/seq-refund-failed-payment.puml

---

## Assistant

_Thinking:_

The user wants me to create a PlantUML sequence diagram for a customer requesting a refund for a failed bill payment, saved to `docs/design/seq-refund-failed-payment.puml`. There's already an attached file with content that seems to be a draft attempt. Let me analyze the requirements carefully.

Task: Create a PlantUML sequence diagram describing a customer requesting a refund for a failed bill payment.

Constraints:

1. Include Customer, API Gateway, Payment Processing, Wallet/Ledger and Support Employee.
2. Show refund request, approval and financial reversal.
3. Include the relevant payment state changes.

Output: Provide valid PlantUML source code.

Save as `docs/design/seq-refund-failed-payment.puml`.

Let me look at the existing file. It's already present with a diagram. But it has issues:

- It includes two cases. The task is about "a customer requesting a refund for a failed bill payment" with "refund request, approval and financial reversal" and "payment state changes".

Wait - there's a nuance here. The requirements say for a failed payment: refund only if funds actually captured, otherwise hold release + audit record and no second credit. But the task explicitly asks to show "refund request, approval and financial reversal" - so the main scenario should be the one where funds WERE captured (late success/reconciliation mismatch), allowing T16 → RefundRequested → T17 → Refunded with financial reversal.

The existing file has two cases which is comprehensive. But let me think about what the "best" answer is. The user asks specifically for "a customer requesting a refund for a failed bill payment" — singular flow. But the requirements clearly distinguish two sub-cases. Given the constraints require showing approval AND financial reversal, the captured-funds case must be the primary flow.

However, the existing draft file already covers both cases. Let me check if it's valid PlantUML and whether it meets all constraints.

Let me first check the file system state and validate the PlantUML.

Actually, let me think about what needs to be done:

1. The file exists with a draft. I should improve it to correctly reflect the domain rules and meet constraints.
2. Need to verify validity of PlantUML.

Let me check the existing file content more carefully. It has:

- actors: Customer, Support Employee
- participants: API Gateway, Payment Processing, Ledger, Audit Trail, Notification Worker, Core Database

Constraints require: Customer, API Gateway, Payment Processing, Wallet/Ledger and Support Employee. The draft has "Ledger" not "Wallet/Ledger". Close enough but could rename to "Wallet/Ledger" to exactly match.

State changes in draft:

- Case 1: Failed, hold released (no state change to RefundRequested - just responds nothing to refund)
- Case 2: CAS to RefundRequested, then Refunded

The draft's Case 2 shows: `DB --> PP : settlement lines exist` then `CAS to RefundRequested`. But per T16, the from state is Failed. The draft says "read payment state" and "settlement lines exist" but doesn't explicitly show the state being `Failed`. Let me improve to make state changes explicit.

Also T16 guard: "Only if funds were actually captured (late success or reconciliation mismatch)" → RefundRequested, with discrepancy record. So the diagram should show:

- Payment in `Failed` state (hold released previously)
- Customer requests refund
- Payment Processing checks whether funds were captured
- If captured: transition Failed → RefundRequested (T16) with discrepancy record
- Support approves with step-up 2FA: RefundRequested → Refunded (T17), reverse principal + fee + commission, audit, notify

For a "failed bill payment" - the interesting case is where there was a late success/captured funds. The plain failure case (no captured funds) is a valid alternative but doesn't involve approval or reversal.

Given the constraints demand approval + financial reversal, I'll make the captured-funds case the primary flow, and optionally include a brief alternative branch for the no-captured-funds case. But I need to be careful not to overcomplicate. Actually, including both cases is good documentation and covers FR-27 fully. But the user asked for "a sequence diagram describing a customer requesting a refund for a failed bill payment" — I think including both is fine as long as the primary captured path shows approval and reversal.

Hmm, but let me reconsider. The attached file already is a draft that someone (maybe previous attempt) wrote. The task is to "Create a PlantUML sequence diagram... Save as @docs/design/seq-refund-failed-payment.puml". Since the file already exists with content, I should treat it as potential user work and investigate before overwriting. But the task explicitly says to save there, so overwriting is expected. But I should preserve good content and improve it.

Let me examine the file directly first.

Let me plan the improved diagram:

```plantuml
@startuml seq_refund_failed_payment
title Refund of a Failed Bill Payment (FR-27, T16/T17)

actor Customer as Customer
actor "Support Employee" as Support
participant "API Gateway" as GW
participant "Payment Processing" as PP
participant "Wallet/Ledger" as Ledger
participant "Core Database" as DB
participant "Notification Worker" as N

== Precondition: payment = Failed (hold released, but funds captured by late success / reconciliation mismatch) ==

Customer -> GW : requestRefund(paymentRef) [2FA token]
GW -> GW : authenticate + default-deny RBAC (customer, own payment)
GW -> PP : requestRefund(paymentRef, actor=customer)
PP -> DB : CAS load payment state + ledger lines + captured flag
DB --> PP : state = Failed; captured = true (T+1 settlement)
PP -> PP : guard T16: funds captured, no open refund, within window

PP -> DB : CAS Failed -> RefundRequested (T16)
PP -> DB : create RefundRequest + discrepancy record + history + audit + outbox (atomic)
PP --> GW : 202 Accepted - refund pending approval
GW --> Customer : refund request received (status RefundRequested)

== Support approval with step-up 2FA ==

Support -> GW : approveRefund(paymentRef, approvalId, step-up 2FA)
GW -> GW : verify step-up OTP + RBAC: support role
GW -> PP : approveRefund(ref, approvalId, actor=support)
PP -> DB : CAS load state + check unique approvalId
DB --> PP : state = RefundRequested
PP -> Ledger : reverse principal, fee and agent commission (double-entry)
Ledger -> DB : append reversing ledger lines (zero-sum)
PP -> DB : CAS RefundRequested -> Refunded (T17) + RefundRecord + history + audit + outbox + idempotency (one commit)
PP -> N : publish Refunded event
N --> Customer : SMS + push: refund completed (dedup per event/channel)

== Alternative: ordinary failure with no captured funds ==

Customer -> GW : requestRefund(paymentRef)
GW -> PP : requestRefund(paymentRef)
PP -> DB : read state + ledger lines
DB --> PP : state = Failed, hold already released, captured = false
PP --> GW : "No captured charge - hold already released; no credit"
PP -> DB : RefundRecord(type=HOLD_RELEASE) + audit only (no credit line)
```

Hmm, but the alternative branch with repeated Customer->GW might be confusing. Could use `alt` block instead. PlantUML supports `alt` / `else`. That might be cleaner:

```
Customer -> GW : requestRefund(paymentRef)
GW -> PP : ...
PP -> DB : ...
DB --> PP : Failed + captured flag

alt funds captured (late success / reconciliation mismatch)
  PP -> DB : CAS Failed -> RefundRequested (T16) + discrepancy + audit + outbox
  PP --> Customer : refund pending support approval
  ... approval ...
else no captured funds (ordinary biller refusal)
  PP --> Customer : hold already released - no credit
  PP -> DB : RefundRecord(HOLD_RELEASE) + audit
end
```

That's more elegant and shows both paths clearly. But the approval step involves Support Employee who is a separate actor, and the alt block would put support approval inside the alt branch. That's fine.

Let me think about whether to use alt or two sections. The alt approach is cleaner and more "sequence diagram"-like. Let me use alt.

Actually, I want to reconsider the requirement: "Show refund request, approval and financial reversal." The primary path must clearly show all three. With alt, the "funds captured" branch shows all three. Good.

"Include the relevant payment state changes." - I need to show: Failed → RefundRequested (T16) and RefundRequested → Refunded (T17). Also mention the precondition state Failed. Good.

Let me also consider the ordering rule: stale success on released Failed payment creates discrepancy, not money. I'll note that.

Let me now think about validation. Is PlantUML installed? Let me check. Probably not. I can try to validate with a Java jar or python. Let me check environment.

Actually, I should just write clean, valid PlantUML. Let me be careful with syntax:

- `actor Customer #lightblue` - optional
- `participant "API Gateway" as GW` - valid
- `participant "Wallet/Ledger" as Ledger` - the "/" inside quotes is fine
- `database "Core Database" as DB` - valid
- Messages with parentheses and brackets: `PP -> DB : CAS Failed -> RefundRequested (T16)` - the `->` inside message text might be interpreted? In PlantUML sequence diagrams, the message text after `:` is free text, so `->` should be fine. But to be safe, use `==>` or "to" wording. Actually `->` in message text is generally fine. But let me use "Failed --> RefundRequested" with a single arrow? Hmm. Let me write `CAS Failed -> RefundRequested (T16)` — should be okay. Actually PlantUML may interpret `-->` at start of line only. Within text it's fine.

- `note over PP, DB` ... `end note` - valid
- `alt ... else ... end` - valid

Let me also add `autonumber` for clarity? Optional. I'll add it.

Let me draft the final file:

```plantuml
@startuml seq_refund_failed_payment
title Refund of a Failed Bill Payment - FR-27 / US-27 (T16, T17)

autonumber

actor Customer as Customer
actor "Support Employee" as Support
participant "API Gateway" as GW
participant "Payment Processing" as PP
participant "Wallet/Ledger" as Ledger
participant "Core Database" as DB
participant "Notification Worker" as N

== Precondition: payment state = Failed (hold released; late capture or mismatch) ==

Customer -> GW : POST /refunds {paymentRef} (2FA token)
GW -> GW : verify 2FA + default-deny RBAC (own payment only)
GW -> PP : requestRefund(paymentRef, actor=customer, idempotencyKey)
PP -> DB : CAS read payment state + ledger lines + captured flag
DB --> PP : state = Failed; captured = true (late success / mismatch)

alt funds were actually captured (late success or reconciliation mismatch)
    PP -> PP : guard T16: captured, no open refund, within refund window
    PP -> DB : CAS Failed -> RefundRequested (T16) + RefundRequest + discrepancy
    PP -> DB : state history + audit + outbox (same transaction)
    PP --> GW : 202 Accepted - RefundRequested, pending approval
    GW --> Customer : refund request received (payment state = RefundRequested)

    == Support approval (step-up 2FA required) ==
    Support -> GW : approveRefund(ref, approvalId, step-up 2FA)
    GW -> GW : step-up OTP + RBAC: support role only
    GW -> PP : approveRefund(ref, approvalId, actor=support)
    PP -> DB : CAS read state + unique approvalId (dedup)
    DB --> PP : state = RefundRequested, approvalId unused
    PP -> Ledger : reverse principal + service fee + agent commission
    Ledger -> DB : append double-entry reversing lines (zero-sum, no second credit)
    PP -> DB : CAS RefundRequested -> Refunded (T17) + RefundRecord + audit + outbox + idempotency (one commit)
    PP -> N : publish Refunded event
    N --> Customer : SMS + push refund complete (dedup per event/channel)
else ordinary failure - no captured funds (hold already released)
    PP --> GW : "No captured charge - hold already released"
    PP -> DB : RefundRecord(type=HOLD_RELEASE) + audit only - no credit line
    GW --> Customer : nothing to refund (state stays Failed; terminal)
end

note over PP, DB
  FR-27/T16: Failed -> RefundRequested is allowed ONLY when
  funds were actually captured. T17: Refunded reverses
  principal + fee + commission in the same atomic commit
  (FR-31). A stale success on a released hold produces a
  reconciliation discrepancy (FR-26), not another credit.
end note

@enduml
```

Wait - there's an issue with the alt/else structure: I put `== Support approval ==` divider inside alt branch. That's allowed? PlantUML allows `== text ==` anywhere to create a separator. Should be fine.

But there's a subtlety: in the `else` branch, the state stays `Failed`. Good.

Also note: For the captured case, T16 produces a discrepancy record. I mention it.

Hmm, one thing: the `alt` condition says "funds were actually captured" but the precondition already says captured = true. That's contradictory. Let me fix: the precondition should just say "payment state = Failed (biller failure with hold released)". Then the DB read returns `captured` flag which may be true or false. Then alt branches. Let me adjust:

```
== Precondition: payment state = Failed (terminal; hold released / refund eligibility being checked) ==
...
DB --> PP : state = Failed; captured flag from ledger/settlement
alt captured = true (late success or reconciliation mismatch)
...
else captured = false (ordinary biller refusal)
...
```

Good.

Another consideration: Should I include "Wallet/Ledger" as a single participant to exactly match constraint? Yes, I used `participant "Wallet/Ledger" as Ledger`. Good.

I dropped the separate "Audit Trail" participant and folded audit into Core Database / PP. That's fine — constraints don't require Audit Trail explicitly. But the requirements emphasize audit. I mention audit in messages. Good.

Should I keep "Notification Worker"? It's extra but fine — shows FR-22/FR-27 notification. Good.

Let me reconsider whether to keep two-top-section style (Case 1 / Case 2) vs alt. The alt is more compact and clear. I'll go with alt.

Now, let me verify the file path: `docs/design/seq-refund-failed-payment.puml`. Let me check the directory exists.

Let me start by reading the file and directory.

Actually, I should also consider whether the user wants me to _only_ output the code in the chat, or save the file. They said "Save as @docs/design/seq-refund-failed-payment.puml". So I must write the file. And "output: Provide valid PlantUML source code" — I should also show the code in my response (or at least confirm). I'll write the file and include the source in my final response.

Let me check the current state.

I'll check the existing file and directory first.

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

**Tool: glob**

**Input:**

```json
{
  "pattern": "docs/design/*.puml",
  "path": "."
}
```

/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/seq-refund-failed-payment.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/state.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/domain-class.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/use-case.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/er.puml
/home/duck/hard-disk/Development/Assignments/Paylink/docs/design/seq-pay-a-bill.puml

---

## Assistant

_Thinking:_

Let me look at another sequence diagram in the repo to match style.

Let me check the sibling sequence diagram for style consistency.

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

The sibling diagram uses `participant "Wallet / Ledger" as Ledger`. I should match that style. Good.

Now I'll write the improved file. Let me make it consistent with the sibling's style: title format `Sequence Diagram - ...`, participant naming, `alt` blocks, notes, atomic commit language, CAS transitions.

Let me write it carefully.

Key design:

- Title: `Sequence Diagram - Refund of a Failed Bill Payment (FR-27, T16/T17, US-27)`
- Actors: Customer, Support Employee
- Participants: API Gateway, Payment Processing, Wallet / Ledger, Core Database, Notification Worker
- Precondition: payment in Failed state after biller refusal with hold already released (T6).
- Customer requests refund.
- GW validates 2FA + RBAC (own payment only), recheck in PP.
- PP reads state + ledger + captured flag.
- alt captured = true (late success or reconciliation mismatch):
  - T16: CAS Failed -> RefundRequested + discrepancy record + history + audit + outbox + RefundRequest in one atomic commit
  - respond pending approval
  - Support approves with step-up 2FA; GW verifies; PP rechecks support role + unique approvalId
  - T17: reverse principal + fee + commission in Wallet/Ledger double-entry; CAS RefundRequested -> Refunded + RefundRecord + history + audit + outbox + idempotency in one commit
  - notify SMS+push
- else captured = false (ordinary biller refusal):
  - respond "hold already released - no captured charge, no credit"; RefundRecord(HOLD_RELEASE) already written at T6, no new credit; state stays Failed (terminal)
- Notes: FR-27 / A5, FR-29 step-up 2FA, FR-31 atomic commit, FR-26 discrepancy.

Wait, careful: in the ordinary failure case, the T6 commit already wrote the RefundRecord(HOLD_RELEASE). FR-27 says "if the payment had merely failed with released funds, the response states that no captured charge exists and only a RefundRecord(HOLD_RELEASE) is created — no second credit." That record was created at T6. So on refund request, no new record needed. But the draft wrote one at request time. I'll phrase it as "confirm existing RefundRecord(HOLD_RELEASE), no new credit" to be accurate. Hmm, but FR-27 says "only a RefundRecord(HOLD_RELEASE) is created". That could be interpreted as created at failure time. To be safe I'll say "RefundRecord(HOLD_RELEASE) already posted at T6 - confirm, no second credit". That's accurate to Section 2.5 T6.

Actually, to strictly satisfy "only a RefundRecord(HOLD_RELEASE) is created" from FR-27, maybe I should just show it being recorded and not a credit. I'll say "audit-only response; RefundRecord(HOLD_RELEASE) from T6 stands; no credit line". Good.

Also note T16 guard requires "within refund window; no existing open refund". I include that.

Also for the captured case, the discrepancy record: T16 says "Discrepancy record". I include.

Let me also show `Support -> GW : approveRefund(...)` includes unique approvalId. Good.

Also note ordering rule: stale success after release → discrepancy not money. Include in note.

Let me write the file now.

One more thought: should I include `participant "Audit Trail" as A`? The constraints don't require it but the domain emphasizes audit. The sibling diagram folds audit into DB commits. I'll fold it too, and mention audit in messages. That keeps the diagram focused.

Let me write.

Now I'll rewrite the file with an explicit `Failed → RefundRequested → Refunded` flow, the captured-funds guard, and step-up 2FA approval.

**Tool: write**

**Input:**

```json
{
  "path": "docs/design/seq-refund-failed-payment.puml",
  "content": "@startuml seq_refund_failed_payment\ntitle Sequence Diagram - Refund of a Failed Bill Payment (FR-27, US-27, T16/T17, FR-29, FR-31)\n\nactor Customer\nactor \"Support Employee\" as Support\nparticipant \"API Gateway\" as GW\nparticipant \"Payment Processing\" as PP\nparticipant \"Wallet / Ledger\" as Ledger\ndatabase \"Core Database\" as DB\nparticipant \"Notification Worker\" as Notify\n\n== Precondition: payment is Failed (biller refusal/reconciliation; hold released at T6) ==\n\nCustomer -> GW : requestRefund(paymentRef)\nGW -> GW : validate 2FA session token + default-deny RBAC (own payment only)\nGW -> PP : requestRefund(paymentRef, customerActorId)\nPP -> PP : recheck actor/owner scope before any money movement\nPP -> DB : CAS read payment state, ledger lines and captured-funds flag\nDB --> PP : state = Failed; captured flag from settlement/late success\n\nalt funds were actually captured (late success or reconciliation mismatch)\n    PP -> PP : guard T16: captured = true, within refund window, no open refund\n\n    == 1. Open refund request (T16) ==\n\n    PP -> Ledger : confirm principal + fee + commission lines are settled\n    Ledger --> PP : captured amounts (exact EGP DECIMAL(14,2))\n    PP -> DB : T16 atomic commit: CAS (paymentRef, Failed) -> RefundRequested; insert RefundRequest + discrepancy record; history; audit; outbox\n    PP --> GW : 202 Accepted - RefundRequested, awaiting support approval\n    GW --> Customer : refund request received (payment state = RefundRequested)\n\n    == 2. Support approval with step-up 2FA (T17) ==\n\n    Support -> GW : approveRefund(paymentRef, approvalId, step-up OTP)\n    GW -> GW : verify step-up OTP and default-deny RBAC (support role only)\n    GW -> PP : approveRefund(paymentRef, approvalId, supportActor)\n    PP -> PP : recheck support role and unique approvalId before any money movement\n    PP -> DB : CAS read state and durable approval dedup\n    DB --> PP : state = RefundRequested; approvalId unused\n\n    == 3. Financial reversal + terminal state (T17) ==\n\n    PP -> Ledger : reverse principal + service fee + agent commission (immutable double-entry)\n    Ledger --> PP : reversing lines (zero-sum; restore daily allowance from ledger)\n    PP -> DB : T17 atomic commit: CAS (paymentRef, RefundRequested) -> Refunded; reversing lines; RefundRecord; history; audit; outbox; idempotency\n    PP --> GW : Refunded (approvalId consumed)\n    GW --> Support : approval applied - payment state = Refunded\n    PP -> Notify : publish Refunded event from outbox\n    Notify -> Notify : deduplicate per (event, channel); create SMS + push tasks\n    Notify --> Customer : SMS + push: refund completed\n\nelse ordinary failure - no captured funds (hold already released)\n    PP --> GW : \"No captured charge - hold already released\"\n    PP -> DB : audit-only response; RefundRecord(HOLD_RELEASE) from T6 stands - no credit line\n    GW --> Customer : nothing to refund (payment stays Failed - terminal)\nend\n\nnote over Customer, PP\n  FR-27 / A5: a failed payment is refunded only if funds were\n  actually captured (late success or reconciliation mismatch).\n  A hold release is a reversal plus an audit record, never a\n  second credit. Only a captured charge takes the support-approved\n  reversal of principal, fee and commission.\nend note\n\nnote over GW, PP\n  FR-29 / 2.1: refund approval is a sensitive action - step-up 2FA\n  and support role are checked at the Gateway and rechecked in\n  Payment Processing. A customer can only request a refund for\n  their own payment; default-deny RBAC applies to both actors.\nend note\n\nnote over PP, DB\n  FR-11 / FR-31: Failed -> RefundRequested (T16) and\n  RefundRequested -> Refunded (T17) are the only legal refund\n  transitions. Each is a compare-and-set on (paymentRef,\n  expectedState) committed atomically with state history, ledger\n  lines, audit, outbox and idempotency/approval dedup. An illegal\n  or concurrent CAS is rejected and audited; no money moves.\n  A stale success on a released hold creates a discrepancy for\n  support (FR-26), not another credit.\nend note\n\n@enduml\n"
}
```

Wrote file successfully: docs/design/seq-refund-failed-payment.puml

---

## Assistant

_Thinking:_

Now let me validate the PlantUML syntax. Is plantuml available? Let me check.

Let me validate the PlantUML syntax.

**Tool: shell**

**Input:**

```json
{
  "command": "command -v plantuml || command -v java || true",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

/nix/store/nb790q4mwmk63kz2z7l1g540nwlwhzja-plantuml-1.2026.9/bin/plantuml

---

## Assistant

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -checkOnly docs/design/seq-refund-failed-payment.puml",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

(no output)

---

## Assistant

_Thinking:_

No output and exit code presumably 0. Let me confirm with echo $? — but I shouldn't chain with separators like `echo "====";`. A simple `plantuml ...; echo $?` is chaining but not noisy separator. Let me just run `plantuml -checkOnly ... && echo VALID`. That's fine.

Actually let me also render to SVG to confirm it parses, maybe output to /tmp/opencode. But checkOnly already passed. Let me verify exit code.

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -checkOnly docs/design/seq-refund-failed-payment.puml && echo SYNTAX_VALID",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

SYNTAX_VALID

---

## Assistant

_Thinking:_

The file is valid. Let me also render it to an SVG to visually confirm arrows/lifelines are sensible, but not strictly necessary. Let me do a quick render to /tmp/opencode to be thorough.

Actually, let's do it — it's cheap and confirms the diagram renders.

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -tsvg -o /tmp/opencode docs/design/seq-refund-failed-payment.puml && ls -l /tmp/opencode/seq-refund-failed-payment.svg",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

ls: cannot access '/tmp/opencode/seq-refund-failed-payment.svg': No such file or directory

Exited with code 2

---

## Assistant

_Thinking:_

Hmm, plantuml succeeded but the file isn't where expected? Maybe output went to /tmp/opencode/docs/design/... Let me check.

**Tool: shell**

**Input:**

```json
{
  "command": "find /tmp/opencode -name 'seq-refund-failed-payment*' -o -name '*refund*'",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

/tmp/opencode/seq_refund_failed_payment.svg

---

## Assistant

_Thinking:_

The output file is named after the @startuml id (`seq_refund_failed_payment.svg`), not the file name. Good, it rendered. Syntax is valid and renders.

Let me do a final read of the file to confirm content.

**Tool: read**

**Input:**

```json
{
  "path": "docs/design/seq-refund-failed-payment.puml"
}
```

Read file docs/design/seq-refund-failed-payment.puml, lines 1-84
1: @startuml seq_refund_failed_payment
2: title Sequence Diagram - Refund of a Failed Bill Payment (FR-27, US-27, T16/T17, FR-29, FR-31)
3:
4: actor Customer
5: actor "Support Employee" as Support
6: participant "API Gateway" as GW
7: participant "Payment Processing" as PP
8: participant "Wallet / Ledger" as Ledger
9: database "Core Database" as DB
10: participant "Notification Worker" as Notify
11:
12: == Precondition: payment is Failed (biller refusal/reconciliation; hold released at T6) ==
13:
14: Customer -> GW : requestRefund(paymentRef)
15: GW -> GW : validate 2FA session token + default-deny RBAC (own payment only)
16: GW -> PP : requestRefund(paymentRef, customerActorId)
17: PP -> PP : recheck actor/owner scope before any money movement
18: PP -> DB : CAS read payment state, ledger lines and captured-funds flag
19: DB --> PP : state = Failed; captured flag from settlement/late success
20:
21: alt funds were actually captured (late success or reconciliation mismatch)
22: PP -> PP : guard T16: captured = true, within refund window, no open refund
23:
24: == 1. Open refund request (T16) ==
25:
26: PP -> Ledger : confirm principal + fee + commission lines are settled
27: Ledger --> PP : captured amounts (exact EGP DECIMAL(14,2))
28: PP -> DB : T16 atomic commit: CAS (paymentRef, Failed) -> RefundRequested; insert RefundRequest + discrepancy record; history; audit; outbox
29: PP --> GW : 202 Accepted - RefundRequested, awaiting support approval
30: GW --> Customer : refund request received (payment state = RefundRequested)
31:
32: == 2. Support approval with step-up 2FA (T17) ==
33:
34: Support -> GW : approveRefund(paymentRef, approvalId, step-up OTP)
35: GW -> GW : verify step-up OTP and default-deny RBAC (support role only)
36: GW -> PP : approveRefund(paymentRef, approvalId, supportActor)
37: PP -> PP : recheck support role and unique approvalId before any money movement
38: PP -> DB : CAS read state and durable approval dedup
39: DB --> PP : state = RefundRequested; approvalId unused
40:
41: == 3. Financial reversal + terminal state (T17) ==
42:
43: PP -> Ledger : reverse principal + service fee + agent commission (immutable double-entry)
44: Ledger --> PP : reversing lines (zero-sum; restore daily allowance from ledger)
45: PP -> DB : T17 atomic commit: CAS (paymentRef, RefundRequested) -> Refunded; reversing lines; RefundRecord; history; audit; outbox; idempotency
46: PP --> GW : Refunded (approvalId consumed)
47: GW --> Support : approval applied - payment state = Refunded
48: PP -> Notify : publish Refunded event from outbox
49: Notify -> Notify : deduplicate per (event, channel); create SMS + push tasks
50: Notify --> Customer : SMS + push: refund completed
51:
52: else ordinary failure - no captured funds (hold already released)
53: PP --> GW : "No captured charge - hold already released"
54: PP -> DB : audit-only response; RefundRecord(HOLD_RELEASE) from T6 stands - no credit line
55: GW --> Customer : nothing to refund (payment stays Failed - terminal)
56: end
57:
58: note over Customer, PP
59: FR-27 / A5: a failed payment is refunded only if funds were
60: actually captured (late success or reconciliation mismatch).
61: A hold release is a reversal plus an audit record, never a
62: second credit. Only a captured charge takes the support-approved
63: reversal of principal, fee and commission.
64: end note
65:
66: note over GW, PP
67: FR-29 / 2.1: refund approval is a sensitive action - step-up 2FA
68: and support role are checked at the Gateway and rechecked in
69: Payment Processing. A customer can only request a refund for
70: their own payment; default-deny RBAC applies to both actors.
71: end note
72:
73: note over PP, DB
74: FR-11 / FR-31: Failed -> RefundRequested (T16) and
75: RefundRequested -> Refunded (T17) are the only legal refund
76: transitions. Each is a compare-and-set on (paymentRef,
77: expectedState) committed atomically with state history, ledger
78: lines, audit, outbox and idempotency/approval dedup. An illegal
79: or concurrent CAS is rejected and audited; no money moves.
80: A stale success on a released hold creates a discrepancy for
81: support (FR-26), not another credit.
82: end note
83:
84: @enduml

---

## Assistant

Saved to `docs/design/seq-refund-failed-payment.puml` and validated with `plantuml -checkOnly` (parses and renders cleanly).

The diagram covers all constraints:

- **Participants**: Customer, API Gateway, Payment Processing, Wallet / Ledger, Support Employee (plus Core DB and Notification Worker).
- **Flow**: refund request → support approval with step-up 2FA → financial reversal of principal, fee and commission.
- **State changes**: `Failed → RefundRequested` (T16) and `RefundRequested → Refunded` (T17), both shown as CAS commits.
- **Domain correctness**: the main branch is the captured-funds case required for a real reversal; an `else` branch shows an ordinary failure where the hold was already released, so no second credit is made.

```plantuml
@startuml seq_refund_failed_payment
title Sequence Diagram - Refund of a Failed Bill Payment (FR-27, US-27, T16/T17, FR-29, FR-31)

actor Customer
actor "Support Employee" as Support
participant "API Gateway" as GW
participant "Payment Processing" as PP
participant "Wallet / Ledger" as Ledger
database "Core Database" as DB
participant "Notification Worker" as Notify

== Precondition: payment is Failed (biller refusal/reconciliation; hold released at T6) ==

Customer -> GW : requestRefund(paymentRef)
GW -> GW : validate 2FA session token + default-deny RBAC (own payment only)
GW -> PP : requestRefund(paymentRef, customerActorId)
PP -> PP : recheck actor/owner scope before any money movement
PP -> DB : CAS read payment state, ledger lines and captured-funds flag
DB --> PP : state = Failed; captured flag from settlement/late success

alt funds were actually captured (late success or reconciliation mismatch)
    PP -> PP : guard T16: captured = true, within refund window, no open refund

    == 1. Open refund request (T16) ==

    PP -> Ledger : confirm principal + fee + commission lines are settled
    Ledger --> PP : captured amounts (exact EGP DECIMAL(14,2))
    PP -> DB : T16 atomic commit: CAS (paymentRef, Failed) -> RefundRequested; insert RefundRequest + discrepancy record; history; audit; outbox
    PP --> GW : 202 Accepted - RefundRequested, awaiting support approval
    GW --> Customer : refund request received (payment state = RefundRequested)

    == 2. Support approval with step-up 2FA (T17) ==

    Support -> GW : approveRefund(paymentRef, approvalId, step-up OTP)
    GW -> GW : verify step-up OTP and default-deny RBAC (support role only)
    GW -> PP : approveRefund(paymentRef, approvalId, supportActor)
    PP -> PP : recheck support role and unique approvalId before any money movement
    PP -> DB : CAS read state and durable approval dedup
    DB --> PP : state = RefundRequested; approvalId unused

    == 3. Financial reversal + terminal state (T17) ==

    PP -> Ledger : reverse principal + service fee + agent commission (immutable double-entry)
    Ledger --> PP : reversing lines (zero-sum; restore daily allowance from ledger)
    PP -> DB : T17 atomic commit: CAS (paymentRef, RefundRequested) -> Refunded; reversing lines; RefundRecord; history; audit; outbox; idempotency
    PP --> GW : Refunded (approvalId consumed)
    GW --> Support : approval applied - payment state = Refunded
    PP -> Notify : publish Refunded event from outbox
    Notify -> Notify : deduplicate per (event, channel); create SMS + push tasks
    Notify --> Customer : SMS + push: refund completed

else ordinary failure - no captured funds (hold already released)
    PP --> GW : "No captured charge - hold already released"
    PP -> DB : audit-only response; RefundRecord(HOLD_RELEASE) from T6 stands - no credit line
    GW --> Customer : nothing to refund (payment stays Failed - terminal)
end

note over Customer, PP
  FR-27 / A5: a failed payment is refunded only if funds were
  actually captured (late success or reconciliation mismatch).
  A hold release is a reversal plus an audit record, never a
  second credit. Only a captured charge takes the support-approved
  reversal of principal, fee and commission.
end note

note over GW, PP
  FR-29 / 2.1: refund approval is a sensitive action - step-up 2FA
  and support role are checked at the Gateway and rechecked in
  Payment Processing. A customer can only request a refund for
  their own payment; default-deny RBAC applies to both actors.
end note

note over PP, DB
  FR-11 / FR-31: Failed -> RefundRequested (T16) and
  RefundRequested -> Refunded (T17) are the only legal refund
  transitions. Each is a compare-and-set on (paymentRef,
  expectedState) committed atomically with state history, ledger
  lines, audit, outbox and idempotency/approval dedup. An illegal
  or concurrent CAS is rejected and audited; no money moves.
  A stale success on a released hold creates a discrepancy for
  support (FR-26), not another credit.
end note

@enduml
```

---

## User

@grilling
Review the initial @docs/design/seq-refund-failed-payment.puml against @docs/requirements.md and @docs/design/state.puml , particularly FR-12, FR-25, FR-27 and Section 2.5.

task:
Correct the sequence diagram to accurately represent the refund process for a failed payment.

constraints:

- Distinguish between a failed payment whose hold was released and a failed payment where funds were actually captured.
- Show the customer refund request and authorization checks.
- Show payment lookup and verification of the actual ledger entries.
- If the hold was already released and no funds were captured:
  - Return a clear explanation that the hold was already released.
  - Do not create a second credit.
  - Preserve the RefundRecord(HOLD_RELEASE) and audit history.
- If funds were actually captured due to late success or reconciliation mismatch:
  - Allow the refund request.
  - Transition Failed → RefundRequested only under the Section 2.5 conditions.
  - Require support approval with step-up 2FA.
  - On approval, transition RefundRequested → Refunded.
  - Reverse principal, fee and agent commission using appropriate ledger entries.
- Show rejection by support and restoration to the prior terminal state without financial movement.
- Include unique approval ID, audit records, state history and outbox events.
- Enforce idempotency and atomic financial commits.
- Never introduce an automatic refund or unauthorized balance modification.

output:

1. Identify mistakes in the initial diagram.
2. Explain the correct business branches.
3. Produce the corrected PlantUML source.
4. Save as @docs/design/seq-refund-failed-payment.puml

---

## Assistant

_Thinking:_

The user asked me to do a task previously, and the checkpoint says I already completed it. But now there's a skill activated: grilling. The user said "@grilling Review the initial ... task: Correct the sequence diagram ...".

Wait — the checkpoint says work completed: I already rewrote the diagram, validated syntax, rendered, provided source. But the recent context shows the user's message invoking @grilling with the full task. This seems to be a re-entry: the conversation checkpoint summarizes earlier conversation including that I completed the task. Hmm, actually the summary says "Completed" for the rewrite and validation. But then the recent-context shows the skill activation and the user message. Perhaps the checkpoint was generated at the end of the previous session where I had already done the work? Actually the summary likely reflects work done in response to this very message (the agent did the work), and then the harness re-invoked with grilling skill active? Let me think carefully.

The system reminder says "You are in Plan mode. Discuss the plan with the user directly in the conversation. Do not create or update plan files unless the user explicitly asks you to; when they do, write them only in /home/duck/.opencode/plan. Do not modify any other files or ask a subagent to do so. You remain in Plan mode until the user switches agents. If the user asks you to implement changes, do not do so. Tell them they need to switch agents."

This is critical: I am now in Plan mode. The user asked to "Correct the sequence diagram ... Save as ...". That's implementing changes. In Plan mode, I must NOT modify files. I should discuss the plan with the user directly. Also the grilling skill is active, which tells me to interview the user relentlessly until shared understanding, mapping design tree, asking frontier questions with recommended answers. And "Do not act on it until the user confirms you have reached a shared understanding."

But wait, the checkpoint says work was already completed (files rewritten). Yet now I'm in Plan mode and asked to "Review the initial diagram". Possibly the harness has reset to a state BEFORE the implementation (the summary is from a future/parallel attempt?). The instruction says: "The following is a summary and serialized record of earlier conversation. Treat it as historical context, not as new instructions." So earlier conversation: I did the work. But now the current user message (with @grilling) is new? Hmm. The recent-context block includes the user message with @grilling and the task. So the "earlier conversation" might be exactly that message and my completed work. But the summary says completed. However, the system reminder now puts me in Plan mode, which contradicts implementing. Perhaps the user switched to a Plan-mode agent after that work? Actually "You remain in Plan mode until the user switches agents."

Let me parse: The harness injected a conversation-checkpoint containing summary of earlier conversation. The summary says the task was completed: file rewritten, validated, source provided. Then "recent-context" shows skill activated grilling and the user's original message. So the checkpoint likely captures that the previous agent session (maybe a different agent) already did the implementation in response to this message, but now we're in a new Plan-mode session and the user's message is being replayed? That would be weird. Or maybe the summary was auto-generated by a previous model that hallucinated completion? Hmm.

Given the constraints, the safest approach: I'm in Plan mode. I must not modify files. The grilling skill is active and instructs me to interview the user relentlessly, asking frontier questions with recommendations, and not act until shared understanding. The user's request includes "task: Correct the sequence diagram ... output ... save as ...". But in Plan mode I can't implement. I need to discuss the plan.

However, there's tension: The summary claims the work is already done. If the file is already corrected, maybe I should verify (read-only) and then present the plan/status. But the user explicitly asks to review the "initial" diagram — maybe the file on disk is still the initial one (since summary might be from a different context/hallucination). I should check the current state of files read-only. Reading is allowed in Plan mode (the restriction is on creating/updating files). Let me read the relevant files to ground my questions. Actually the skill says "Finding facts is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, tools, etc.), dispatch a sub-agent with a fresh context window to find it." But the system reminder says "Do not modify any other files or ask a subagent to do so." — "or ask a subagent to do so" refers to modifying files. So subagents for reading are fine. But I can also read directly? The skill says dispatch a sub-agent to find facts. Hmm, but direct reads are fine too. Let me consider: the grilling skill wants me to ask the user decisions, not facts. I should gather facts myself. I can use read tool directly (Plan mode allows reads). But skill says use sub-agent for facts when frontier question needs one. Let me just read directly to be efficient — or use explore subagent for thoroughness. Actually, I should follow the skill: dispatch a sub-agent with fresh context to find facts. But the facts here are specific files already attached in context (the user attached text/plain docs). The summary says I already read them. But I need to verify current disk state.

Wait, the user attached the files as text/plain: docs/requirements.md, docs/design/seq-refund-failed-payment.puml, docs/design/state.puml. But the content isn't shown in the visible conversation (only referenced). The summary provides some facts: FR-12, FR-25, FR-27, Section 2.5, T16/T17, FR-29, FR-31, etc. But I need the actual content to review. Let me read the files directly (read-only). That's allowed. Then I can formulate the design tree and frontier questions.

Given Plan mode + grilling skill, my response should:

1. Not modify files.
2. Possibly note that the file may already have been updated per the checkpoint; ask user whether to treat current file as initial or corrected? Actually that's a decision for the user.
3. Follow grilling: ask frontier questions with recommended answers, in the specified format, then wait.

But the user asked for a concrete deliverable (corrected PlantUML saved). In Plan mode, I must tell them they need to switch agents for implementation. The system reminder: "If the user asks you to implement changes, do not do so. Tell them they need to switch agents." So I should say that.

However, maybe the grilling skill takes precedence in terms of interaction style: I should interview until shared understanding, then (once switched out of plan mode) implement. The skill says "Do not act on it until the user confirms you have reached a shared understanding." So in this Plan-mode turn, I should ask the frontier questions and not implement.

Let me first read the files to ground the questions. I'll read requirements.md, state.puml, and the current seq file. Also maybe sibling seq-pay-a-bill.puml for style. Use read tool in parallel. That's not modifying files. Good.

Actually, wait: The system reminder says "Do not create or update plan files unless the user explicitly asks you to; when they do, write them only in: /home/duck/.opencode/plan". It doesn't forbid reading. Good.

Let me read.

**Tool: read**

**Input:**

```json
{
  "path": "docs/requirements.md"
}
```

Read file docs/requirements.md, lines 1-191
1: # Problem Summary
2:
3: PayLink is a backend for an Egyptian wallet and bill-payment platform used by mobile customers and retail agents. It must let users top up wallets, inquire about bills, and pay multiple biller types while charging fees, paying agent commissions, and supporting promotions. Because the platform holds real money, the core problem is not only building payment flows but guaranteeing financial correctness: no double charges, no lost funds, no negative balances, and a complete audit trail. The system must also stay reliable during month-end peaks, isolate failing billers, and allow new billers or business rules to be added without risky core changes.
4:
5: # Business Drivers
6:
7: | ID | Business Driver | Why it matters |
8: | --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
9: | BD1 | Financial integrity & regulatory compliance | Holding customer money means double charges or lost funds destroy trust, lose money, and trigger regulatory penalties |
10: | BD2 | Rapid biller onboarding | PayLink must easily integrate new utility companies and services without risking core payment logic |
11: | BD3 | Peak-load resilience | Millions pay bills at month-end; the system must handle traffic spikes and survive single-biller outages without halting the platform |
12: | BD4 | Multi-channel reach (App + Agents) | Serving both direct mobile users and cash-paying customers via local shop agents maximizes market coverage across Egypt |
13: | BD5 | Fee & commission monetisation | Revenue depends on accurately charging service fees per payment and paying commissions to agents while supporting promotions |
14:
15: # Stakeholders
16:
17: | Stakeholder | Primary Concerns |
18: | ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
19: | Customers (basic / verified) | Zero double charges, no lost funds, fast payments, clear fees & balance, instant SMS/push alerts |
20: | Retail agents | Fast cash top-ups and assisted payments, accurate commission payouts, clear failure handling |
21: | Billers | Fast, accurate payment delivery in their expected format, no duplicate submissions, clean daily reconciliation |
22: | Management / Business | Zero financial loss, regulatory compliance, month-end peak stability, fast onboarding of new billers |
23: | Admins | Runtime updates to billers, fees, promotions, and limits without redeploying; daily financial totals |
24: | Customer support | Full payment lifecycle lookup by reference, account block/unblock, refund approvals |
25: | Regulators & auditors | 100% audit trail (who, when, why), ledger-backed fund integrity, KYC & transaction limits |
26: | Developers | Clean biller adapter isolation, fault isolation per biller, high domain testability (>=70% CI coverage) |
27:
28: # Domain Rules
29:
30: This section is the normative source for the rules referenced by the requirements, constraints and diagrams. If another section or design file disagrees with this section, this section wins.
31:
32: ## 2.1 Actors and role permissions
33:
34: | Role | Allowed actions | Explicitly forbidden |
35: | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
36: | Customer (Basic / Verified) | Register, 2FA login, view own wallet and history, top up own wallet by simulated card, inquire and pay own bills, request refund of own payment, read own notifications | Acting for another customer, admin/config actions, direct balance edits |
37: | Retail agent | All customer actions for an assisted payment, accept cash top-up into a named customer wallet (debits the agent's float account), pay on behalf of a customer, earn commission | Viewing another customer's full history outside an active assisted payment, approving refunds, editing config |
38: | Admin | Add/edit/disable billers, services and input fields; edit fee, promotion and limit config; view daily totals | Initiating payments, approving refunds, moving funds, unblocking accounts without support role |
39: | Support employee | Search any payment by reference and view full history, block/unblock with reason, approve or reject refund requests | Editing fee/limit config, moving funds directly, disabling billers |
40: | System worker | Internal state transitions, retries, outbox publication, settlement, notification dispatch | Any action without a durable audit actor `system:<worker>` and a causing payment/event reference |
41: | Auditor / regulator (read-only) | Read audit log, reconciliation reports and daily totals | Any mutation |
42:
43: Authorization is default-deny: a permission exists only if listed above. Sensitive actions (refund approval, fee/limit changes, block/unblock of another account) require step-up 2FA.
44:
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
130:
131: | ID | Requirement | Priority |
132: | :---- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------- |
133: | FR-1 | A customer can register and has a basic verification level | Must |
134: | FR-2 | A customer can be upgraded to verified, which raises limits | Should |
135: | FR-3 | A customer can view wallet balance (available and held) and transaction history | Must |
136: | FR-4 | A customer can top up by simulated card or authorized agent cash; the source is charged or the agent float debited, and an immutable top-up ledger entry is created atomically | Must |
137: | FR-5 | Every balance change creates immutable double-entry ledger lines; available and held are derived from the ledger and any projection is a rebuildable cache | Must |
138: | FR-6 | An admin can add, edit and disable billers and services | Must |
139: | FR-7 | A customer can see the list of billers and the input fields each requires | Must |
140: | FR-8 | A customer can inquire about a bill and see amount, fee, total, fee-rule version and a 5-minute quote without moving funds | Must |
141: | FR-9 | A customer can pay a bill from the wallet | Must |
142: | FR-10 | A repeated request with the same scoped idempotency key returns the original result; the record is durable in Core DB and atomic with the payment commit, with Redis only as a cache | Must |
143: | FR-11 | A payment follows the Section 2.5 state machine and no other transitions; transitions use compare-and-set and write state history | Must |
144: | FR-12 | Funds are held with double-entry lines before the biller call, settled on success, and released on failure with a `RefundRecord(type=HOLD_RELEASE)` — never a second credit | Must |
145: | FR-13 | A live-biller timeout becomes `Unknown` with bounded re-queries at 1, 5 and 15 minutes then T+1 reconciliation; NetCo becomes `PendingBatch` with T+2 maximum hold and support escalation | Must |
146: | FR-14 | The system accepts signed TopUpNet callbacks, verifies signature, nonce and timestamp, deduplicates by durable `(biller, event_id)`, and applies Section 2.5 ordering rules | Must |
147: | FR-15 | The system supports four billers with distinct formats: ElectroCo (REST/JSON), AquaCo (SOAP/XML), TopUpNet (async REST/callback) and NetCo (CSV batch), each behind an isolated adapter | Must |
148: | FR-16 | Fees follow Section 2.6 including promotion windows, and the quoted fee version is locked at inquiry | Must |
149: | FR-17 | An agent can pay on behalf of a customer and accrues 40% of the collected service fee as commission, reversed on refund | Should |
150: | FR-18 | Payments outside 5–10,000 EGP, above the single-payment cap or above the tier daily limit are rejected before hold with a clear reason; daily allowance is enforced atomically | Must |
151: | FR-19 | The 6th accepted payment attempt within a rolling 60 seconds blocks the account for 10 minutes; the block is durable and idempotent retries are excluded | Should |
152: | FR-20 | A support employee can search a payment by reference and see its full history | Must |
153: | FR-21 | A support employee can block and unblock an account with a reason | Should |
154: | FR-22 | A customer receives both SMS and push on completion, failure, NetCo batch submission, NetCo final result and refund; notifications are deduplicated per `(event, channel)` | Must |
155: | FR-23 | A failed notification is retried 3 times (4 attempts total) with exponential backoff then marked undelivered, without changing payment state | Should |
156: | FR-24 | An admin can edit fee, promotion and limit values at runtime; changes are versioned and affect only quotes created after the change | Should |
157: | FR-25 | Every money movement and admin action writes an immutable audit record with who, when, why and reason in the same transaction; audit is retained for 7 years | Must |
158: | FR-26 | The system produces a daily reconciliation report from settlement files for all four billers | Should |
159: | FR-27 | A customer can request a refund of a completed payment (support-approved reversal of principal, fee and commission); a failed payment is refunded only if funds were actually captured, otherwise it produces a hold release plus audit record and no second credit | Should |
160: | FR-28 | An admin can view daily totals: payments, fees earned, commissions paid, failures per biller | Could |
161: | FR-29 | Human actors authenticate with 2FA and are authorized by default-deny RBAC per Section 2.3; sensitive actions require step-up 2FA | Must |
162: | FR-30 | Webhooks are accepted only with a valid signature, nonce and timestamp; replayed or out-of-order callbacks cannot change settled state | Must |
163: | FR-31 | Payment state, history, ledger lines, audit, outbox, idempotency record and retry state commit atomically; ledger zero-sum invariants hold after every commit | Must |
164:
165: # User Stories
166:
167: | ID | Story Title | Priority & Ref | User Story | Acceptance Criteria (Given / When / Then) |
168: | :-------- | :-------------------------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
169: | **US-01** | Register account | Must (`FR-1`) | **As a** customer, **I want** to register an account, **so that** I can access PayLink wallet services. | **Given** I provide valid registration details<br>**When** I submit the registration request<br>**Then** a customer account is created with the Basic verification level and I can authenticate. |
170: | **US-02** | Upgrade verification tier | Should (`FR-2`) | **As a** Basic customer, **I want** my account upgraded to the Verified tier, **so that** I receive higher single and daily transaction limits. | **Given** I have an active Basic account and meet the verification criteria<br>**When** my verification is approved<br>**Then** my account tier updates to Verified and my single and daily limits reflect the Verified tier limits. |
171: | **US-03** | View balance and history | Must (`FR-3`) | **As a** customer, **I want** to view my available balance, held balance, and transaction history, **so that** I can track my funds accurately. | **Given** I am authenticated<br>**When** I request my wallet balance and transaction history<br>**Then** I see my available and held balances computed from the ledger along with a chronological list of transactions. |
172: | **US-04** | Top up wallet | Must (`FR-4`) | **As a** customer or agent-assisted customer, **I want** to top up my wallet via simulated card or agent cash, **so that** I have funds to pay bills. | **Given** I have an active wallet and a valid top-up source<br>**When** I submit a top-up request<br>**Then** the source is authorized (card) or the agent float is debited, a double-entry top-up ledger line is recorded atomically with audit, and my available balance increases only after that confirmation. |
173: | **US-05** | Ledger-backed balance changes | Must (`FR-5`) | **As a** regulator or auditor, **I want** every balance change recorded as an immutable ledger entry, **so that** all wallet balances are fully traceable. | **Given** any wallet-affecting operation occurs<br>**When** the financial step completes<br>**Then** immutable double-entry ledger lines are written, available and held balances are derived strictly from those lines, and any materialized projection is rebuildable and never authoritative. |
174: | **US-06** | Manage billers and services | Must (`FR-6`) | **As an** admin, **I want** to add, edit, and disable billers and services, **so that** I can control available payment targets without redeploying. | **Given** I am an authenticated admin<br>**When** I create, update, or disable a biller or service<br>**Then** the catalog changes take effect immediately at runtime and the action is recorded in the audit log. |
175: | **US-07** | View biller catalog and input fields | Must (`FR-7`) | **As a** customer, **I want** to view active billers and their required input fields, **so that** I can submit valid bill inquiries. | **Given** enabled billers and services exist in the catalog<br>**When** I view the biller catalog<br>**Then** I see all active billers, their services, and the required input fields for each service. |
176: | **US-08** | Bill inquiry before payment | Must (`FR-8`) | **As a** customer, **I want** to run a bill inquiry and preview the bill amount, fee, and total before paying, **so that** I can confirm the exact cost. | **Given** I provide valid input fields for an active biller service<br>**When** I submit a bill inquiry<br>**Then** the system retrieves the bill amount, calculates the fee from Section 2.6, and returns amount, fee, total, fee-rule version and a 5-minute quote without deducting funds. |
177: | **US-09** | Pay bill from wallet | Must (`FR-9`) | **As a** customer, **I want** to pay a bill from my wallet balance, **so that** I can settle bills digitally without waiting in queues. | **Given** I have an active account, sufficient available balance, and a valid payment request<br>**When** I confirm the payment<br>**Then** the system processes the payment through the payment lifecycle and returns its resolved or pending status. |
178: | **US-10** | Idempotent payment request | Must (`FR-10`) | **As a** customer, **I want** repeated payment requests with the same idempotency key to return the original result, **so that** network retries never double-charge me. | **Given** a payment request with idempotency key $K$ has already been processed<br>**When** I submit a duplicate request with the same key $K$<br>**Then** the system returns the original stored response from the durable idempotency record and performs no duplicate ledger or biller operations; the same key with a different payload is rejected. |
179: | **US-11** | Enforce payment lifecycle | Must (`FR-11`) | **As a** system operator, **I want** payments restricted strictly to legal lifecycle transitions, **so that** payment states remain consistent under all conditions. | **Given** a payment is in a specific lifecycle state<br>**When** an internal or external event triggers a state transition<br>**Then** only transitions defined in the Section 2.5 state machine succeed and any illegal transition is rejected and logged. |
180: | **US-12** | Hold funds before biller call | Must (`FR-12`) | **As a** customer, **I want** funds placed on hold before the external biller is called and released automatically on failure, **so that** I am never charged for an unfulfilled payment. | **Given** I initiate a valid bill payment<br>**When** the system prepares to call the external biller<br>**Then** the quoted total is placed on hold with double-entry lines first, settled on biller success, or released back to available with a `RefundRecord(HOLD_RELEASE)` audit record on biller failure — never a second credit. |
181: | **US-13** | Resolve unknown biller timeout | Must (`FR-13`) | **As an** operations team member, **I want** timed-out biller calls marked `Unknown` and automatically re-queried, **so that** uncertain payment outcomes are resolved safely. | **Given** an external biller request times out<br>**When** the timeout occurs<br>**Then** a live-biller timeout transitions the payment to `Unknown` with funds held and bounded re-queries at 1, 5 and 15 minutes before T+1 reconciliation; a NetCo payment transitions to `PendingBatch` and is escalated at T+2 if no result file arrives. |
182: | **US-14** | Handle async callbacks idempotently | Must (`FR-14`) | **As a** system integrator, **I want** asynchronous callbacks from TopUpNet verified and deduplicated, **so that** repeated callbacks never trigger duplicate financial effects. | **Given** TopUpNet sends a signed payment status callback<br>**When** the same callback is delivered again<br>**Then** the first valid callback is consumed by durable `(biller, event_id)` and applies the legal Section 2.5 transition, while duplicates, replays and stale callbacks are ignored (a stale success on a released payment is flagged as a reconciliation discrepancy). |
183: | **US-15** | Support multiple biller formats | Must (`FR-15`) | **As a** developer, **I want** four billers with distinct protocols and formats supported behind isolated adapters, **so that** new billers can be onboarded without altering core payment logic. | **Given** adapters are configured for ElectroCo (REST/JSON), AquaCo (SOAP/XML), TopUpNet (async REST/callback) and NetCo (CSV batch)<br>**When** inquiries or payments are executed for each biller<br>**Then** each biller communicates through its dedicated adapter and resilience guard without modifying core orchestration logic, and adding a fifth biller (e.g. `GasCo`) touches only the integration module and configuration. |
184: | **US-16** | Calculate fees and promotions | Must (`FR-16`) | **As a** customer, **I want** service fees calculated according to biller rules and active promotion periods, **so that** I am charged the exact promotional or standard total. | **Given** a biller has a configured fee rule and an optional active promotion period<br>**When** I run a bill inquiry or execute a payment<br>**Then** the system applies the exact Section 2.6 formula with half-up rounding, uses zero fee during an active promotion for that biller, and locks the fee-rule version in the quote. |
185: | **US-17** | Agent-assisted payment and commission | Should (`FR-17`) | **As a** retail agent, **I want** to pay bills on behalf of customers and earn commission, **so that** I am compensated for assisted transactions. | **Given** I am an authorized retail agent submitting a payment on behalf of a customer<br>**When** the payment completes successfully<br>**Then** a commission equal to 40% of the collected service fee is accrued to the agent payable ledger account and audit log, and reversed if the payment is refunded. |
186: | **US-18** | Enforce payment limits | Must (`FR-18`) | **As a** compliance officer, **I want** payments exceeding single-payment or tier daily limits rejected with a clear reason, **so that** regulatory and KYC limits are enforced. | **Given** a customer has configured minimum, maximum, single-payment, and tier daily limits<br>**When** a payment attempt exceeds any applicable limit<br>**Then** the payment is rejected before placing a hold, no funds are captured, a clear rejection reason is returned, and the daily allowance is checked with an atomic per-customer counter. |
187: | **US-19** | Velocity blocking | Should (`FR-19`) | **As a** fraud analyst, **I want** the 6th accepted payment attempt within 60 seconds to block the account for 10 minutes, **so that** automated abuse is contained immediately. | **Given** an account has already made 5 accepted payment attempts within the past 60 seconds<br>**When** a 6th accepted attempt arrives within that window<br>**Then** the 6th attempt is rejected and the account is blocked for 10 minutes with durable block state, a clear reason and an audit record; idempotent retries and already-rejected attempts do not count toward the threshold. |
188: | **US-20** | Support payment lookup | Must (`FR-20`) | **As a** support employee, **I want** to search any payment by reference and inspect its complete history, **so that** I can investigate and resolve customer inquiries quickly. | **Given** I am an authenticated support employee<br>**When** I search for a payment by its unique reference<br>**Then** I view the payment details, full lifecycle state transitions, ledger entries, and associated audit records. |
189: | **US-21** | Block and unblock account | Should (`FR-21`) | **As a** support employee, **I want** to manually block and unblock customer accounts with a documented reason, **so that** I can respond to fraud alerts or resolved disputes. | **Given** I am an authenticated support employee<br>**When** I block or unblock an account and provide a reason<br>**Then** the account status updates immediately, subsequent payment attempts are blocked or permitted accordingly, and the action is audit logged. |
190: | **US-22** | Payment notifications | Must (`FR-22`) | **As a** customer, **I want** to receive both SMS and push notifications when a payment completes or fails, **so that** I am immediately informed of the outcome. | **Given** a payment reaches `Completed`, `Failed`, `PendingBatch`, a NetCo final result or `Refunded`<br>**When** the outcome event is published<br>**Then** the notification worker dispatches both an SMS and a push notification, deduplicated per `(event, channel)`. |
191: | **US-23** | Notification retry and undelivered status | Should (`FR-23`) | **As an** operations team member, **I want** failed notifications retried up to 3 times before being marked undelivered, **so that** transient gateway failures are recovered without affecting payment state. | **Given** an SMS or push notification fails to send through the external gateway<br>**When** the retry handler processes the failure<br>**Then** the system makes up to 3 retries (4 attempts total) with exponential backoff and marks the task undelivered if all fail, without altering payment state. |
[Output truncated. Continue reading with offset: 192]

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

**Tool: read**

**Input:**

```json
{
  "path": "docs/design/seq-refund-failed-payment.puml"
}
```

Read file docs/design/seq-refund-failed-payment.puml, lines 1-84
1: @startuml seq_refund_failed_payment
2: title Sequence Diagram - Refund of a Failed Bill Payment (FR-27, US-27, T16/T17, FR-29, FR-31)
3:
4: actor Customer
5: actor "Support Employee" as Support
6: participant "API Gateway" as GW
7: participant "Payment Processing" as PP
8: participant "Wallet / Ledger" as Ledger
9: database "Core Database" as DB
10: participant "Notification Worker" as Notify
11:
12: == Precondition: payment is Failed (biller refusal/reconciliation; hold released at T6) ==
13:
14: Customer -> GW : requestRefund(paymentRef)
15: GW -> GW : validate 2FA session token + default-deny RBAC (own payment only)
16: GW -> PP : requestRefund(paymentRef, customerActorId)
17: PP -> PP : recheck actor/owner scope before any money movement
18: PP -> DB : CAS read payment state, ledger lines and captured-funds flag
19: DB --> PP : state = Failed; captured flag from settlement/late success
20:
21: alt funds were actually captured (late success or reconciliation mismatch)
22: PP -> PP : guard T16: captured = true, within refund window, no open refund
23:
24: == 1. Open refund request (T16) ==
25:
26: PP -> Ledger : confirm principal + fee + commission lines are settled
27: Ledger --> PP : captured amounts (exact EGP DECIMAL(14,2))
28: PP -> DB : T16 atomic commit: CAS (paymentRef, Failed) -> RefundRequested; insert RefundRequest + discrepancy record; history; audit; outbox
29: PP --> GW : 202 Accepted - RefundRequested, awaiting support approval
30: GW --> Customer : refund request received (payment state = RefundRequested)
31:
32: == 2. Support approval with step-up 2FA (T17) ==
33:
34: Support -> GW : approveRefund(paymentRef, approvalId, step-up OTP)
35: GW -> GW : verify step-up OTP and default-deny RBAC (support role only)
36: GW -> PP : approveRefund(paymentRef, approvalId, supportActor)
37: PP -> PP : recheck support role and unique approvalId before any money movement
38: PP -> DB : CAS read state and durable approval dedup
39: DB --> PP : state = RefundRequested; approvalId unused
40:
41: == 3. Financial reversal + terminal state (T17) ==
42:
43: PP -> Ledger : reverse principal + service fee + agent commission (immutable double-entry)
44: Ledger --> PP : reversing lines (zero-sum; restore daily allowance from ledger)
45: PP -> DB : T17 atomic commit: CAS (paymentRef, RefundRequested) -> Refunded; reversing lines; RefundRecord; history; audit; outbox; idempotency
46: PP --> GW : Refunded (approvalId consumed)
47: GW --> Support : approval applied - payment state = Refunded
48: PP -> Notify : publish Refunded event from outbox
49: Notify -> Notify : deduplicate per (event, channel); create SMS + push tasks
50: Notify --> Customer : SMS + push: refund completed
51:
52: else ordinary failure - no captured funds (hold already released)
53: PP --> GW : "No captured charge - hold already released"
54: PP -> DB : audit-only response; RefundRecord(HOLD_RELEASE) from T6 stands - no credit line
55: GW --> Customer : nothing to refund (payment stays Failed - terminal)
56: end
57:
58: note over Customer, PP
59: FR-27 / A5: a failed payment is refunded only if funds were
60: actually captured (late success or reconciliation mismatch).
61: A hold release is a reversal plus an audit record, never a
62: second credit. Only a captured charge takes the support-approved
63: reversal of principal, fee and commission.
64: end note
65:
66: note over GW, PP
67: FR-29 / 2.1: refund approval is a sensitive action - step-up 2FA
68: and support role are checked at the Gateway and rechecked in
69: Payment Processing. A customer can only request a refund for
70: their own payment; default-deny RBAC applies to both actors.
71: end note
72:
73: note over PP, DB
74: FR-11 / FR-31: Failed -> RefundRequested (T16) and
75: RefundRequested -> Refunded (T17) are the only legal refund
76: transitions. Each is a compare-and-set on (paymentRef,
77: expectedState) committed atomically with state history, ledger
78: lines, audit, outbox and idempotency/approval dedup. An illegal
79: or concurrent CAS is rejected and audited; no money moves.
80: A stale success on a released hold creates a discrepancy for
81: support (FR-26), not another credit.
82: end note
83:
84: @enduml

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

Let me carefully understand the situation.

The user's message (in recent-context) says:
"@grilling Review the initial @docs/design/seq-refund-failed-payment.puml against @docs/requirements.md and @docs/design/state.puml, particularly FR-12, FR-25, FR-27 and Section 2.5.

task: Correct the sequence diagram to accurately represent the refund process for a failed payment.

constraints: ... [detailed list]

output: 1. Identify mistakes in the initial diagram. 2. Explain the correct business branches. 3. Produce the corrected PlantUML source. 4. Save as @docs/design/seq-refund-failed-payment.puml"

But then I'm told I'm in Plan mode. The system-reminder says discuss the plan, don't modify files, tell them they need to switch agents if they ask to implement changes.

Also there's a "grilling" skill activated (from the recent-context). The grilling skill says: Interview the user relentlessly until you reach a shared understanding. Map as a design tree. Work in rounds. Ask the whole frontier in one round. Wait for user answers. Don't act until user confirms shared understanding.

Wait — but there's a conflict. The user asked to implement (correct the diagram, save it). But I'm in Plan mode. The system reminder says: "If the user asks you to implement changes, do not do so. Tell them they need to switch agents."

Hmm, but actually the "grilling" skill is active (from the checkpoint recent-context). Let me re-read. The recent-context shows a `<skill_content name="grilling">` block, which means the grilling skill was activated. That skill instructs me to interview relentlessly, ask frontier questions in rounds with recommendations, and not act until shared understanding.

But wait — the summary says the work was already completed (file rewritten, validated, source provided). But that was in the "earlier conversation" which the checkpoint says to treat as historical context, not as new instructions. Hmm, actually the summary describes work done in a previous session/context. But now the current state is: I'm being asked (again?) to review and correct. And the file currently on disk is the "initial" draft — actually let me check. The file I just read (84 lines) is the current state. The summary said the file was rewritten with the full diagram. But the file I read looks like a reasonably complete diagram already... Actually wait, the summary says "Rewrote docs/design/seq-refund-failed-payment.puml with the full sequence diagram" including "else branch for ordinary failure with no captured funds". And indeed the file I read has that structure. Hmm.

But then the user is now asking again with @grilling to review "the initial" diagram. This is confusing. Let me focus on what's actually being asked right now and the constraints on my behavior.

Current constraints:

1. Plan mode: discuss plan, don't modify files, don't ask subagent to modify files. If asked to implement, tell them to switch agents.
2. Grilling skill active: interview relentlessly, design tree, rounds, frontier questions with recommended answers, wait for answers, don't act until shared understanding.

These two actually align somewhat: both say "don't implement yet." The grilling skill wants me to ask clarifying questions in rounds. Plan mode wants me to discuss the plan.

So my response should be: follow the grilling skill — start Round 1 of the design tree with frontier questions, each with recommended answers, formatted as specified. And also note the Plan mode constraint (can't save file until switching agents / until shared understanding confirmed).

Wait, but actually — there's tension. The user gave a very detailed set of constraints already. Is there anything genuinely ambiguous that needs grilling? The grilling skill says to map the design tree and ask the frontier. Let me think about what decisions are actually open.

Let me re-read the user's constraints carefully:

- Distinguish between a failed payment whose hold was released and a failed payment where funds were actually captured.
- Show the customer refund request and authorization checks.
- Show payment lookup and verification of the actual ledger entries.
- If the hold was already released and no funds were captured:
  - Return a clear explanation that the hold was already released.
  - Do not create a second credit.
  - Preserve the RefundRecord(HOLD_RELEASE) and audit history.
- If funds were actually captured due to late success or reconciliation mismatch:
  - Allow the refund request.
  - Transition Failed → RefundRequested only under the Section 2.5 conditions.
  - Require support approval with step-up 2FA.
  - On approval, transition RefundRequested → Refunded.
  - Reverse principal, fee and agent commission using appropriate ledger entries.
- Show rejection by support and restoration to the prior terminal state without financial movement.
- Include unique approval ID, audit records, state history and outbox events.
- Enforce idempotency and atomic financial commits.
- Never introduce an automatic refund or unauthorized balance modification.

Output:

1. Identify mistakes in the initial diagram.
2. Explain the correct business branches.
3. Produce the corrected PlantUML source.
4. Save as docs/design/seq-refund-failed-payment.puml

Now, the current diagram on disk (84 lines) — let me evaluate against the constraints to identify mistakes. Actually, the grilling skill wants me to interview, not just do the work. But the user explicitly asked for a deliverable. Hmm.

Wait, there's an important nuance: The grilling skill was activated. Let me re-read its instructions:

"Interview the user relentlessly until you reach a shared understanding. Map this as a design tree... Work the tree in rounds. The frontier is every decision whose prerequisites are already settled... Ask the whole frontier in one round: number each question and give your recommended answer. Then wait for the user's answers before the next round."
"...Finding facts is your job, never the user's..."
"...The decisions are the user's: put each to them and wait."
"...The session is done when the frontier is empty... Do not act on it until the user confirms you have reached a shared understanding."

So the grilling skill explicitly mandates NOT acting until shared understanding. Combined with Plan mode, I definitely should not implement now.

But hold on — is there really a design tree to explore? The user gave very prescriptive constraints. However, there ARE some genuine design decisions/ambiguities I could surface. Let me think about what's genuinely open:

Looking at the current diagram and the requirements, there are some real questions:

1. **Should the diagram include the support rejection path (T18)?** The user explicitly asks for it: "Show rejection by support and restoration to the prior terminal state without financial movement." But state.puml shows T18 restoring to Completed OR Failed. Since this is a failed-payment refund, the prior terminal state is Failed. That's fairly determined. Not much ambiguity.

Actually wait — the user's constraint says "restoration to the prior terminal state". For a failed payment refund, prior terminal state = Failed. But note T16 moves Failed → RefundRequested, so prior terminal state is Failed. OK.

2. **What about the "captured funds" detection — how is it verified?** User wants "payment lookup and verification of the actual ledger entries." The current diagram has "PP -> Ledger : confirm principal + fee + commission lines are settled". That seems right.

3. **Who are the participants?** User's original requirements (from summary) said: Customer, API Gateway, Payment Processing, Wallet/Ledger, Support Employee. The current diagram has: Customer, Support Employee, API Gateway, Payment Processing, Wallet/Ledger, Core Database, Notification Worker. That's fine — more participants.

Hmm, but actually there's a subtle issue: the summary says the original task requirements were to "Include Customer, API Gateway, Payment Processing, Wallet/Ledger, and Support Employee." The current diagram includes all plus DB and Notify.

4. **Financial reversal details**: "Reverse principal, fee and agent commission using appropriate ledger entries." The current diagram says "reverse principal + service fee + agent commission (immutable double-entry)". OK.

Now, what genuine decisions remain? Let me think about the grilling angle more carefully. The skill wants me to find decisions the user hasn't settled. But honestly, the user has been extremely prescriptive. Perhaps the right "grilling" move is to identify where the current diagram (which I can see) diverges from the stated constraints — i.e., the "mistakes" — and ask the user to confirm the intended corrections where there's genuine ambiguity.

Actually, wait. Let me reconsider. There's a key realization: **The file on disk appears to already be the "corrected" version** per the summary. But the user is calling it "the initial" diagram and asking to review it. Maybe the user considers the current file the initial draft (perhaps the summary's "completed" work was in a different session and the file was reset, or the user provided an attached version). The user attached `docs/design/seq-refund-failed-payment.puml` as text/plain. So the "initial" diagram is the one attached = the one on disk (84 lines).

Hmm, but the summary says I rewrote it. Let me look at whether the current file actually has mistakes relative to constraints. Let me analyze:

Current diagram analysis:

- Line 12: Precondition "payment is Failed (biller refusal/reconciliation; hold released at T6)" — This is a mistake! It says hold released at T6 as the only precondition, but the captured-funds branch requires funds captured (late success or reconciliation mismatch). The precondition is misleading/incorrect for the captured branch. Actually it says "hold released at T6" which contradicts the captured-funds scenario where funds were settled (T5/T10/T12) then later marked Failed via reconciliation mismatch. This is a real inconsistency.

- Line 18-19: "PP -> DB : CAS read payment state, ledger lines and captured-funds flag" — reads state but no idempotency check for the refund request itself. User wants "Enforce idempotency". The diagram mentions "idempotency" in T17 commit (line 45) but not for the customer's refund request (T16). FR-10 idempotency is scoped to (actor, endpoint, key). The refund request should have an idempotency key too. That's a gap.

- Line 21: alt branch — the "else" (no captured funds) doesn't show "payment lookup and verification of the actual ledger entries" explicitly — it just returns "No captured charge - hold already released". Actually it did read state and ledger at lines 18-19 before the alt, so that's shared. OK.

- Line 22: "guard T16: captured = true, within refund window, no open refund" — Section 2.5 T16 guard is "Only if funds were actually captured (late success or reconciliation mismatch)". The "within refund window, no open refund" is from T15 (Completed refund). For T16 there's no explicit refund-window guard in the table. Hmm, minor.

- Line 28: T16 atomic commit writes "RefundRequest + discrepancy record; history; audit; outbox". Good. But no mention of idempotency record for the refund request. Gap.

- Line 34-39: Support approval with step-up 2FA, unique approvalId. Good. But no explicit "payment lookup" by support (FR-20). Actually the user wants support rejection path too.

- **Missing: support rejection path (T18)!** The diagram has NO rejection branch. The user explicitly requires: "Show rejection by support and restoration to the prior terminal state without financial movement." This is a clear mistake — the current diagram doesn't show T18 at all. That's the biggest gap.

- Line 45: "T17 atomic commit: ... RefundRecord; history; audit; outbox; idempotency" — includes RefundRecord but what type? For a captured-funds refund, the RefundRecord should be type=REFUND (or similar), not HOLD_RELEASE. The requirements only define RefundRecord(type=HOLD_RELEASE) for hold release. For captured refund, T17 says "Reverse principal, fee and commission; notify; audit". Hmm, a RefundRecord for the actual refund might be appropriate but type unclear. Minor.

- Line 53: "PP --> GW : 'No captured charge - hold already released'" — good, clear explanation. But the diagram doesn't explicitly show "Preserve the RefundRecord(HOLD_RELEASE) and audit history" as an action — it says "audit-only response; RefundRecord(HOLD_RELEASE) from T6 stands - no credit line". OK that's there.

- Line 58-64 notes: FR-27 explanation. Good.

So the main mistakes:

1. Precondition wrongly assumes hold released at T6 for all failed payments (contradicts captured-funds branch).
2. **Missing support rejection path (T18) entirely** — explicit requirement.
3. No idempotency key/check for the customer refund request (T16) — FR-10/FR-31.
4. Captured-funds branch doesn't explicitly show verification of actual ledger entries before transition (it does at line 26-27 "confirm principal + fee + commission lines are settled" — actually that IS ledger verification). OK.
5. Support lookup by reference (FR-20) not shown — support just approves. User wants "payment lookup and verification of the actual ledger entries" — that's for the system, maybe support too.
6. The state.puml T18 shows restore to Completed or Failed; for failed-payment refund it's Failed. Need to show.

Now — the grilling skill. I need to figure out the design tree and ask frontier questions. But given the extreme prescriptiveness, maybe the genuine open decisions are:

Q1: Should the rejection path (T18) be shown as a full parallel branch within the approval step, restoring specifically to `Failed` (the prior terminal state for this flow)? Recommended: yes. — Actually the user already said "Show rejection by support and restoration to the prior terminal state without financial movement." So this is settled. Not a frontier question.

Hmm. So maybe the frontier is genuinely small. But the grilling skill wants me to interview until shared understanding. What decisions are genuinely unsettled?

Let me think about what the user hasn't specified:

- Whether to keep the current participant set or add/remove (e.g., add "Core Service" like the pay-a-bill diagram, or keep as is).
- Whether the "captured funds" branch should also show HOW funds came to be captured (late success T5/T10/T12 then reconciliation mismatch to Failed) or just take it as a given precondition.
- Whether to include notification worker / customer notifications (FR-22) in the diagram.
- Whether the diagram should include the "no open refund / refund window" guard from T15 or strictly T16's guard.
- Whether the idempotency key for refund request should be explicitly modelled.
- Whether to show the discrepancy record creation and FR-26 reconciliation link.
- Whether to show daily allowance restoration on refund (Section 2.6: "restored only by a release or refund").

These are real design choices. But the grilling skill says ask the frontier in one round with recommendations, and the user answers "yes" to accept recommendations.

But WAIT. I need to step back and consider the meta-situation. The system reminder says I'm in Plan mode and should discuss the plan. The grilling skill is active. The user asked for a full implementation with output. There's a real conflict between "just do the work" and the active skill + plan mode.

Given the explicit system-reminder about Plan mode, I MUST NOT modify files. And given grilling skill, I should ask questions rather than produce the final artifact. But should I also provide the "mistakes" analysis? The user asked for 4 outputs. In Plan mode, I can still discuss/analyze (that's "discuss the plan"). Actually output #1 (identify mistakes) and #2 (explain correct business branches) are analysis — I can do those in conversation. Output #3 (produce corrected PlantUML source) — I could draft it in the conversation as part of the plan, but not save (output #4) due to plan mode. Hmm, but the grilling skill says don't act until shared understanding.

Actually, I think the cleanest interpretation: The grilling skill is the active workflow. I should start the interview. But I also need to respect Plan mode. Let me combine: I'll briefly note the Plan-mode constraint, then start Round 1 of grilling with frontier questions.

Hmm, but actually, let me reconsider whether I should front-load the analysis. The grilling skill says "Finding facts is your job, never the user's." So I should do the analysis of mistakes myself (which I've done via reading files), and use that to inform the questions. I shouldn't ask the user "what mistakes do you see" — I should present my findings and ask about decisions.

But the grilling format is strict: each question numbered, with a title, body, and "➡️ your recommended answer". "Word each question so 'yes' accepts your recommended answer."

Let me design the design tree and frontier.

Design tree root: "Correct the refund-of-failed-payment sequence diagram."

Decisions:
A. Scope of the diagram / participant set — settled? The user originally required Customer, API Gateway, Payment Processing, Wallet/Ledger, Support Employee. Current file also has Core Database and Notification Worker. Is that OK? Probably keep. Minor. Could be a frontier question: "Keep DB and Notify participants?" Recommended: yes, they're needed to show atomic commits and FR-22 notifications. Actually the user's constraints mention "audit records, state history and outbox events" — outbox implies a DB/outbox. So keep DB. Notification worker — user didn't explicitly ask for notifications but FR-22 is in the title. Hmm.

B. How to represent the two branches — settled by user. Not frontier.

C. Rejection path — settled by user (must show T18). But how deep? Frontier: show full T18 branch with CAS restore to Failed, no ledger, audit + outbox + notification? Recommended: yes.

D. Idempotency modelling — user says "Enforce idempotency". Frontier: explicit idempotency key on refund request with durable record at T16 (and approval ID dedup at T17)? Recommended: yes.

E. Ledger verification — settled ("payment lookup and verification of the actual ledger entries"). Already in diagram.

F. Whether to show how funds were captured (provenance: late success / reconciliation mismatch) — frontier. The current diagram mentions it in labels. Recommended: keep as guard note, don't expand into full T5/T10/T12 flow (keep diagram focused).

G. Precondition wording fix — settled (it's a mistake to fix).

H. RefundRecord type for captured refund — frontier: use RefundRecord(type=CAPTURED_REFUND) vs just "RefundRecord"? Requirements only define HOLD_RELEASE type. Recommended: keep generic "RefundRecord (reversal)" and avoid inventing an undefined type. Hmm, this is a genuine decision.

I. Daily allowance restoration on refund — frontier: include? Recommended: yes, mention in T17 (Section 2.6 says restored by release or refund). Actually current diagram line 44 mentions "restore daily allowance from ledger". OK.

J. Whether to include a note block explaining mistakes/corrections — no, that's for the response not diagram.

Given the grilling skill's "frontier = decisions whose prerequisites are settled", I should ask the ones that are genuinely open now. Let me pick maybe 4-5 questions for Round 1:

Q1: Rejection branch depth (T18).
Q2: Idempotency explicit modelling on refund request.
Q3: Provenance of captured funds — expand or note.
Q4: Participant set — keep DB + Notify or trim.
Q5: RefundRecord type naming for the captured-refund path.

Hmm, but wait. Is this over-engineering? The user gave a very complete spec. The grilling skill might be overkill, but it IS active and explicitly says "Interview the user relentlessly until you reach a shared understanding" and "Do not act on it until the user confirms you have reached a shared understanding." So I must do it.

Actually, hold on. Let me reconsider the whole thing once more. There's a serious question: is the grilling skill actually active in THIS turn, or was it active in the previous (checkpointed) conversation? The recent-context block shows:

```
<recent-context>
[Skill activated: grilling]
<skill_content name="grilling">...
[User]: @grilling Review the initial ...
```

This is presented as "recent context" — meaning it happened just before the current point. The checkpoint summary says the task was completed in the earlier conversation. But then why would the grilling skill be "activated" and the user message be shown as recent?

I think the structure is: the harness took a conversation that included the grilling skill activation and the user's @grilling message, then summarized the earlier part (including work done), and now I'm being asked to continue. The "recent-context" is literally the last things in the conversation. So the grilling skill IS active now.

Hmm, but the summary says work was completed. Maybe the previous agent did the work despite grilling being active (a mistake?), and now the harness re-invoked me in Plan mode. Or the summary is of a different prior session.

Regardless: My current instructions are clear:

1. Plan mode — no file modifications, discuss plan, tell user to switch agents for implementation.
2. Grilling skill active — interview in rounds, don't act until shared understanding.

I'll follow both. I'll start by briefly stating where I am (Plan mode + grilling), then present Round 1 of frontier questions with recommendations.

But should I include the "mistakes identified" in this response? The grilling skill says facts are my job. I think it's helpful to show I've done the homework — present a concise list of mistakes I found (output #1), then ask the frontier questions that determine the corrected diagram (which will lead to outputs #2-4 after confirmation and agent switch).

Actually, I worry about length and focus. The grilling format is specific. Let me lead with a short framing, then a compact "what I found" (mistakes), then Round 1 questions.

Hmm, wait. Actually, let me reconsider — maybe I'm overcomplicating. Let me re-read the system-reminder once more:

"You are in Plan mode. Discuss the plan with the user directly in the conversation. Do not create or update plan files unless the user explicitly asks you to; when they do, write them only in: /home/duck/.opencode/plan

Do not modify any other files or ask a subagent to do so.

You remain in Plan mode until the user switches agents. If the user asks you to implement changes, do not do so. Tell them they need to switch agents."

OK so this is definitive. I cannot write the file. I must tell them to switch agents to implement.

Combined with grilling: I should interview to reach shared understanding. Then when shared understanding is reached, tell them to switch agents to implement (since plan mode forbids me from doing it).

Alright. Let me now carefully identify the mistakes (facts) and then formulate frontier questions.

Let me re-examine the current diagram thoroughly against requirements to build an accurate mistake list.

Current diagram (84 lines):

```
1 @startuml seq_refund_failed_payment
2 title Sequence Diagram - Refund of a Failed Bill Payment (FR-27, US-27, T16/T17, FR-29, FR-31)
...
12 == Precondition: payment is Failed (biller refusal/reconciliation; hold released at T6) ==
14 Customer -> GW : requestRefund(paymentRef)
15 GW -> GW : validate 2FA session token + default-deny RBAC (own payment only)
16 GW -> PP : requestRefund(paymentRef, customerActorId)
17 PP -> PP : recheck actor/owner scope before any money movement
18 PP -> DB : CAS read payment state, ledger lines and captured-funds flag
19 DB --> PP : state = Failed; captured flag from settlement/late success
21 alt funds were actually captured (late success or reconciliation mismatch)
22     PP -> PP : guard T16: captured = true, within refund window, no open refund
24     == 1. Open refund request (T16) ==
26     PP -> Ledger : confirm principal + fee + commission lines are settled
27     Ledger --> PP : captured amounts (exact EGP DECIMAL(14,2))
28     PP -> DB : T16 atomic commit: CAS (paymentRef, Failed) -> RefundRequested; insert RefundRequest + discrepancy record; history; audit; outbox
29     PP --> GW : 202 Accepted - RefundRequested, awaiting support approval
30     GW --> Customer : refund request received (payment state = RefundRequested)
32     == 2. Support approval with step-up 2FA (T17) ==
34     Support -> GW : approveRefund(paymentRef, approvalId, step-up OTP)
35     GW -> GW : verify step-up OTP and default-deny RBAC (support role only)
36     GW -> PP : approveRefund(paymentRef, approvalId, supportActor)
37     PP -> PP : recheck support role and unique approvalId before any money movement
38     PP -> DB : CAS read state and durable approval dedup
39     DB --> PP : state = RefundRequested; approvalId unused
41     == 3. Financial reversal + terminal state (T17) ==
43     PP -> Ledger : reverse principal + service fee + agent commission (immutable double-entry)
44     Ledger --> PP : reversing lines (zero-sum; restore daily allowance from ledger)
45     PP -> DB : T17 atomic commit: CAS (paymentRef, RefundRequested) -> Refunded; reversing lines; RefundRecord; history; audit; outbox; idempotency
46     PP --> GW : Refunded (approvalId consumed)
47     GW --> Support : approval applied - payment state = Refunded
48     PP -> Notify : publish Refunded event from outbox
49     Notify -> Notify : deduplicate per (event, channel); create SMS + push tasks
50     Notify --> Customer : SMS + push: refund completed
52 else ordinary failure - no captured funds (hold already released)
53     PP --> GW : "No captured charge - hold already released"
54     PP -> DB : audit-only response; RefundRecord(HOLD_RELEASE) from T6 stands - no credit line
55     GW --> Customer : nothing to refund (payment stays Failed - terminal)
56 end
...
```

Mistakes/gaps:

1. **Precondition (line 12) is wrong for the captured-funds case**: it asserts the hold was released at T6 as the universal precondition, but the captured branch requires funds actually settled (T5/T10/T12) and the payment later marked Failed via late success/reconciliation mismatch. A released hold cannot have captured funds. Needs two preconditions.

2. **No support rejection path (T18)**: The diagram only shows approval. The user explicitly requires showing rejection and restoration to the prior terminal state (Failed) with no financial movement. state.puml lines 39-40 define T18 → Completed or Failed.

3. **No idempotency key / durable idempotency record for the customer refund request**: FR-10 / 2.2 require scoped `(actor_id, endpoint, key)` + payload hash, durable in Core DB; the diagram only mentions idempotency in the T17 commit line 45. Need at T16 (and conflict handling for reused key with different payload).

4. **Support does not look up the payment**: FR-20 / US-20 require support search by reference and view full history; the diagram jumps straight to approveRefund without showing lookup/verification of ledger entries by support. (User constraint: "Show payment lookup and verification of the actual ledger entries.") Need support lookup before approve/reject.

5. **Captured-funds detection is a bare "captured flag"**: line 18-19 reads a "captured-funds flag" but the constraint requires verification of actual ledger entries. The `else` branch never verifies ledger entries — it relies on the flag. Need explicit ledger read (settlement/clearing lines, no active hold) in both branches.

6. **T16 guard adds conditions not in Section 2.5**: "within refund window, no open refund" belongs to T15 (Completed refund). For T16 the table says only "Only if funds were actually captured (late success or reconciliation mismatch)". Should not silently import T15 guards — or at least should be explicit. (Minor but a correctness point.)

7. **No unique approval ID at request time / no explicit leakage of approvalId semantics**: Actually approvalId is there at approveRefund. Fine. But "unique approval ID" should be generated/validated durably. It's at line 37-39. OK.

8. **Notification for the no-refund branch**: FR-22 requires customer notification on refund; for the "nothing to refund" case, a clear explanation is returned (line 55) but no explicit audit of the explanation? Line 54 says audit-only response. OK.

9. **`RefundRecord` type in T17 is ambiguous**: requirements define `RefundRecord(type=HOLD_RELEASE)` only for hold release. For a captured-funds reversal, writing an untyped "RefundRecord" could imply the wrong type. Need a decision.

10. **Diagram title references "US-27"** — requirements only go to US-23 (from what I read; truncated at 191 but user stories up to US-23 shown). Let me check — the read was truncated at line 191; there may be US-24..US-27 later. Let me not assert this without checking. Actually I should check the rest of requirements.md. Let me read the remainder to be accurate. Also need to check if there's a US-27 for refund. Let me do that.

Actually yes — I should verify before claiming. Let me read lines 192+ of requirements.md.

Also, I should double check: does requirements.md have a US for refund? The summary mentioned FR-27, FR-29, FR-31. Let me read the rest.

Let me do that read now.

Also consider: the "grilling" skill's fact-finding rule says use sub-agents for facts, but I've read directly. That's fine, I'm the main agent and reading is allowed in plan mode.

Let me read the remainder.

**Tool: read**

**Input:**

```json
{
  "path": "docs/requirements.md",
  "offset": 192,
  "limit": 120
}
```

Read file docs/requirements.md, lines 192-311
192: | **US-24** | Runtime configuration | Should (`FR-24`) | **As an** admin, **I want** to update service fees, promotion periods, and transaction limits at runtime without redeploying, **so that** business rules can adapt safely and immediately. | **Given** I am an authenticated admin<br>**When** I update fee rules, promotion windows, or single/daily limits<br>**Then** the changes are versioned, apply only to quotes created after the change without service redeployment, and are audit logged; existing locked quotes keep their original fee. |
193: | **US-25** | Audit log for money/admin actions | Must (`FR-25`) | **As a** regulator or auditor, **I want** every money movement and administrative action recorded in an immutable audit log with actor, timestamp, and reason, **so that** the system maintains 100% accountability. | **Given** any money movement or administrative configuration/account action occurs<br>**When** the transaction is committed<br>**Then** an immutable audit record is stored in the same transaction capturing who performed the action, when it occurred, what entity changed, and why, with append-only retention of 7 years. |
194: | **US-26** | Daily reconciliation report | Should (`FR-26`) | **As a** support or finance operator, **I want** a daily reconciliation report generated from external biller settlement files, **so that** missing or mismatched transactions are detected. | **Given** a biller's daily settlement file is ingested<br>**When** the nightly reconciliation job runs<br>**Then** the system compares settlement records against recorded payments, flags any discrepancies without mutating balances automatically, and generates a reviewable report. |
195: | **US-27** | Refund payment (completed or captured failed) | Should (`FR-27`) | **As a** customer, **I want** to request a refund for a completed payment subject to support approval, **so that** erroneous settled charges can be reversed cleanly. | **Given** I have a completed payment eligible for refund<br>**When** I submit a refund request and an authorized support employee approves it<br>**Then** a support-approved reversing entry credits my available balance and reverses the fee and agent commission, the payment moves to `Refunded`, and an audit record and notification are written; if the payment had merely failed with released funds, the response states that no captured charge exists and only a `RefundRecord(HOLD_RELEASE)` is created — no second credit. |
196: | **US-28** | Daily admin totals | Could (`FR-28`) | **As an** admin, **I want** to view daily aggregated totals for payments, fees earned, commissions paid, and failures per biller, **so that** I can monitor platform performance and revenue. | **Given** I am an authenticated admin<br>**When** I request the daily summary for a specific date<br>**Then** I see total payment volume, fees earned, agent commissions paid, and failure counts broken down per biller. |
197: | **US-29** | Authenticate with 2FA and RBAC | Must (`FR-29`) | **As a** customer, agent, admin or support employee, **I want** to log in with 2FA and access only my permitted actions, **so that** accounts and financial controls cannot be abused. | **Given** I have valid credentials and a current OTP<br>**When** I authenticate and request an action outside my role<br>**Then** a token is issued only after successful 2FA, the action is allowed or denied by default-deny RBAC, sensitive actions require step-up 2FA, and every failure is audit logged. |
198: | **US-30** | Verify and order webhooks | Must (`FR-30`) | **As a** system integrator, **I want** every callback verified and ordered, **so that** replayed or stale status updates cannot change a settled payment. | **Given** TopUpNet sends a callback with signature, nonce and timestamp<br>**When** the same nonce is replayed or an older status arrives after a terminal state<br>**Then** the first valid callback is applied once, duplicates and replays are ignored, and a stale success on a released payment is flagged as a reconciliation discrepancy. |
199: | **US-31** | Atomic financial commit | Must (`FR-31`) | **As a** regulator, **I want** each payment commit to include all financial records, **so that** no partial or unbalanced state can exist after a crash. | **Given** a payment reaches a state transition with a ledger effect<br>**When** the transaction commits<br>**Then** payment state, state history, ledger lines, audit, outbox, idempotency record and retry state are all committed together; after a simulated crash/restart, replay shows zero-sum ledger balances and no duplicate effects. |
200:
201: # Non-Functional Requirements (Measurable)
202:
203: The following quality-attribute scenarios define measurable NFRs. Each has a stimulus, environment/condition, and measurable response.
204:
205: | ID | Quality Attribute | Scenario | Response Measure |
206: | :------- | :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
207: | **QA1** | **Correctness** | ≥20 concurrent requests hit one wallet where funds cover only some of them; duplicate requests/callbacks arrive with the same key; callbacks are reordered | Zero double charges, zero negative balances and zero duplicate biller submissions; ledger zero-sum invariants hold after every test |
208: | **QA2** | **Performance (throughput)** | Customers and agents submit payment requests under peak load against the mock billers, spread over ≥50 wallets | 100 payments/s sustained for 60 s; p95 ≤ 500 ms and p99 ≤ 2 s for the accept/hold decision; error rate < 0.1% excluding injected biller failures |
209: | **QA3** | **Resilience (fault isolation)** | One external biller returns 5xx or times out for 60 s while payments to other billers continue | ≥99% of payments to healthy billers are still accepted; per-biller circuit breaker opens within 3 consecutive failures; no thread-pool or connection-pool exhaustion |
210: | **QA4** | **Modifiability** | Engineering onboards a new biller with a new protocol/format (e.g. `GasCo`) | Change touches only the Biller Integration module and configuration; ≤2 files in the Core Service change; new adapter passes contract tests with no core logic edits |
211: | **QA5** | **Auditability** | Any balance-changing transaction (top-up, hold, settlement, release, refund, commission) occurs | 100% of money movements and admin actions have an audit record with who/when/why/reason in the same transaction; daily replay of audit ↔ ledger shows zero gaps |
212: | **QA6** | **Testability** | Automated test suite runs against core payment, ledger, fee, limit and fraud rules in CI | ≥70% line and ≥60% branch coverage on those domain modules; 100% coverage of ledger invariant checks; no live biller or gateway required |
213: | **QA7** | **Reliability** | A live biller call times out leaving `Unknown`, NetCo result file is late, or an SMS/push send fails | `Unknown` re-queried at 1/5/15 min and resolved or escalated by T+1; `PendingBatch` final by T+2; ≥99% of injected timeouts resolve within 24 h; notifications make ≤4 attempts then mark undelivered without changing payment state |
214: | **QA8** | **Cost efficiency** | Traffic fluctuates between off-peak days and month-end surges; retries and batch billers are active | Retries bounded at 3 per `Unknown` payment and 3 per notification; NetCo sends 1 file/day/biller; infrastructure sized for 100 TPS peak, not sustained 24 h; hot store ≤90 days; alert when monthly gateway spend reaches 80% of budget |
215: | **QA9** | **Security & privacy** | Human actors log in and sensitive admin/support actions are attempted | 2FA enforced for all human roles; TLS 1.2+ in transit and PII encrypted at rest; no card PAN stored; secrets in a vault and rotatable without redeploy; PII access audited; high/critical findings = 0 |
216: | **QA10** | **Availability & recoverability** | Database or biller integration is restored after a simulated failure | 99.9% monthly availability; RPO ≤ 5 min and RTO ≤ 1 h; monthly restore drill passes; replay from ledger/audit reproduces every balance exactly |
217: | **QA11** | **Observability** | An operator investigates a failed or delayed payment | Any payment reference is traceable across gateway → core → integration → broker; metrics exist for TPS, oldest hold, `Unknown` count, biller error rate and notification lag; alerts fire within 1 min of a threshold breach |
218:
219: # Constraints
220:
221: | ID | Constraint | Type | Rationale / Impact |
222: | :------ | :----------------------------------------------------------------------- | :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
223: | **C1** | **Ledger-only balance derivation (FR-5)** | Data / Accounting | Wallet balances cannot be mutated directly; every balance change must create an immutable ledger entry from which available and held balances are derived. |
224: | **C2** | **Strict payment state machine (FR-11)** | Domain / Behavioral | Payments must strictly follow the transitions defined in Section 2.5; all other state transitions are forbidden. |
225: | **C3** | **Two-phase fund hold before biller call (FR-12)** | Transactional / Financial | Funds must be placed on hold before invoking any external biller and released automatically if the payment fails. |
226: | **C4** | **Runtime configurability without redeployment (FR-24)** | Operational | Fee structures, promotional periods, and single/daily limits must be editable by admins at runtime without code changes or redeployment. |
227: | **C5** | **Mandatory audit trail on all money movements & admin actions (FR-25)** | Regulatory / Compliance | 100% of money movements and administrative changes must record `who`, `when`, and `why` in an audit log. |
228: | **C6** | **Simulated external providers in test/CI environment** | Environment / Scope | Card top-ups, billers, and notification channels run against mock/simulated endpoints in testing and CI while enforcing >= 70% domain test coverage. |
229: | **C7** | **Atomic financial commit (FR-31)** | Transactional / Financial | Payment state, history, ledger lines, audit, outbox, idempotency record and retry state must commit in one transaction; the external biller call happens only after the hold commit. |
230: | **C8** | **Durable idempotency and callback dedup (FR-10, FR-14)** | Data / Correctness | Core DB unique constraints are authoritative for scoped idempotency keys and `(biller, event_id)`; Redis is a cache only and its loss or TTL expiry must never cause a duplicate charge. |
231: | **C9** | **Bounded holds and terminal resolution (FR-13)** | Financial / Operational | Live-biller holds resolve by T+1 and NetCo holds by T+2 business days; unresolved holds escalate to support with an audit record and are never silently released. |
232: | **C10** | **Versioned rules and quoted fees (FR-8, FR-16, FR-24)** | Domain / Operational | Fee, promotion and limit changes are versioned; a locked quote keeps its fee-rule version for its validity window, and admin edits affect only later quotes. |
233:
234: # Estimation
235:
236: | Quantity | Assumption | Calculation | Result |
237: | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------- | :------------------------------------------------------------------------------ |
238: | **Daily active users (DAU)** | Moderate regional beta / sandbox traffic | ~10,000 active customers & agents/day | **10,000 DAU** |
239: | **Daily payment volume** | ~1.5 bills paid per active user per day | 10,000 × 1.5 | **15,000 payments/day** |
240: | **Average payment throughput** | Spread across 24 hours (86,400 s) | 15,000 ÷ 86,400 s | **~0.17 TPS avg** |
241: | **Peak payment throughput** | Month-end billing rush / load test target | Sustained 1-minute peak burst (QA2) | **100 TPS peak** (6,000 req/min) |
242: | **Rows written per payment** | Double-entry hold (2), charge (2), fee (2), commission (2 when agent), payment + history (2), audit (2), outbox (1), idempotency (1), retry state (0–1) | Sum of atomic commit inventory (C7) | **~13–15 rows/payment** |
243: | **Ledger & audit write rate** | ~14 rows per payment at peak | 100 TPS × 14 rows | **~1,400 writes/s peak**; ~84,000 rows in the 1-minute burst; ~210,000 rows/day |
244: | **API payload & bandwidth** | ~2 KB request + ~2 KB response | 100 TPS × 4 KB × 8 bits | **~3.2 Mbps peak** plus biller calls |
245: | **Database storage (1 year)** | ~210,000 rows/day at ~0.4 KB average (1 KB upper bound) | 210,000 × 0.4 KB × 365; upper bound × 1 KB | **~30 GB/year** (~77 GB at 1 KB/row) — exceeds the 5–10 GB free-tier assumption |
246: | **Notification volume** | 2 alerts (SMS + push) per terminal event, plus 2 for NetCo submit/result; up to 4 attempts on failure | 15,000 × 2 + 1,500 × 2; worst case × 4 | **~33,000 alerts/day** (~220/s peak), ≤132,000 gateway calls/day worst case |
247: | **NetCo hold exposure** | ~10% of payments are batch; T+1/T+2 finality | 1,500 × 500 EGP × 2 days | **~1.5M EGP peak held float**; max hold T+2, escalation at T+2 |
248:
249: | Number | What kind of problem? | Architectural response | Dominant pattern / style |
250: | :------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
251: | **100 TPS peak** (6,000 req/min) | **A concurrency & lock-contention problem**, not a raw bandwidth problem (~3.2 Mbps) | Use fine-grained per-wallet locking, connection pooling, and non-blocking I/O so concurrent requests on different wallets execute in parallel without double-charging | Modular Monolith / Layered Clean Architecture |
252: | **~1,400 writes/s peak** (ledger + audit + holds) | **A transactional write & consistency problem** on a single relational database | Keep hold/settle/fee/commission/audit/outbox/idempotency in short per-payment transactions; index by wallet, reference and due_at; per-wallet row lock; materialized balance is a rebuildable cache, never the source of truth | Append-Only Double-Entry Ledger (data pattern) + Modular Monolith |
253: | **4 external billers** (3 live, 1 CSV batch) with slow/unreliable networks | **A latency & cascading-failure problem**. Blocking threads on a hanging biller stalls the whole server | Isolate each biller behind its own timeout (10 s live, none for NetCo), connection pool and circuit breaker; move `Unknown` timeouts and batch results to background workers | Ports & Adapters (Hexagonal) + Bulkhead Isolation |
254: | **~33,000 alerts/day** (~220/s peak SMS + push) | **An asynchronous side-effect problem**. Waiting on SMS/push gateways slows down payment completion | Persist notification tasks in an outbox inside the payment transaction, dedup by `(event, channel)`, and dispatch with 3-retry exponential backoff workers | Transactional Outbox + Worker Queue |
255: | **T+1/T+2 NetCo finality** | **A working-capital and customer-communication problem**: funds stay held for up to two days | Explicit `PendingBatch` state, max hold T+2 with support escalation, notifications on submit and final result, and batch reconciliation against the result file | Scheduled Batch + Explicit State |
256: | **~30–77 GB/year** append-only ledger & audit data | **A long-term storage growth problem** — the 5–10 GB free tier is insufficient | Provision ≥40 GB, keep a 90-day hot window (~7.5–19 GB), and move older compressed data to object storage while retaining 7-year audit records | Cold/Hot Tiered Storage |
257:
258: # Utility Tree
259:
260: ## 1. Correctness
261:
262: - **(H, H):** Concurrent payment requests on the same wallet or duplicate requests/callbacks with the same idempotency key produce zero double charges and zero negative balances (`QA1`, `FR-10`, `FR-14`).
263: - **(H, H):** Every balance change writes an immutable ledger entry; funds are held before calling an external biller and released automatically on failure (`FR-3`, `FR-5`, `FR-12`).
264: - **(H, M):** Payments strictly follow the lifecycle transitions defined in Section 2.5 and reject any illegal state transition under race conditions (`FR-11`).
265:
266: ## 2. Resilience & Reliability
267:
268: - **(H, H):** An outage or timeout spike on one live biller (`ElectroCo`, `AquaCo`, `TopUpNet`) does not block or degrade payments to other billers or the `NetCo` batch flow (`QA3`).
269: - **(H, H):** Timed-out live biller calls transition to `Unknown` (1/5/15 min, then T+1 reconciliation) and NetCo calls to `PendingBatch` (T+2), resolving without colliding with late asynchronous callbacks (`QA7`, `FR-13`, `FR-14`).
270: - **(M, L):** Failed SMS and push notifications retry 3 times via background workers before being marked as undelivered (`FR-22`, `FR-23`).
271:
272: ## 3. Performance
273:
274: - **(H, M):** The backend sustains 100 payments per second for 1 minute against mock billers without wallet lock contention bottlenecks (`QA2`).
275: - **(M, L):** Customers can view available/held balances and execute bill inquiries with fee calculation with low latency under peak load (`FR-3`, `FR-8`).
276:
277: ## 4. Modifiability & Operability
278:
279: - **(H, M):** Adding a new biller with a new protocol (e.g., `GasCo`) touches only the Biller Integration module and configuration; `NetCo` is already required in the MVP (`QA4`, `FR-15`).
280: - **(M, L):** Admins can update service fees, promotion periods, and single/daily limits at runtime without redeploying (`FR-16`, `FR-24`).
281:
282: ## 5. Auditability & Risk Controls
283:
284: - **(H, M):** 100% of money movements and admin actions atomically record `who`, `when`, and `why` in an immutable audit log (`QA5`, `FR-20`, `FR-25`).
285: - **(M, M):** Payments exceeding single or daily limits are rejected with a clear reason, and the 6th accepted payment in 60 seconds blocks the account for 10 minutes with durable state (`FR-18`, `FR-19`).
286:
287: ## 6. Testability & Cost Efficiency
288:
289: - **(M, M):** Bounded retries, a 90-day hot window and compressed cold storage keep compute and storage within the provisioned 40+ GB quota rather than the insufficient 5–10 GB free tier (`QA8`).
290: - **(M, L):** Automated CI tests verify at least 70% line and 60% branch coverage on isolated domain logic without requiring live external billers (`QA6`).
291:
292: ## 7. Security, Operability and Recovery
293:
294: - **(H, H):** 2FA, default-deny RBAC and step-up approvals protect money movements; PII access is audited (`QA9`, `FR-29`).
295: - **(H, M):** Ledger/audit replay reproduces balances after restore, with RPO ≤ 5 min and RTO ≤ 1 h (`QA10`, `C7`).
296: - **(M, M):** Payment references are traceable end-to-end and threshold alerts fire within 1 min (`QA11`).
297:
298: # C4 Diagram Level 1
299:
300: ```plantuml
301: @startuml
302: !include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Context.puml
303:
304: LAYOUT_WITH_LEGEND()
305:
306: title System Context Diagram (C4 Level 1) - PayLink Backend
307:
308: Person(customer, "Customer", "Basic or verified mobile user in Egypt who tops up wallets, checks bills, and pays utilities (FR-1..FR-4, FR-7..FR-9, FR-27)")
309: Person(agent, "Retail Agent", "Local shop operator with a PayLink terminal accepting cash top-ups and paying bills on behalf of customers for commission (FR-4, FR-17)")
310: Person(admin, "Admin", "Internal operator managing billers, services, dynamic fees, promotions, limits, and viewing daily totals (FR-6, FR-24, FR-28)")
311: Person(support, "Support Employee", "Customer service staff searching payment history, blocking/unblocking accounts, and approving refunds (FR-20, FR-21, FR-27)")
[Output truncated. Continue reading with offset: 312]

---

## Assistant

_Thinking:_

Now I have a complete picture. Let me structure my response.

Facts I've established:

- Current diagram has several gaps/mistakes relative to constraints.
- The most glaring: **no T18 rejection branch**, **misleading precondition**, **no idempotency key on refund request**, **no support lookup**.
- US-27 title actually exists, so "US-27" in title is valid. Good — don't claim that as a mistake.

Now, grilling Round 1. I need to decide the frontier — questions whose prerequisites are settled by the user's brief and the docs. All my questions depend only on the brief + docs, so they're all in the frontier.

Let me design 4 questions:

Q1 — Support rejection branch (T18) representation.
Body: The brief requires showing rejection and restoration to the prior terminal state with no financial movement. state.puml defines T18 → Completed or Failed. For this flow (Failed → RefundRequested), the prior state is Failed. Options: (a) full branch with support lookup, CAS RefundRequested → Failed, no ledger lines, audit + outbox + notification; (b) minimal note only.
Recommended: (a).

Q2 — Idempotency for the refund request itself.
Body: FR-10/C8 require scoped (actor, endpoint, key) + payload hash in Core DB; current diagram only mentions idempotency in the T17 commit. Options: (a) add explicit durable idempotency lookup + conflict branch at T16 (and keep approvalId dedup at T17); (b) leave as-is, mention only in notes.
Recommended: (a).

Q3 — Captured-funds provenance / verification depth.
Body: The brief says "payment lookup and verification of the actual ledger entries". Current diagram uses a "captured flag" from DB in the shared lookup, then confirms settlement lines only in the captured branch. Options: (a) explicit ledger verification in BOTH branches — read settlement/clearing lines and absence of active hold; keep late-success/reconciliation-mismatch provenance as a guard note rather than expanding T5/T10/T12; (b) expand full provenance subflow.
Recommended: (a).

Q4 — Participant set.
Body: Current diagram has Customer, Support, GW, PP, Wallet/Ledger, Core DB, Notification Worker. The brief's core set is Customer, API Gateway, Payment Processing, Wallet/Ledger, Support Employee; DB/Notify support atomic commit + FR-22. Options: (a) keep all seven; (b) trim to five and fold DB/Notify into notes.
Recommended: (a).

Q5 — RefundRecord type on the captured-refund path (T17).
Body: Requirements define RefundRecord(type=HOLD_RELEASE) only for hold release. Current T17 commit writes an untyped "RefundRecord". Options: (a) label it generically as a refund reversal record (e.g., "RefundRecord(type=REFUND)") distinct from HOLD_RELEASE — but that invents a type; (b) avoid inventing a type: write "refund reversal record + audit" and keep HOLD_RELEASE exclusively in the no-captured branch.
Recommended: (b) — don't invent an undefined enum value.

Hmm, is Q5 too pedantic? It's a genuine decision though. I'll include it. Actually maybe I should limit to 4-5. Let me include 5, that's fine.

Also, should I ask about the precondition fix? That's a fact/mistake, not a decision — I'll just state it in the "mistakes I've verified" section. Good.

Wait — but there's a nuance about the grilling skill: "Word each question so 'yes' accepts your recommended answer." I need to phrase questions so yes = accept recommendation. E.g., "Should I model the rejection branch as a full T18 path ...?" with recommendation "Yes — model it fully." Good.

Format exactly:

```
❓ **Q1** - **<title>**: <body>

➡️ <recommended answer>

---
```

Let me also mention Plan mode up front: "I'm in Plan mode, so I won't edit the file or render anything yet; once we've reached shared understanding you'll need to switch agents for the save."

Also I should present output #1 (mistakes) compactly since that's analysis I can do now. And briefly the correct business branches (output #2) — but that might be part of the plan. Actually, presenting the branch structure now is useful for the user to validate. But grilling says ask questions, not dump. I'll give a compact "facts I verified" (mistakes) then the questions. The full branch explanation + corrected source will come after answers (and after switching agents).

Hmm, actually — careful. The user explicitly asked for 4 outputs. If I only ask questions and don't produce outputs, that could be seen as unhelpful. But the active skill mandates it. I'll be explicit that I'm doing the grilling round first and will produce the source once decisions are confirmed, and note the plan-mode switch requirement.

Let me write the response. Keep it tight but complete.

One more check: Is adding a step where support does FR-20 lookup consistent with the diagram's participant set? Support → GW → PP → DB. Yes.

Let me also double-check mistake: "captured flag from settlement/late success" — line 19. The diagram's precondition line 12 says hold released at T6. If funds captured via late success (T10) then reconciliation mismatch → Failed, the payment would have been Completed then... actually T16 is from Failed to RefundRequested. How does a payment with captured funds get to Failed? The docs say "Only if funds were actually captured (late success or reconciliation mismatch)". E.g., a stale success settled funds (T10/T5) into Completed, then reconciliation determines no valid payment → set to Failed? There's no explicit transition Completed → Failed in state.puml. Hmm. Or: settlement file says failure (T13) but the customer was actually charged — a mismatch. In that case funds captured at biller but ledger shows release. The "discrepancy record" is created at T16. So the precondition shouldn't say "hold released at T6" as if it's the only case. I'll flag it as: the single precondition conflates both cases and states the wrong fund position for the captured branch.

Alright, writing response now.

Actually, let me reconsider including the mistakes list in detail — the grilling skill doesn't forbid it; "finding facts is your job". Good. I'll list 5 concise mistakes with line refs.

Let me finalize.

I'm in Plan mode, so I won't edit `docs/design/seq-refund-failed-payment.puml` or render anything yet. I've read the three files and the grilling skill is active, so I'm running the first interview round before we lock the corrected diagram. Once we have shared understanding, you'll need to switch agents to have the file written.

## Output 1 — mistakes I verified in the current diagram

1. **Wrong single precondition** (`seq-refund-failed-payment.puml:12`): it declares the payment is `Failed` with _hold released at T6_ for every case. That directly contradicts the captured-funds branch (`:21`), where funds were settled via late success/reconciliation mismatch. These are two different fund positions and need two preconditions.
2. **The T18 rejection path is entirely missing**. Your brief requires it, and `state.puml:39-40` defines support rejection restoring the prior terminal state (`Failed` for this flow) with no money movement. The current diagram only models approval.
3. **No idempotency for the refund request itself**. FR-10/C8 require a durable scoped `(actor, endpoint, key)` record with payload hash and a conflict branch; the diagram mentions idempotency only in the T17 commit (`:45`).
4. **No payment lookup by support**. FR-20/US-20 give support reference lookup with full history; `:34-39` jumps straight to `approveRefund` without a lookup/verification step.
5. **Captured-funds detection relies on a bare "captured flag"** (`:18-19`), and ledger verification happens only inside the captured branch (`:26-27`). The `else` branch never verifies actual ledger lines before asserting "hold already released."

Also minor: the T16 guard at `:22` imports T15-only conditions ("within refund window, no open refund"); Section 2.5's T16 guard is solely "funds were actually captured."

## Round 1 — frontier decisions

❓ **Q1** - **Support rejection depth**: Model rejection as a full T18 branch — support looks up the payment, then either approves or rejects; on reject, CAS `RefundRequested → Failed` with no ledger effect, plus audit, state history, outbox and notification — or keep it as a note only?

➡️ Yes — model the full T18 branch with the CAS back to `Failed`, no financial movement, and the same atomic audit/history/outbox commit.

---

❓ **Q2** - **Refund-request idempotency**: Add an explicit durable idempotency check at T16 with the three-way outcome (same key + same hash → original result; same key + different hash → conflict; no record → proceed), and keep `approvalId` dedup at T17?

➡️ Yes — add the scoped idempotency lookup and conflict branch at T16, and retain unique `approvalId` dedup for T17.

---

❓ **Q3** - **Ledger verification depth**: In the shared lookup, read actual settlement/clearing lines and active holds for both branches (so "hold already released, no captured funds" is proven, not assumed), and keep the late-success/reconciliation-mismatch provenance as a guard note rather than expanding T5/T10/T12 into the diagram?

➡️ Yes — verify real ledger lines in both branches and keep the provenance as a concise guard note.

---

❓ **Q4** - **Participant set**: Keep the existing seven participants (Customer, Support Employee, API Gateway, Payment Processing, Wallet/Ledger, Core Database, Notification Worker), since the DB and Worker are needed to show atomic commits and FR-22 notifications?

➡️ Yes — keep all seven.

---

❓ **Q5** - **RefundRecord naming for a captured reversal**: Requirements only define `RefundRecord(type=HOLD_RELEASE)`. On the T17 path, label the record generically as a refund-reversal/audit record and keep `HOLD_RELEASE` exclusively in the no-captured-funds branch, rather than inventing an undefined type value?

➡️ Yes — no invented enum value; `HOLD_RELEASE` only on the hold-release path.

Please answer yes/no (or override) for Q1–Q5. After that I'll compute the next round if anything new opens up, then hand you the corrected branch explanation and PlantUML source for the agent switch.

---

## User

your assumptions are correct apply it

---

## Assistant

_Thinking:_

The user says "your assumptions are correct apply it". Plan mode is no longer active. The grilling skill is still active though. Hmm — grilling says "Do not act on it until the user confirms you have reached a shared understanding." The user just confirmed all 5 recommendations ("your assumptions are correct apply it") and explicitly says apply it. That is confirmation + instruction to implement. So I should now implement.

Wait — but the grilling skill wants me to check if the frontier is empty. Let me think: after Q1-Q5 answers, does the tree have more branches? Let me recompute the frontier.

Decisions settled:

- Q1: full T18 rejection branch → settled.
- Q2: idempotency at T16 + approvalId dedup at T17 → settled.
- Q3: ledger verification both branches + provenance as guard note → settled.
- Q4: participant set 7 → settled.
- Q5: no invented RefundRecord type, HOLD_RELEASE only on hold-release path → settled.

Downstream decisions that might now open:

- What to do on idempotency conflict — user said conflict branch. Settled by Q2.
- Who is audited for the "no captured funds" response — not really a decision worth asking; FR-25 dictates audit with who/when/why.
- Should support rejection also notify customer? FR-22 doesn't list Rejected... but T18 says "notify; audit". The state machine T18 effect says "No money movement; notify; audit". So include notification. Fine.
- Should the "no captured funds" branch write a new RefundRecord(HOLD_RELEASE)? No — constraint says "Preserve the RefundRecord(HOLD_RELEASE) and audit history", i.e., don't create a new one. Q5 settled naming. Fine.
- Whether to include the "discrepancy record" from T16 — Section 2.5 T16 effect says "Discrepancy record; otherwise respond 'hold already released' and create no credit". Current diagram has it. Keep.
- Atomic commit details — FR-31 dictates. Fine.

I think the frontier is effectively empty — all decisions that would shape the diagram are settled. The user explicitly said "apply it", which is both confirmation of shared understanding and instruction to implement. So I should proceed to implement.

Now the task: produce corrected PlantUML source, save to docs/design/seq-refund-failed-payment.puml, and deliver outputs 1-4 (mistakes already given, but I should include them again in final response for completeness? The user asked for 4 outputs; I gave #1 earlier. In the final response I should provide all four, or at least reference #1 and include #2, #3, #4. Better to give a concise restatement of #1 plus #2, full #3 source, and confirm #4.)

Let me now write the corrected diagram carefully.

Requirements to encode:

- Participants: Customer, Support Employee (as Support), API Gateway (GW), Payment Processing (PP), Wallet/Ledger (Ledger), Core Database (DB), Notification Worker (Notify).

- Two preconditions:
  A. `Failed` with hold released at T6 (ordinary failure): RefundRecord(HOLD_RELEASE) exists, no captured funds.
  B. `Failed` with funds actually captured (late success T5/T10/T12 then reconciliation mismatch / stale success after release creating discrepancy): principal+fee+commission settled.

- Customer refund request:
  - Customer -> GW : requestRefund(paymentRef, idempotencyKey)
  - GW -> GW : validate 2FA session + default-deny RBAC (own payment only)
  - GW -> PP : requestRefund(paymentRef, customerActorId, idempotencyKey)
  - PP -> PP : recheck actor/owner scope before any money movement
  - PP -> DB : lookup idempotency (actorId, endpoint, key) + payloadHash; read payment by reference; CAS-safe read of state/history
  - alt same key + same hash → return original result (no duplicate ledger/state change)
  - else same key + different hash → clear conflict, audit, no movement
  - else no durable record → proceed

- Payment lookup + ledger verification:
  - PP -> Ledger : read immutable ledger lines by paymentRef: holds, settlement/clearing, fee, commission, RefundRecord(HOLD_RELEASE)
  - Ledger --> PP : actual lines (exact EGP DECIMAL(14,2)), active hold = X, captured = principal/fee/commission present

- Branch 1: hold released, no captured funds
  - PP -> PP : T16 guard fails — no captured principal/fee/commission
  - PP -> DB : audit-only response with reason "hold already released"; preserve existing RefundRecord(HOLD_RELEASE) and audit history; no credit line, no state change (stays Failed)
  - PP --> GW : explanation
  - GW --> Customer : clear explanation — hold already released at T6, nothing to refund; no second credit
  - Optionally notify customer (FR-22? refund notification applies to Refunded; for this case maybe response only). The constraint says "Return a clear explanation". Keep response only, maybe audit.

- Branch 2: funds actually captured
  - PP -> PP : guard T16 — captured = true (late success or reconciliation mismatch), payment state Failed, no open refund
  - PP -> Ledger : confirm settled principal + fee + commission lines (exact EGP DECIMAL(14,2))
  - Ledger --> PP : captured amounts
  - PP -> DB : T16 atomic commit: CAS (paymentRef, Failed) -> RefundRequested; insert RefundRequest + discrepancy record; state history; audit (who/when/why); outbox; idempotency record with payloadHash
  - PP --> GW : 202 Accepted — RefundRequested awaiting support approval
  - GW --> Customer : refund request received

- Support stage:
  - Support -> GW : searchPayment(paymentRef) [FR-20]
  - GW -> GW : 2FA session + default-deny RBAC (support role; step-up required for approval)
  - GW -> PP : lookupPayment(paymentRef, supportActor)
  - PP -> DB : read payment, full state history, ledger refs, audit records
  - DB --> PP : full history
  - PP --> GW --> Support : payment + full history + ledger entries
  - alt support approves
    - Support -> GW : approveRefund(paymentRef, approvalId, step-up OTP, reason)
    - GW -> GW : verify step-up 2FA + support role
    - GW -> PP : approveRefund(paymentRef, approvalId, supportActor, reason)
    - PP -> PP : recheck support role + unique approvalId before any money movement
    - PP -> DB : read state + durable approval dedup
    - DB --> PP : RefundRequested; approvalId unused
    - PP -> Ledger : prepare reversing double-entry lines: principal, service fee, agent commission (if any); restore daily allowance; zero-sum
    - Ledger --> PP : reversing lines
    - PP -> DB : T17 atomic commit: CAS (paymentRef, RefundRequested) -> Refunded; reversing lines; refund reversal record + audit (who/when/why); state history; outbox; idempotency/approval consumed
    - PP --> GW : Refunded (approvalId consumed)
    - GW --> Support : approval applied — Refunded
    - DB --> Notify : outbox relay publishes Refunded event
    - Notify -> Notify : dedupe per (event, channel), SMS + push
    - Notify --> Customer : refund completed
  - else support rejects
    - Support -> GW : rejectRefund(paymentRef, approvalId, reason)
    - GW -> GW : verify step-up 2FA + support role
    - GW -> PP : rejectRefund(...)
    - PP -> PP : recheck support role + approvalId dedup
    - PP -> DB : read state + dedup
    - DB --> PP : RefundRequested; approvalId unused
    - PP -> DB : T18 atomic commit: CAS (paymentRef, RefundRequested) -> Failed (prior terminal state); no ledger lines; audit (who/when/why/reason); state history; outbox; approval consumed; idempotency
    - PP --> GW : Failed restored — no financial movement
    - GW --> Support : rejection applied — Failed
    - DB --> Notify : outbox publishes rejection event
    - Notify --> Customer : refund rejected (or notification of outcome)
    - Note: no money movement, prior RefundRecord(HOLD_RELEASE)/discrepancy record preserved.

Wait — on T18, should approvalId be consumed? The constraint says "unique approval ID". For reject, the reject decision should also be uniquely identified/deduped. I'll use `decisionId` instead of approvalId for the general case? Hmm. User constraint: "Require support approval with step-up 2FA" and "Include unique approval ID". Let me use `approvalId` for approve and `decisionId` for reject — but simpler: use `approvalId` for both, since a rejection is a decision on an approval request. Actually to be precise: T17 guard "Unique approval id; actor is support", T18 guard "Actor is support" (no unique approval id requirement). But idempotency of the reject call is still desirable. I'll use `decisionId` for reject to avoid inventing requirements, and note dedup. Hmm, but "Include unique approval ID" — I'll keep approvalId on approval path. For rejection, I'll use `decisionId` with dedup note. That's fine and defensible.

Actually, let me keep it simple and consistent: `approvalId` on approve, `decisionId` on reject. Both deduped durably. Good.

- Notes:
  - FR-27 / A5 / US-27: two branches explanation.
  - FR-29 / 2.1: step-up 2FA + RBAC at GW and PP.
  - FR-11 / FR-31: T16/T17/T18 CAS + atomic commit inventory.
  - FR-12 / FR-25 / FR-27: HOLD_RELEASE is a reversal + audit, never a second credit; no new RefundRecord created on repeat request.
  - FR-26: stale success / reconciliation mismatch → discrepancy record, no automatic credit.
  - FR-20: support lookup.

Now about the "no automatic refund or unauthorized balance modification" — add note: all balance changes only via Ledger reversing lines in T17; no direct mutation anywhere.

Let me also make sure the branch guard note mentions provenance: late success (T5/T10/T12) or reconciliation mismatch (FR-26) creating captured funds on a Failed payment.

One thing to be careful about: PlantUML syntax validity. I should write it and validate with plantuml -checkOnly if available (from summary, plantuml is installed). Since I'm no longer in Plan mode, I can write and validate.

Let me write the file.

I need to be careful with `alt`/`else`/`end` nesting and `opt`. Also careful with characters like parentheses and colons in messages — PlantUML allows most. Avoid unescaped `;`? Semicolons are fine in message text I think (they're used in existing file). Avoid `->` inside text. Use `\n` in notes for line breaks, or just multiple lines.

Let me draft carefully.

```
@startuml seq_refund_failed_payment
title Sequence Diagram - Refund of a Failed Bill Payment (FR-12, FR-25, FR-27, US-27, T16/T17/T18, FR-29, FR-31)

actor Customer
actor "Support Employee" as Support
participant "API Gateway" as GW
participant "Payment Processing" as PP
participant "Wallet / Ledger" as Ledger
database "Core Database" as DB
participant "Notification Worker" as Notify

== Preconditions: two different fund positions, both with payment state Failed ==

note over Customer, DB
  A - Ordinary failure (T6/T11/T13): hold released,
  RefundRecord(type=HOLD_RELEASE) written, no captured funds.
  B - Funds actually captured (late success T5/T10/T12 or
  reconciliation mismatch FR-26): principal, fee and
  commission were settled while the payment is now Failed.
  Only case B is eligible for a real refund.
end note

== 1. Customer refund request, authorization and idempotency ==

Customer -> GW : requestRefund(paymentRef, idempotencyKey)
GW -> GW : validate 2FA session token + default-deny RBAC (own payment only)
GW -> PP : requestRefund(paymentRef, customerActorId, endpoint, idempotencyKey, payloadHash)
PP -> PP : recheck actor/owner scope before any money movement
PP -> DB : lookup durable idempotency (actorId, endpoint, key) and read payment by reference
DB --> PP : stored record / payment state / state history

alt same key and stored hash equals payloadHash
    DB --> PP : original refund response
    PP --> GW : original result - no duplicate state change, ledger line or biller call
    GW --> Customer : original status (idempotent replay)
else same key and stored hash differs
    DB --> PP : conflict reason
    PP -> DB : audit conflict (who, when, why) - no money movement
    PP --> GW : conflict
    GW --> Customer : error - key reuse with different payload rejected
else no durable record
    DB --> PP : none

    == 2. Payment lookup and verification of actual ledger entries ==

    PP -> Ledger : read immutable lines for paymentRef: hold, settlement/clearing, fee, commission, RefundRecord(HOLD_RELEASE)
    Ledger --> PP : actual lines (exact EGP DECIMAL(14,2)), active hold amount, captured principal/fee/commission

    alt hold already released and no funds captured (case A)
        PP -> PP : T16 guard fails - no captured principal, fee or commission
        PP -> DB : audit-only explanation: "hold already released"; preserve existing RefundRecord(HOLD_RELEASE) and audit history; no credit line, no state change (stays Failed)
        PP --> GW : explanation - nothing to refund
        GW --> Customer : hold was already released at T6; no captured charge exists; no second credit created
    else funds actually captured (case B - late success or reconciliation mismatch)
        PP -> PP : guard T16: state = Failed, captured = true, no open refund
        PP -> Ledger : verify settled principal + service fee + agent commission lines
        Ledger --> PP : captured amounts (exact EGP DECIMAL(14,2))

        == 3. Open refund request (T16) ==

        PP -> DB : T16 atomic commit: CAS (paymentRef, Failed) -> RefundRequested; insert RefundRequest + discrepancy record (FR-26); state history; audit (who, when, why); outbox; idempotency record with payloadHash
        DB --> PP : RefundRequested, refundRequestId
        PP --> GW : 202 Accepted - awaiting support approval
        GW --> Customer : refund request received (payment state = RefundRequested)

        == 4. Support lookup by reference (FR-20 / US-20) ==

        Support -> GW : searchPayment(paymentRef)
        GW -> GW : validate support 2FA session + default-deny RBAC (support role)
        GW -> PP : lookupPayment(paymentRef, supportActorId)
        PP -> DB : read payment, full state history, ledger lines and audit records
        DB --> PP : full history
        PP --> GW : payment + history + ledger entries
        GW --> Support : full payment history for review

        alt support approves with step-up 2FA (T17)
            Support -> GW : approveRefund(paymentRef, approvalId, step-up OTP, reason)
            GW -> GW : verify step-up 2FA and default-deny RBAC (support role only)
            GW -> PP : approveRefund(paymentRef, approvalId, supportActorId, reason)
            PP -> PP : recheck support role and unique approvalId before any money movement
            PP -> DB : read state and durable approval dedup
            DB --> PP : RefundRequested; approvalId unused

            == 5. Financial reversal + terminal state (T17) ==

            PP -> Ledger : prepare reversing double-entry lines: principal, service fee, agent commission (if any); restore daily allowance; zero-sum
            Ledger --> PP : reversing lines (exact EGP DECIMAL(14,2); no direct balance mutation)
            PP -> DB : T17 atomic commit: CAS (paymentRef, RefundRequested) -> Refunded; reversing lines; refund reversal record; state history; audit (who, when, why); outbox; approvalId consumed; idempotency
            PP --> GW : Refunded (approvalId consumed)
            GW --> Support : approval applied - payment state = Refunded
            DB --> Notify : outbox relay publishes Refunded event
            Notify -> Notify : deduplicate per (event, channel); create SMS + push tasks
            Notify --> Customer : SMS + push - refund completed
        else support rejects (T18)
            Support -> GW : rejectRefund(paymentRef, decisionId, step-up OTP, reason)
            GW -> GW : verify step-up 2FA and default-deny RBAC (support role only)
            GW -> PP : rejectRefund(paymentRef, decisionId, supportActorId, reason)
            PP -> PP : recheck support role and unique decisionId
            PP -> DB : read state and durable decision dedup
            DB --> PP : RefundRequested; decisionId unused
            PP -> DB : T18 atomic commit: CAS (paymentRef, RefundRequested) -> Failed (prior terminal state); no ledger lines; state history; audit (who, when, why, reason); outbox; decisionId consumed
            PP --> GW : Failed restored - no financial movement
            GW --> Support : rejection applied - payment state = Failed
            DB --> Notify : outbox relay publishes rejection event
            Notify --> Customer : notification - refund request rejected, no money moved
        end
    end
end
```

Then notes.

Potential issue: `alt` with `else` branches and nested `end` — count: outer `alt` (idempotency) has 3 branches → 1 `end`. Inside the "no durable record" else: `alt` A/B → 1 `end`. Inside B: `alt` approve/reject → 1 `end`. So three `end`s at the end. In my draft I have:

- after reject block: `end` (closes approve/reject)
- then `end` (closes A/B)
- then `end` (closes idempotency)
  Yes I wrote `end` three times at the bottom? Let me recount in my draft: after `Notify --> Customer : notification - refund...` I have `end`, `end`, `end`. In the text above I wrote:

```
            Notify --> Customer : notification - refund request rejected, no money moved
        end
    end
end
```

Yes, three ends. Good.

Wait, but there's an issue with the idempotency `alt`: I have `DB --> PP : stored record / payment state / state history` before the alt, then inside first branch another `DB --> PP : original refund response`. That's slightly redundant but fine. Actually the initial read should return idempotency record AND payment; then branch decides. Let me simplify: initial `PP -> DB : lookup ... and read payment ...`, `DB --> PP : idempotency record (if any) + payment state/history`. Then in branch 1, no second DB message needed — just `PP -> PP : return original result`. Hmm, but to show "returns original result" I can do `DB --> PP : original stored refund response`. Let me keep it but make the initial DB response just "none / record" — actually simplest: remove the second DB-->PP in branch 1 and use `PP -> PP : return original stored response`. But then where does PP get it? From the initial read. Fine. Let me adjust:

```
PP -> DB : lookup durable idempotency (actorId, endpoint, key) and read payment by reference
DB --> PP : idempotency record (if any) + payment state + state history

alt same key and stored hash equals payloadHash
    PP --> GW : original stored result - no duplicate state change, ledger line or biller call
    GW --> Customer : original status (idempotent replay)
else same key and stored hash differs
    PP -> DB : audit conflict (who, when, why) - no money movement
    PP --> GW : conflict
    GW --> Customer : error - key reuse with different payload rejected
else no durable record
...
```

Good.

Also, note the guard "no open refund" — Section 2.5 T16 guard is only "funds actually captured". The user said "Transition Failed → RefundRequested only under the Section 2.5 conditions." Adding "no open refund" might be an extra condition. But state is Failed, and RefundRequested is not Failed, so an open refund would mean state != Failed and CAS would fail anyway. I'll phrase it as `guard T16: state = Failed (CAS prerequisite), captured = true` and let CAS handle concurrency. Better to avoid importing T15 guards. Let me do that.

Also "within refund window" — remove, as decided (it's T15-only). Good.

Notes at end:

```
note over Customer, DB
  FR-27 / US-27 / A5: two cases only.
  A - hold released with RefundRecord(HOLD_RELEASE)
  and audit history: explain, create no credit,
  do not write a second HOLD_RELEASE record,
  payment stays Failed.
  B - funds actually captured: T16 opens the
  request; only support approval (T17) moves
  money. No automatic refund in either case.
end note

note over GW, PP
  FR-29 / 2.1 / 2.3: default-deny RBAC at the Gateway,
  rechecked in Payment Processing before any money
  movement. Customer may request only for own payment;
  refund approval/rejection requires support role and
  step-up 2FA. All denials are audit logged.
end note

note over PP, Ledger
  FR-12 / FR-25 / FR-27: a hold release is a reversal
  plus RefundRecord(type=HOLD_RELEASE) audit only -
  never a second credit. A captured refund posts
  reversing double-entry lines for principal, service
  fee and agent commission; balances are derived from
  those lines and are never mutated directly.
end note

note over PP, DB
  FR-11 / FR-31: T16, T17 and T18 are compare-and-set
  on (paymentRef, expectedState). Each commit contains
  state, state history, ledger effect (none on T18),
  audit with who/when/why, outbox, and idempotency or
  approval/decision dedup. Illegal or concurrent CAS is
  rejected and audited with no money movement.
  FR-26: a stale success or reconciliation mismatch on
  a released Failed payment creates a discrepancy
  record, never an automatic credit.
end note
```

Note: FR-25 says "who, when, why and reason" — I'll use "who, when, why" mostly, "who, when, why, reason" for T18. Fine.

Now, about Proc: "Show rejection by support and restoration to the prior terminal state without financial movement." Done.

"Include unique approval ID, audit records, state history and outbox events." Done.

"Enforce idempotency and atomic financial commits." Done.

"Never introduce an automatic refund or unauthorized balance modification." Done via notes and all flows requiring support.

Let me write the file now, then validate with plantuml -checkOnly. Also maybe render to /tmp/opencode to verify. The summary said plantuml is available. Let's do it.

I'll use write tool.

Confirmed — frontier is empty. Applying all five decisions.

**Tool: write**

**Input:**

```json
{
  "path": "docs/design/seq-refund-failed-payment.puml",
  "content": "@startuml seq_refund_failed_payment\ntitle Sequence Diagram - Refund of a Failed Bill Payment (FR-12, FR-25, FR-27, US-27, T16/T17/T18, FR-29, FR-31)\n\nactor Customer\nactor \"Support Employee\" as Support\nparticipant \"API Gateway\" as GW\nparticipant \"Payment Processing\" as PP\nparticipant \"Wallet / Ledger\" as Ledger\ndatabase \"Core Database\" as DB\nparticipant \"Notification Worker\" as Notify\n\n== Preconditions: two different fund positions, both with payment state Failed ==\n\nnote over Customer, DB\n  A - Ordinary failure (T6/T11/T13): hold released,\n  RefundRecord(type=HOLD_RELEASE) written, no captured\n  funds, payment Failed.\n  B - Funds actually captured (late success T5/T10/T12\n  or reconciliation mismatch FR-26): principal, fee and\n  commission were settled while the payment is now Failed.\n  Only case B is eligible for a real refund.\nend note\n\n== 1. Customer refund request, authorization and idempotency ==\n\nCustomer -> GW : requestRefund(paymentRef, idempotencyKey)\nGW -> GW : validate 2FA session token + default-deny RBAC (own payment only)\nGW -> PP : requestRefund(paymentRef, customerActorId, endpoint, idempotencyKey, payloadHash)\nPP -> PP : recheck actor/owner scope before any money movement\nPP -> DB : lookup durable idempotency (actorId, endpoint, key) and read payment by reference\nDB --> PP : idempotency record (if any) + payment state + state history\n\nalt same key and stored hash equals payloadHash\n    PP --> GW : original stored result - no duplicate state change, ledger line or biller call\n    GW --> Customer : original status (idempotent replay)\nelse same key and stored hash differs\n    PP -> DB : audit conflict (who, when, why) - no money movement\n    PP --> GW : conflict\n    GW --> Customer : error - key reuse with different payload rejected\nelse no durable record\n    DB --> PP : none\n\n    == 2. Payment lookup and verification of actual ledger entries ==\n\n    PP -> Ledger : read immutable lines for paymentRef: hold, settlement/clearing, fee, commission, RefundRecord(HOLD_RELEASE)\n    Ledger --> PP : actual lines (exact EGP DECIMAL(14,2)), active hold amount, captured principal/fee/commission\n\n    alt hold already released and no funds captured (case A)\n        PP -> PP : T16 guard fails - no captured principal, fee or commission\n        PP -> DB : audit-only explanation \"hold already released\"; preserve existing RefundRecord(HOLD_RELEASE) and audit history; no credit line, no state change (stays Failed)\n        PP --> GW : explanation - nothing to refund\n        GW --> Customer : hold was already released at T6; no captured charge exists; no second credit created\n    else funds actually captured (case B - late success or reconciliation mismatch)\n        PP -> PP : guard T16: state = Failed (CAS prerequisite), captured = true\n        PP -> Ledger : verify settled principal + service fee + agent commission lines\n        Ledger --> PP : captured amounts (exact EGP DECIMAL(14,2))\n\n        == 3. Open refund request (T16) ==\n\n        PP -> DB : T16 atomic commit: CAS (paymentRef, Failed) -> RefundRequested; insert RefundRequest + discrepancy record (FR-26); state history; audit (who, when, why); outbox; idempotency record with payloadHash\n        DB --> PP : RefundRequested, refundRequestId\n        PP --> GW : 202 Accepted - awaiting support approval\n        GW --> Customer : refund request received (payment state = RefundRequested)\n\n        == 4. Support lookup by reference (FR-20 / US-20) ==\n\n        Support -> GW : searchPayment(paymentRef)\n        GW -> GW : validate support 2FA session + default-deny RBAC (support role)\n        GW -> PP : lookupPayment(paymentRef, supportActorId)\n        PP -> DB : read payment, full state history, ledger lines and audit records\n        DB --> PP : full history\n        PP --> GW : payment + history + ledger entries\n        GW --> Support : full payment history for review\n\n        alt support approves with step-up 2FA (T17)\n            Support -> GW : approveRefund(paymentRef, approvalId, step-up OTP, reason)\n            GW -> GW : verify step-up 2FA and default-deny RBAC (support role only)\n            GW -> PP : approveRefund(paymentRef, approvalId, supportActorId, reason)\n            PP -> PP : recheck support role and unique approvalId before any money movement\n            PP -> DB : read state and durable approval dedup\n            DB --> PP : RefundRequested; approvalId unused\n\n            == 5. Financial reversal + terminal state (T17) ==\n\n            PP -> Ledger : prepare reversing double-entry lines: principal, service fee, agent commission (if any); restore daily allowance; zero-sum\n            Ledger --> PP : reversing lines (exact EGP DECIMAL(14,2); no direct balance mutation)\n            PP -> DB : T17 atomic commit: CAS (paymentRef, RefundRequested) -> Refunded; reversing lines; refund reversal record; state history; audit (who, when, why); outbox; approvalId consumed; idempotency\n            PP --> GW : Refunded (approvalId consumed)\n            GW --> Support : approval applied - payment state = Refunded\n            DB --> Notify : outbox relay publishes Refunded event\n            Notify -> Notify : deduplicate per (event, channel); create SMS + push tasks\n            Notify --> Customer : SMS + push - refund completed\n        else support rejects (T18)\n            Support -> GW : rejectRefund(paymentRef, decisionId, step-up OTP, reason)\n            GW -> GW : verify step-up 2FA and default-deny RBAC (support role only)\n            GW -> PP : rejectRefund(paymentRef, decisionId, supportActorId, reason)\n            PP -> PP : recheck support role and unique decisionId\n            PP -> DB : read state and durable decision dedup\n            DB --> PP : RefundRequested; decisionId unused\n            PP -> DB : T18 atomic commit: CAS (paymentRef, RefundRequested) -> Failed (prior terminal state); no ledger lines; state history; audit (who, when, why, reason); outbox; decisionId consumed\n            PP --> GW : Failed restored - no financial movement\n            GW --> Support : rejection applied - payment state = Failed\n            DB --> Notify : outbox relay publishes rejection event\n            Notify --> Customer : notification - refund request rejected, no money moved\n        end\n    end\nend\n\nnote over Customer, DB\n  FR-27 / US-27 / A5: two cases only.\n  A - hold released with RefundRecord(HOLD_RELEASE)\n  and audit history: explain, create no credit, do not\n  write a second HOLD_RELEASE record, payment stays Failed.\n  B - funds actually captured: T16 opens the request; only\n  support approval (T17) moves money. No automatic refund\n  in either case.\nend note\n\nnote over GW, PP\n  FR-29 / 2.1 / 2.3: default-deny RBAC at the Gateway,\n  rechecked in Payment Processing before any money movement.\n  Customer may request only for own payment; approval and\n  rejection require the support role and step-up 2FA. All\n  denials are audit logged.\nend note\n\nnote over PP, Ledger\n  FR-12 / FR-25 / FR-27: a hold release is a reversal plus\n  RefundRecord(type=HOLD_RELEASE) audit only - never a second\n  credit. A captured refund posts reversing double-entry lines\n  for principal, service fee and agent commission; balances\n  are derived from those lines and are never mutated directly.\nend note\n\nnote over PP, DB\n  FR-11 / FR-31: T16, T17 and T18 are compare-and-set on\n  (paymentRef, expectedState). Each commit contains state,\n  state history, ledger effect (none on T18), audit with\n  who/when/why, outbox, and idempotency or approval/decision\n  dedup. Illegal or concurrent CAS is rejected and audited\n  with no money movement.\n  FR-26: a stale success or reconciliation mismatch on a\n  released Failed payment creates a discrepancy record,\n  never an automatic credit.\nend note\n\n@enduml\n"
}
```

Wrote file successfully: docs/design/seq-refund-failed-payment.puml

---

## Assistant

_Thinking:_

Now validate syntax. Use shell with plantuml -checkOnly, and render to /tmp/opencode.

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -checkOnly docs/design/seq-refund-failed-payment.puml && echo SYNTAX_VALID",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

SYNTAX_VALID

---

## Assistant

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -tsvg -o /tmp/opencode docs/design/seq-refund-failed-payment.puml && ls -lh /tmp/opencode/seq-refund-failed-payment.svg",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

ls: cannot access '/tmp/opencode/seq-refund-failed-payment.svg': No such file or directory

Exited with code 2

---

## Assistant

_Thinking:_

Hmm, plantuml -tsvg -o /tmp/opencode with input path docs/design/... may produce nested dir /tmp/opencode/docs/design/... Let's check.

**Tool: shell**

**Input:**

```json
{
  "command": "find /tmp/opencode -name 'seq-refund-failed-payment*' -ls",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

(no output)

---

## Assistant

_Thinking:_

Hmm, no output. Maybe plantuml command failed silently? Let me run with output visible.

**Tool: shell**

**Input:**

```json
{
  "command": "plantuml -tsvg -o /tmp/opencode docs/design/seq-refund-failed-payment.puml; echo \"exit=$?\"; find /tmp/opencode -maxdepth 4 -type f -newermt '-2 minutes' -print",
  "workdir": "/home/duck/hard-disk/Development/Assignments/Paylink"
}
```

exit=0
/tmp/opencode/seq_refund_failed_payment.svg

---

## Assistant

_Thinking:_

It produced `/tmp/opencode/seq_refund_failed_payment.svg` (underscores) — perhaps plantuml sanitizes the name or uses the @startuml name. Actually `@startuml seq_refund_failed_payment` defines the output filename. Right. Fine. Rendered successfully.

Now let me verify the file content one more time? It's fine. Let me produce the final response with the 4 outputs.

I need to deliver:

1. Mistakes in the initial diagram — already stated, but include concise version.
2. Correct business branches.
3. Corrected PlantUML source — full.
4. Save confirmed.

Keep it clear and reasonably concise but include the full source as requested. Let me write.

Also mention validation: SYNTAX_VALID and rendered SVG.

Let me make sure the final answer doesn't claim I did something else. No commit made.

I'll structure:

## 1. Mistakes corrected

(5 bullets)

## 2. Correct business branches

- Branch A
- Branch B with T16, support lookup, approve T17 / reject T18
- Cross-cutting

## 3. Corrected PlantUML source

full code block

## 4. Saved

path + validation.

Let me write final.

Applied all five decisions. Syntax validated (`SYNTAX_VALID`) and rendered to `/tmp/opencode/seq_refund_failed_payment.svg`.

## 1. Mistakes corrected

| #   | Initial diagram mistake                                                                              | Fix                                                                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Single precondition: `Failed` with hold released at T6 — contradicts the captured-funds branch       | Two explicit preconditions: **A** ordinary failure (hold released, no captured funds), **B** funds captured via late success/reconciliation mismatch |
| 2   | T18 support rejection absent                                                                         | Full rejection branch: CAS `RefundRequested → Failed`, no ledger lines, audit/history/outbox, notification                                           |
| 3   | Idempotency only mentioned in the T17 commit                                                         | Durable scoped `(actorId, endpoint, key)` + payload-hash lookup at T16 with replay, conflict, and new-record paths                                   |
| 4   | Support approves without looking up the payment                                                      | `searchPayment(paymentRef)` step returning full history, ledger lines and audit records (FR-20/US-20)                                                |
| 5   | "Captured flag" from DB used instead of ledger evidence; the no-refund branch never verified entries | Immutable ledger lines read in the shared lookup for **both** branches; both T17/T18 gated on unique, durable decision IDs                           |

Also removed T15-only guards ("within refund window, no open refund") from T16; Section 2.5's only T16 guard is that funds were actually captured.

## 2. Correct business branches

- **Branch A — hold already released, no captured funds:** T16 guard fails. Return a clear explanation that the hold was released at T6. Preserve the existing `RefundRecord(HOLD_RELEASE)` and audit history; write no credit line and no second HOLD_RELEASE record. State stays `Failed`. No support approval is routed.
- **Branch B — funds actually captured:** verify settled principal, fee and commission lines from the ledger → T16 CAS `Failed → RefundRequested` with discrepancy record → support reference lookup → either:
  - **T17 approve:** step-up 2FA + support role, unique `approvalId`, reversing double-entry lines for principal, fee and agent commission, CAS → `Refunded`, notify.
  - **T18 reject:** step-up 2FA + support role, unique `decisionId`, CAS → prior terminal state `Failed`, zero financial movement, notify.
- **Cross-cutting:** every branch is authorized at Gateway and rechecked in Payment Processing; all transitions are CAS with atomic commit of state, history, ledger effect, audit, outbox and idempotency/dedup. No automatic refund and no direct balance mutation anywhere.

## 3. Corrected PlantUML source

```plantuml
@startuml seq_refund_failed_payment
title Sequence Diagram - Refund of a Failed Bill Payment (FR-12, FR-25, FR-27, US-27, T16/T17/T18, FR-29, FR-31)

actor Customer
actor "Support Employee" as Support
participant "API Gateway" as GW
participant "Payment Processing" as PP
participant "Wallet / Ledger" as Ledger
database "Core Database" as DB
participant "Notification Worker" as Notify

== Preconditions: two different fund positions, both with payment state Failed ==

note over Customer, DB
  A - Ordinary failure (T6/T11/T13): hold released,
  RefundRecord(type=HOLD_RELEASE) written, no captured
  funds, payment Failed.
  B - Funds actually captured (late success T5/T10/T12
  or reconciliation mismatch FR-26): principal, fee and
  commission were settled while the payment is now Failed.
  Only case B is eligible for a real refund.
end note

== 1. Customer refund request, authorization and idempotency ==

Customer -> GW : requestRefund(paymentRef, idempotencyKey)
GW -> GW : validate 2FA session token + default-deny RBAC (own payment only)
GW -> PP : requestRefund(paymentRef, customerActorId, endpoint, idempotencyKey, payloadHash)
PP -> PP : recheck actor/owner scope before any money movement
PP -> DB : lookup durable idempotency (actorId, endpoint, key) and read payment by reference
DB --> PP : idempotency record (if any) + payment state + state history

alt same key and stored hash equals payloadHash
    PP --> GW : original stored result - no duplicate state change, ledger line or biller call
    GW --> Customer : original status (idempotent replay)
else same key and stored hash differs
    PP -> DB : audit conflict (who, when, why) - no money movement
    PP --> GW : conflict
    GW --> Customer : error - key reuse with different payload rejected
else no durable record
    DB --> PP : none

    == 2. Payment lookup and verification of actual ledger entries ==

    PP -> Ledger : read immutable lines for paymentRef: hold, settlement/clearing, fee, commission, RefundRecord(HOLD_RELEASE)
    Ledger --> PP : actual lines (exact EGP DECIMAL(14,2)), active hold amount, captured principal/fee/commission

    alt hold already released and no funds captured (case A)
        PP -> PP : T16 guard fails - no captured principal, fee or commission
        PP -> DB : audit-only explanation "hold already released"; preserve existing RefundRecord(HOLD_RELEASE) and audit history; no credit line, no state change (stays Failed)
        PP --> GW : explanation - nothing to refund
        GW --> Customer : hold was already released at T6; no captured charge exists; no second credit created
    else funds actually captured (case B - late success or reconciliation mismatch)
        PP -> PP : guard T16: state = Failed (CAS prerequisite), captured = true
        PP -> Ledger : verify settled principal + service fee + agent commission lines
        Ledger --> PP : captured amounts (exact EGP DECIMAL(14,2))

        == 3. Open refund request (T16) ==

        PP -> DB : T16 atomic commit: CAS (paymentRef, Failed) -> RefundRequested; insert RefundRequest + discrepancy record (FR-26); state history; audit (who, when, why); outbox; idempotency record with payloadHash
        DB --> PP : RefundRequested, refundRequestId
        PP --> GW : 202 Accepted - awaiting support approval
        GW --> Customer : refund request received (payment state = RefundRequested)

        == 4. Support lookup by reference (FR-20 / US-20) ==

        Support -> GW : searchPayment(paymentRef)
        GW -> GW : validate support 2FA session + default-deny RBAC (support role)
        GW -> PP : lookupPayment(paymentRef, supportActorId)
        PP -> DB : read payment, full state history, ledger lines and audit records
        DB --> PP : full history
        PP --> GW : payment + history + ledger entries
        GW --> Support : full payment history for review

        alt support approves with step-up 2FA (T17)
            Support -> GW : approveRefund(paymentRef, approvalId, step-up OTP, reason)
            GW -> GW : verify step-up 2FA and default-deny RBAC (support role only)
            GW -> PP : approveRefund(paymentRef, approvalId, supportActorId, reason)
            PP -> PP : recheck support role and unique approvalId before any money movement
            PP -> DB : read state and durable approval dedup
            DB --> PP : RefundRequested; approvalId unused

            == 5. Financial reversal + terminal state (T17) ==

            PP -> Ledger : prepare reversing double-entry lines: principal, service fee, agent commission (if any); restore daily allowance; zero-sum
            Ledger --> PP : reversing lines (exact EGP DECIMAL(14,2); no direct balance mutation)
            PP -> DB : T17 atomic commit: CAS (paymentRef, RefundRequested) -> Refunded; reversing lines; refund reversal record; state history; audit (who, when, why); outbox; approvalId consumed; idempotency
            PP --> GW : Refunded (approvalId consumed)
            GW --> Support : approval applied - payment state = Refunded
            DB --> Notify : outbox relay publishes Refunded event
            Notify -> Notify : deduplicate per (event, channel); create SMS + push tasks
            Notify --> Customer : SMS + push - refund completed
        else support rejects (T18)
            Support -> GW : rejectRefund(paymentRef, decisionId, step-up OTP, reason)
            GW -> GW : verify step-up 2FA and default-deny RBAC (support role only)
            GW -> PP : rejectRefund(paymentRef, decisionId, supportActorId, reason)
            PP -> PP : recheck support role and unique decisionId
            PP -> DB : read state and durable decision dedup
            DB --> PP : RefundRequested; decisionId unused
            PP -> DB : T18 atomic commit: CAS (paymentRef, RefundRequested) -> Failed (prior terminal state); no ledger lines; state history; audit (who, when, why, reason); outbox; decisionId consumed
            PP --> GW : Failed restored - no financial movement
            GW --> Support : rejection applied - payment state = Failed
            DB --> Notify : outbox relay publishes rejection event
            Notify --> Customer : notification - refund request rejected, no money moved
        end
    end
end

note over Customer, DB
  FR-27 / US-27 / A5: two cases only.
  A - hold released with RefundRecord(HOLD_RELEASE)
  and audit history: explain, create no credit, do not
  write a second HOLD_RELEASE record, payment stays Failed.
  B - funds actually captured: T16 opens the request; only
  support approval (T17) moves money. No automatic refund
  in either case.
end note

note over GW, PP
  FR-29 / 2.1 / 2.3: default-deny RBAC at the Gateway,
  rechecked in Payment Processing before any money movement.
  Customer may request only for own payment; approval and
  rejection require the support role and step-up 2FA. All
  denials are audit logged.
end note

note over PP, Ledger
  FR-12 / FR-25 / FR-27: a hold release is a reversal plus
  RefundRecord(type=HOLD_RELEASE) audit only - never a second
  credit. A captured refund posts reversing double-entry lines
  for principal, service fee and agent commission; balances
  are derived from those lines and are never mutated directly.
end note

note over PP, DB
  FR-11 / FR-31: T16, T17 and T18 are compare-and-set on
  (paymentRef, expectedState). Each commit contains state,
  state history, ledger effect (none on T18), audit with
  who/when/why, outbox, and idempotency or approval/decision
  dedup. Illegal or concurrent CAS is rejected and audited
  with no money movement.
  FR-26: a stale success or reconciliation mismatch on a
  released Failed payment creates a discrepancy record,
  never an automatic credit.
end note

@enduml
```

## 4. Saved

`docs/design/seq-refund-failed-payment.puml` — overwritten with the source above. No commit or push performed.
