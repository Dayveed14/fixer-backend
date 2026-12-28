-- =====================================================================
-- 2026-12-28 (b): profile photos
-- users.avatar_url: the photo a person adds in their settings (stored on
-- Cloudinary). NULL = no photo; the site and app show their initials.
-- Rollback: migrations/rollback/2026-12-28b_profile_photos.down.sql
-- =====================================================================

ALTER TABLE users
  ADD COLUMN avatar_url VARCHAR(500) NULL;
