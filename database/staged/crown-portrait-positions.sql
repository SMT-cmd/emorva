-- Presentation-only crop metadata. Never modifies crown_photos or its delivery.
CREATE TABLE IF NOT EXISTS crown_portrait_positions (
 photo_key TEXT PRIMARY KEY NOT NULL,
 x INTEGER NOT NULL CHECK(typeof(x)='integer' AND x BETWEEN 0 AND 100),
 y INTEGER NOT NULL CHECK(typeof(y)='integer' AND y BETWEEN 0 AND 100)
);
