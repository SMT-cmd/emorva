-- Optional community prompts are separate from account linking and matchmaking.
CREATE TABLE IF NOT EXISTS staged_telegram_community_invitations (
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 channel TEXT NOT NULL CHECK(channel LIKE '@%' AND length(channel) BETWEEN 6 AND 33),
 state TEXT NOT NULL CHECK(state IN ('checking','unknown','offered','joined')),
 checked_ms INTEGER NOT NULL CHECK(typeof(checked_ms)='integer'),
 PRIMARY KEY(member_id,channel)
);
