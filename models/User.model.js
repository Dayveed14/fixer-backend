/* ===========================
   USER MODEL
   Database access for accounts: password reset, profile photos.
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

/**
 * SELECT from users including avatar_url. Until the 2026-12-28b
 * migration has run, the same rows come back without it.
 */
async function selectWithAvatar(columns, rest, params = [], executor = db) {
  try {
    return await executor.query(`SELECT ${columns}, avatar_url FROM users ${rest}`, params);
  } catch (err) {
    if (err.code !== "ER_BAD_FIELD_ERROR") throw err;
    return executor.query(`SELECT ${columns} FROM users ${rest}`, params);
  }
}

/** Sets (or clears, with null) a person's photo. Returns the link it replaced. */
async function setAvatar(userId, url, executor = db) {
  const [rows] = await executor.query("SELECT avatar_url FROM users WHERE id = ?", [userId]);
  await executor.query("UPDATE users SET avatar_url = ? WHERE id = ?", [url, userId]);
  return rows[0]?.avatar_url || null;
}

module.exports = { findByEmail, setPasswordAndEndSessions, findContentAuthor, selectWithAvatar, setAvatar };
