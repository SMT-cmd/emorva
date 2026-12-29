# Private Emorva member guide — staged, no production sends

The optional additive migration `database/staged/telegram-member-guide.sql`
creates a minimal private-chat goal and one-time reminder store in the normal
member D1 database. No prefill or import: no channel membership enumeration,
contacts, gender inference, scraped users, or automatic outreach. If the table
is absent, existing `/start`, menu and public channel posts stay unchanged.

Once separately released and migrated, a person who opens @EmorvaBot in their
own private chat can choose Matchmaking (adult men and women), enter Crown
(eligible women 18+) or vote (still requires the currently published verified
adult account). Each choice gives the next actionable website link. An unlinked
chat receives generic instructions and can continue or link through the actual
website account settings; a currently linked chat uses only its own account
state, not any Telegram profile, name or document. No age evidence is requested
or accepted by this guide; review must remain on the website. Existing account,
media, abuse-blocking, payment, consent and contest rules are not changed.

## Optional one-time reminder

An eligible unfinished attendee can tap **Remind me once in 24 hours**. This
explicitly permits one generic private DM only; no recurring subscription or
channel/member discovery. `/stop` or Stop reminders cancels an unsent reminder;
changing goal also cancels the previous pending request. Opaque Telegram event
IDs prevent a replayed opt-in callback from restoring a cancelled reminder. Completed, awaiting
review, blocked, re-linked, withdrawn and stale requests are suppressed. A send
claims the exact due row before transport; uncertain deliveries are never
retried, and cooldown is enforced even across a relinked account. There is no
message/recipient input to the operator. The reminder itself reveals no goal,
account status, gender or verification state on a notification preview.

The existing signed `/api/telegram/engagement-post` operator action
`member-reminders` is used, with the existing Ed25519 proof and existing fixed
expiry of **7 January 2027, 23:00 UTC / 8 January 00:00 WAT**, unchanged. It
returns per-invocation attempted/delivered counts only; its existing signed `status`
action also reports aggregate pending, attempted, delivered and unconfirmed latest
request counts (not all-time totals). There are no chat identifiers in either
response. It claims at most 10 due reminders per invocation and uses a
4-second timeout per transport. No extra environment binding, API key, paid
compute, public health trigger or new secret. The private operator scheduler
needs separate release/activation authorization; after deployment, run the
existing script with `member-reminders` and its already-authorized existing
key hourly until that same expiry. No send attempt after expiry; the UI stops
accepting requests when due time would exceed it. No extending the signing scope
or expiry without separate authorization. After the expiry, the self-initiated
interactive guide continues; the operator should remove stale reminder records
as part of authorized maintenance. Unsent expired rows are cleared in normal
operator runs; retain only the minimal goal/linked member pointer and timestamps
necessary to resume and enforce cooldown, not any identity documents.

Deploy only through reviewed existing repo and account; first verify migration
on a synthetic database and webhook/receipt rendering, then authorize staged
schema and publication. No production state or actual Telegram message was
changed or sent in this candidate. Tests use synthetic IDs and transport.

## Optional, separate agent check-in

Additive `database/staged/telegram-agent-checkin.sql` is independent of the
agent group assistant and member guide. There is no migration seed or evidence
of previous agent consent to receive check-ins; a generic bot start, older
chat, verified agent application, or another consent is not sufficient.

An approved agent with an already securely linked Telegram account and valid
personal invitation links can initiate `/agent checkin` in their own bot chat.
The exact fresh private command is the explicit consent to one friendly setup
check-in about 24 hours later, only if the agent has not yet connected their
group/channel. `/agent stop`, `/agent disconnect`, successful chat connection,
revoked eligibility, relinking or disabled assistant suppress the pending send.
A successful or ambiguous send consumes the single check-in; no retries and no
campaign/marketing DMs. Standard `/agent` and `/start agent` alone never queue it.

Run the existing signed operator script with action `agent-checkins` hourly
under the same key and existing 7 January 23:00 UTC expiry. It processes at
most 10 exact due opt-ins per call and returns attempted/delivered counts. The
existing signed status action returns aggregate latest request state counts
including cancelled and unconfirmed, never names, IDs, chat content, or agent
invitation links. The fixed message contains only an optional invitation to
continue the assistant in their own existing bot chat. No new binding or paid
resource. If the assistant is disabled, pending agent check-ins are cancelled
on the next authorized operator tick; never re-enable the feature to force a
send. No actual message, migration or scheduling action was performed in this
candidate.

## Fixed one-time historical assistance invitation

