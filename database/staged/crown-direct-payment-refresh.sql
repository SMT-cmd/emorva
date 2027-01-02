-- Dedicated Crown D1 only. Additive; no existing order/provider state changed.
-- A buyer can request at most one provider verification per reference per minute.
CREATE TABLE IF NOT EXISTS crown_direct_payment_refreshes (
 reference TEXT PRIMARY KEY REFERENCES crown_direct_checkout(reference),
 checked_ms INTEGER NOT NULL CHECK(checked_ms>0)
);
