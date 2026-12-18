# Mock billers

One dependency-free Node process that speaks the four biller protocols:

| Biller | Protocol | Address |
| --- | --- | --- |
| ElectroCo | REST/JSON | `http://127.0.0.1:4101` |
| AquaCo | SOAP-style XML over HTTP | `http://127.0.0.1:4102` |
| TopUpNet | async REST + signed callback | `http://127.0.0.1:4103` |
| NetCo | CSV drop folders | `var/netco/out` → `var/netco/in` |

Run it with:

```bash
node simulators/billers.mjs
# or, with the dev services:
devenv up
```

S5 points at these with `ELECTROCO_URL`, `AQUACO_URL`, `TOPUPNET_URL`,
`NETCO_DROP_DIR` and `NETCO_RESULT_DIR`.

Failure injection is sent through the biller fields, so it flows through the
adapters: `forceDelayMs=12000`, `forceOutcome=REFUSE|ERROR|FAIL|DUPLICATE_CALLBACK`.
Seeded invalid values: ElectroCo meter `M-INVALID`, AquaCo account `A-OVER`,
TopUpNet MSISDN `0100INVALID`.

TopUpNet callbacks are signed with HMAC-SHA256 over
`timestamp.nonce.rawBody`; set `TOPUPNET_WEBHOOK_SECRET` to the biller secret
seeded in S5 (default `topupnet-dev-secret`).
