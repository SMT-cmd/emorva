-- Index active Telegram link reservations for the signed Mini App fallback.
-- No schema shape, account, session or authorization changes.
CREATE INDEX IF NOT EXISTS staged_telegram_link_reservation_by_actor
 ON staged_telegram_account_links(claimed_telegram_id,expires_at)
 WHERE approved_at IS NULL AND claimed_telegram_id IS NOT NULL;
