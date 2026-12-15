# Private agent-stock HTTP acceptance

This source-only harness is deliberately not a Pages route, Wrangler binding,
production UI or remotely deployed test. It uses the literal
`https://emorva-stock-fixture.invalid` origin and `emorva-stock-fixture-v1`
tenant with explicit enablement. Tests bridge an ephemeral loopback listener to
this synthetic identity. Never repoint to a real hostname, import into a public
entrypoint, use real sessions, or install either fixture in a connected DB.

Apply the guarded transport patch and the stock core patch SHA-256
`147f397596a367540b9cd7294ab1823d736a695c5abfdb986f1a624c99dbb3cc`,
then this additive HTTP/UI patch. From the assembled checkout on Node 24:
```sh
EMORVA_EXACT_SOURCE="$PWD" node --test tests/agent-stock-purchase-test-{rail,http}.test.mjs
```

Eligible, assured test agents can view native lot-derived stock, open a whole
pack quote, see the fee and total, make a single synthetic company-only
checkout attempt, and refresh the stock view. A test Founder can prepare a
specific agent's quote and verify its exact reference; both normal checkout and
manual confirmation wait for the independently injected capture evidence.
Invalid or missing capture never adds stock. Unknown start outcomes never
retry automatically. The signed mock callback needs an acknowledged start.
Founder sessions and signed mock capture are injected and not linked to live
auth, external transport or existing Founder behavior.

No real Paystack response is proven here. Before use on
an actual test provider integration, implement and verify the distinct,
durable company checkout and normalized proof authority, exact fee semantics,
merchant/customer/tenant binding, and reversal operations; never reuse
direct checkout's split mode.