This is a separate, owner-approved *single neutral assistance offer*, not a
subscription, promotional blast or authorization for future reminders. The
review of production deployment settings established that between December 27
14:35 UTC and December 29 09:12 UTC the account-link fallback required a genuine
private `/start link_…` interaction; direct Mini App linking was off. The
`staged_telegram_account_links` reservation and approval flow records the chat
identity after that private interaction and independently authenticates the
member's approval. A claimant alone is not sufficient. Only a record whose
claim and approval occurred within that exact window, whose approved claim
still equals the currently linked member's Telegram ID, can qualify. Historical
aggregate evidence identified at most five accounts (two approved agents and
three pending members); this patch stores no identity list or seed.

Add only `database/staged/telegram-historical-guide-invites.sql` to the normal
member D1 after release approval. Existing member and agent migrations remain
unchanged. The signed `historical-guide-invites` action uses the exact existing
operator key and deadline; invoke it **once**, not on a recurring schedule. It
selects no input recipient or message, and the database has a lifetime cap of
five durable claims across retries/concurrency; immutable receipt deduplication
by member and Telegram chat prevents a repeat even after deletion/relink. Failed
or ambiguous calls are never replayed. It rechecks current account equality,
approval, active capability, assistant/notification gates, and all recorded
suppression/current guide state before sending. A founder, unknown contact,
unlinked account, reserve-only claim, late/old claim, suspended/failed pending
member, unapproved agent or connected/setup-active agent does not qualify.
Missing generic optional notification opt-in is not treated as explicit refusal;
new website notification opt-out, genuine private `/stop`, `/agent stop` or
`/agent disconnect` records a suppression even if no previous guide row exists.
Prior recorded guide actions, agent commands, assistant setup and agent check-in
state conservatively suppress the invitation. A globally-disabled member
notification flag blocks that member offer, rather than overriding it.

The agent message only offers the existing agent assistant; the member message
only offers the existing guide. Both are neutral, private, protected and silent,
with no personal profile values, campaign pitch, or follow-up scheduled. The
member can choose a goal or stop; the agent can open the assistant and choose
`/agent checkin` only if they personally want the separate one-time reminder.
Signed `status` adds aggregate historical receipt counts; no identifiers or
message content. Actual prior contact evidence must be rechecked immediately
before activation; never widen the window/cohort or use an imported list. This
candidate does not send any live message or modify any production resource.

## Incident-only recovery — original claim was not a delivery attempt

On December 29, the sole signed historical invite invocation returned successful
HTTP 200 `{attempted:0,delivered:0}`. Read-only production reconciliation found
exactly five immutable original claims (two agents, three members), all at
`attempted_ms=1798536085012`, lifetime budget=5, and zero delivered receipts.
The old code incremented the returned `attempted` counter immediately before
calling Telegram transport. Therefore the successful zero-attempt receipt from
the **sole invocation** establishes no external transport call; null delivery
receipt alone would not establish this, and this is not a generic retry scheme.

Root cause reproduced with the installed local Cloudflare Miniflare D1 binding:
`INSERT` into a receipt table with an `AFTER INSERT` trigger incrementing the
budget produced `meta.changes=2` and `rows_written=2`. The old code required
`meta.changes===1` and skipped after claiming each row. Cloudflare D1 documents
`meta.changes` as `sqlite3_total_changes`; direct SQLite `changes` used by prior
fixtures counts the outer statement only. The candidate replaces this fragile
check with `INSERT ... RETURNING member_id,chat_id,kind` and verifies the exact
returned row, keeping the existing lifetime cap/immutability intact.

Apply only `database/staged/telegram-historical-guide-recovery.sql` after
explicit incident recovery publication approval. This additive schema contains
an immutable singleton run and separate immutable per-recipient recovery
receipt. The new fixed signed action `historical-guide-recovery-v1` can execute
**once only** and only when original database state exactly matches all the
incident evidence above. It uses only existing claims at that exact timestamp,
rechecks current eligibility, link, stop/guide/agent activity, and global/agent
permission gates, and claims the specific recovery row before any transport.
A changed, opted-out or ineligible account is skipped; no new member or chat can
qualify. A successful confirmed delivery atomically records the recovery and
original receipt delivery timestamps (the original claim time and budget are
unchanged). An uncertain recovery is never retried, and even a partially run
singleton cannot be restarted. Existing signed key expiry remains January 7
23:00 UTC; no new binding or schedule. Signed status reports original aggregate
receipts and separate recovery run/claim/delivery/unconfirmed counts only.

The recovery authorization is specific to the sole observed zero-transport
invocation. Before invoking it, independently recheck the original run output,
exact timestamp/cohort/budget/no-delivery evidence, and ensure no other attempt
occurred. If any uncertainty about transport exists, **do not invoke**. No live
mutation, migration, send, or recovery invocation occurred in this candidate.
