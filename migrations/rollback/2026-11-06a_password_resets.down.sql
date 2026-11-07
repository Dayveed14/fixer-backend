-- Reverses 2026-11-06a. Safe: only pending reset links are lost
-- (anyone mid-reset just requests a new link).
DROP TABLE IF EXISTS password_resets;
