-- Requires crown-portrait-positions.sql in the member/practice DB.
CREATE TRIGGER IF NOT EXISTS crown_practice_position_cleanup
AFTER DELETE ON crown_practice BEGIN
 DELETE FROM crown_portrait_positions WHERE photo_key=OLD.photo_key;
END;
