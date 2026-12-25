-- Apply only to the verified dedicated live Crown database after crown-build-wave-live.sql.
-- No rounds or records are seeded. No existing practice or provider data is migrated.
CREATE TABLE crown_direct_meta (
 id INTEGER PRIMARY KEY CHECK(id=1), identity TEXT NOT NULL CHECK(identity='emorva-crown-direct-paystack-v1')
);
INSERT INTO crown_direct_meta VALUES (1,'emorva-crown-direct-paystack-v1');
-- Record actual entrant acceptance of immutable published terms atomically with entry.
CREATE TABLE crown_direct_entry_consents (
 round_id TEXT NOT NULL, slug TEXT NOT NULL, rules_digest TEXT NOT NULL CHECK(length(rules_digest)=64),
 accepted_ms INTEGER NOT NULL, PRIMARY KEY(round_id,slug),
 FOREIGN KEY(round_id,slug) REFERENCES crown_entries(round_id,slug)
);
CREATE TABLE crown_direct_checkout (
 reference TEXT PRIMARY KEY REFERENCES crown_live_orders(reference),
 state TEXT NOT NULL CHECK(state IN ('initializing','ready','review')),
 checkout_url TEXT,
 created_ms INTEGER NOT NULL,
 transaction_id TEXT UNIQUE,
 fees_minor INTEGER CHECK(fees_minor IS NULL OR (typeof(fees_minor)='integer' AND fees_minor>=0)),
 CHECK(state!='ready' OR checkout_url IS NOT NULL)
);
CREATE INDEX crown_direct_order_transaction ON crown_direct_checkout(transaction_id);
-- A signed refund/dispute relinquishes tally eligibility without asserting a refund was paid.
-- Never restore held votes automatically from a later charge.success event.
CREATE TABLE crown_direct_payment_holds (
 reference TEXT PRIMARY KEY REFERENCES crown_direct_checkout(reference),
 reason TEXT NOT NULL,
 received_ms INTEGER NOT NULL CHECK(typeof(received_ms)='integer')
);
