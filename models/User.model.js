/* ===========================
   USER MODEL
   Database access for accounts used by password reset.
   (Older user queries still live in User.Controller.js.)
=========================== */
const db = require("../config/db");

async function findByEmail(email, executor = db) {
  const [rows] = await executor.query(
    "SELECT id, first_name, email, role FROM users WHERE email = ?",
    [String(email).trim().toLowerCase()],
  );
  return rows[0] || null;
}

/**
 * Sets a new password and ends every existing session (token_version
 * + 1). Works before the 2026-10-23d migration too (password only).
 */
async function setPasswordAndEndSessions(userId, passwordHash, executor = db) {
  try {
    await executor.query(
      `UPDATE users
          SET password = ?, token_version = token_version + 1, password_changed_at = NOW()
        WHERE id = ?`,
      [passwordHash, userId],
    );
  } catch (err) {
    if (err.code !== "ER_BAD_FIELD_ERROR") throw err;
    await executor.query("UPDATE users SET password = ? WHERE id = ?", [passwordHash, userId]);
  }
}

/**
 * The account automatic content is published under: CONTENT_AUTHOR_EMAIL
 * if set (must be an admin), otherwise the first admin account.
 */
async function findContentAuthor(email = process.env.CONTENT_AUTHOR_EMAIL, executor = db) {
  if (email) {
    const [rows] = await executor.query(
      "SELECT id, first_name, email FROM users WHERE email = ? AND role = 'admin'",
      [String(email).trim().toLowerCase()],
    );
    if (rows[0]) return rows[0];
  }
  const [rows] = await executor.query(
    "SELECT id, first_name, email FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1",
  );
  return rows[0] || null;
}

module.exports = { findByEmail, setPasswordAndEndSessions, findContentAuthor };
