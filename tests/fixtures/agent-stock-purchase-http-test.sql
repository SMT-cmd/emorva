-- Optional input for the non-deployable HTTP fixture only.
CREATE TABLE agent_stock_test_customer (
 member_id TEXT PRIMARY KEY REFERENCES members(id),
 customer TEXT NOT NULL UNIQUE,
 tenant TEXT NOT NULL CHECK(tenant='emorva-stock-fixture-v1')
) STRICT;
CREATE TABLE agent_stock_test_attempt (
 ref TEXT PRIMARY KEY REFERENCES agent_stock_test_quote(ref),
 initialized INTEGER NOT NULL DEFAULT 0 CHECK(initialized IN (0,1))
) STRICT;
