# Crown delayed-webhook payment recovery

Scope: dedicated live Crown Paystack checkout only. Existing signed Paystack
webhook and provider-capture validation remain authoritative.

Release gate: apply idempotent `database/staged/crown-direct-payment-refresh.sql`
to the dedicated Crown D1 only, then deploy Pages. The migration only creates
an empty per-reference cooldown table; it does not seed or modify any order,
payment, vote, or receipt. Rollback to the previous Pages release leaves the
unused table safely in place and preserves confirmed payments.

A pending receipt returned to the same authenticated member or original
browser-bound HttpOnly guest cookie can request a provider verification.
The new same-origin POST route does not create, initialize or charge a payment.
It uses the same configured merchant-scoped live Paystack GET verification
endpoint and existing exact capture validation as the signature-verified
webhook. A 60-second durable per-reference claim is recorded before verification,
including provider failures; duplicate or concurrent browser calls do not
multiply requests. Browser input never supplies amount, currency, merchant,
transaction ID or paid timestamp.

A provider-confirmed capture counts only if the original order, timing,
amount, live NGN domain, pinned rules, entry and unheld payment all qualify.
Wrong, unconfirmed, ambiguous, late or held/refunded transactions cannot be
upgraded by the browser. A repeat webhook/recovery cannot duplicate votes.
If the original guest browser proof is lost, support must resolve the receipt
through the verified payment records rather than disclosing it to a bearer
of an order reference alone.

The initial Paystack callback attempts one buyer-bound check when the returned
order is pending. The user can request status again once the cooldown expires.
No background paid calls or new service are added.
