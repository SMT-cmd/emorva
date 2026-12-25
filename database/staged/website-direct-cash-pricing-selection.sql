-- Add after website-cash-pricing.sql. Approved immutable direct-connection price selections.
-- Empty initially. Never seed/activate a price on migration. Existing checkout rows keep their frozen amounts.
CREATE TABLE IF NOT EXISTS staged_intro_direct_price_selections (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 action_id TEXT NOT NULL UNIQUE CHECK(length(action_id)=36),
 version_id TEXT NOT NULL REFERENCES staged_intro_cash_pricing_versions(id),
 selected_by TEXT NOT NULL REFERENCES members(id),
 prior_action_id TEXT REFERENCES staged_intro_direct_price_selections(action_id),
 selected_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_price_selection_guard BEFORE INSERT ON staged_intro_direct_price_selections
WHEN NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=NEW.selected_by)
 OR NOT EXISTS(SELECT 1 FROM staged_intro_cash_pricing_versions v WHERE v.id=NEW.version_id AND v.cross_total_minor-v.same_total_minor=200000)
 OR COALESCE(NEW.prior_action_id,'')<>COALESCE((SELECT action_id FROM staged_intro_direct_price_selections ORDER BY seq DESC LIMIT 1),'')
BEGIN SELECT RAISE(ABORT,'Invalid or stale direct price selection'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_price_selection_no_update BEFORE UPDATE ON staged_intro_direct_price_selections
BEGIN SELECT RAISE(ABORT,'Direct price selections are immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_intro_direct_price_selection_no_delete BEFORE DELETE ON staged_intro_direct_price_selections
BEGIN SELECT RAISE(ABORT,'Direct price selections are immutable'); END;
