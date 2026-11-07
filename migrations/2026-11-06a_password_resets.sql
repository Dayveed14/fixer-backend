-- =====================================================================
-- 2026-11-06 (a): forgot / reset password
-- One row per reset link. Only a SHA-256 hash of the link's token is
-- stored, so a database leak can't be used to reset anyone's password.
-- Links expire (expires_at) and work once (used_at).
-- Rollback: migrations/rollback/2026-11-06a_password_resets.down.sql
-- =====================================================================

CREATE TABLE IF NOT EXISTS password_resets (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  user_id      INT          NOT NULL,
  token_hash   CHAR(64)     NOT NULL,
  expires_at   DATETIME     NOT NULL,
  used_at      DATETIME     NULL,
  requested_ip VARCHAR(45)  NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_password_resets_token (token_hash),
  KEY idx_password_resets_user (user_id, created_at),
  CONSTRAINT fk_password_resets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
