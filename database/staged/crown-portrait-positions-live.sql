-- Requires crown-portrait-positions.sql in the dedicated live Crown DB.
CREATE TRIGGER IF NOT EXISTS crown_photo_position_cleanup
AFTER DELETE ON crown_photos BEGIN
 DELETE FROM crown_portrait_positions WHERE photo_key=OLD.photo_key;
END;
