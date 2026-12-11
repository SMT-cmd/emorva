# ProofAge private ID age-check adapter draft

This directory contains the private Emorva provider bridge and fixture tests.
The isolated test deployment used synthetic sessions only. No live verification,
production accounts, or secrets were used in this repository.

- [Current free-trial billing](https://docs.proofage.net/getting-started/pricing):
  500 free live submissions, no expiry and no payment method needed in the
  trial. Without a payment method, new starts fail with 402 after the trial.
  Already-issued links may complete. Do not enter a payment method on this
  account; the adapter reserves at most 450 distinct starts and never releases
  reservations. This is an independent local cap, not a substitute for the
  provider's billing policy and not a guarantee for a reused/different account.
- [Workspace setup](https://docs.proofage.net/console/workspaces-and-keys):
  create dedicated test and (when allowed) live Age verification → ID document
  workspaces, threshold 18, reject expired documents. Before any sessions,
  configure [Private mode](https://docs.proofage.net/console/private-mode) with
  discard-media and omit-device-data on; do not configure an outward document
  webhook or put document identifiers in external_id. The workspace REST
  configuration response does not document these private-mode flags, so the
  operator must check the console, and the adaptation flags stay false by
  default. Private disables provider facial duplicate detection.
- [Coverage](https://docs.proofage.net/getting-started/supported-documents):
  190+ countries is not Nigeria-specific evidence. Nigerian passport / ID /
  licence types remain unconfirmed. No uploads just to guess coverage.
- [Node SDK](https://docs.proofage.net/integration/server-sdks/node):
  create a dedicated Cloudflare Worker reachable ONLY by a service binding, no
  workers.dev or route, with the current official @proofage/node SDK (0.21.0 or
  later). Inject its client into createProofAgeService with a hard timeout and
  no automatic retry during app calls (the existing app timeout is eight
  seconds). Put app-only D1 in the Worker and apply proofage-adapter.sql there;
  set AGE_ASSURANCE_PROVIDER_ORIGIN=https://idv.proofage.net on the app. Set
  `PROOFAGE_MODE` explicitly and set `PROOFAGE_RETURN_URL` to the matching
  Emorva host's `/app?age-check=return`; the browser cannot consume other return routes.
  Set `AGE_ASSURANCE_CANONICAL_ORIGIN` on Pages to the same **origin only**. Do
  not start a new check on a Pages alias whose cookies the fixed return host
  cannot see. Alias signup and existing signed-in status checks are unaffected.
  Announce the canonical hostname for the live pilot.
  Keep AV Sandbox DB, keys and deployment entirely separate from production.
- The [hosted return](https://docs.proofage.net/integration/web/redirect) carries
  no verdict. The adapter uses signed backend polling. No inbound webhook is
  mandatory for this synchronous check; if added, use the official SDK,
  timestamp/delivery deduplication plus a fresh backend status read, do not
  consume raw ID data, and don't grant via browser notifications.
- **Go-live blocker:** the Private-mode guide describes the age_threshold block,
  but [the endpoint](https://docs.proofage.net/api-reference/verification/get-verification-age-estimation-result)
  explicitly describes Estimation workspaces. Confirm a same-verification 18+
  decision is exposed on the dedicated live private ID workspace during the
  controlled pilot. A null threshold result stays pending, an explicit negative
  result stays failed, and a malformed or mismatched result is unavailable.
  Never infer approval from the browser return or a simulator outcome.
- The local verdict stores only opaque IDs through the adapter contract.
  Every production reservation and cross-provider switch still requires
  isolation, identity binding and owner-approved policy; never overwrite an
  unresolved or denied attempt just because another provider is offered.

The application attempt expires in 20 minutes; ProofAge hosted URLs can remain
valid longer. Explain the local expiry and use only a post-return authenticated
check to activate a member. Provider retention and DPA verification remain a
release prerequisite.

The December 11 private ID sandbox returned an authenticated simulated approved
status with minimum 18 but no definitive threshold pass. The test bridge keeps
approvals pending; the live bridge still requires the explicit result. A
controlled adult check or written provider confirmation of the live response
is required before passing real members. Do not fetch names or dates of birth
as a workaround.
