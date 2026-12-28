-- Reverses 2026-12-28b. Accounts are untouched; people just go back to
-- showing initials (their photos stay in Cloudinary, unused).
ALTER TABLE users
  DROP COLUMN avatar_url;
