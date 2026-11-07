/* ===========================
   PASSWORD RESET MODEL
   Rows in password_resets. Times are compared with the database's own
   NOW(), so the app server's timezone never matters.
=========================== */
const db = require("../config/db");

async function create({ userId, tokenHash, minutes, ip }, executor = db) {
  const [result] = await executor.query(
    `INSERT INTO password_resets (user_id, token_hash, expires_at, requested_ip)
     VALUES (?, ?, NOW() + INTERVAL ? MINUTE, ?)`,
    [userId, tokenHash, minutes, ip || null],
  );
  return result.insertId;
}

/** How many reset links this account asked for recently. */
async function countRecent(userId, minutes, executor = db) {
  const [[row]] = await executor.query(
    `SELECT COUNT(*) AS n FROM password_resets
      WHERE user_id = ? AND created_at > NOW() - INTERVAL ? MINUTE`,
    [userId, minutes],
  );
  return Number(row.n);
}

/** Only the newest link works: older unused ones are removed. */
async function discardUnused(userId, executor = db) {
  await executor.query("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL", [userId]);
}

/**
 * A link that's unused and not expired, with its account. `lock` takes a
 * row lock (inside a transaction) so a link can't be used twice at once.
 */
async function findUsable(tokenHash, { lock = false } = {}, executor = db) {
  const [rows] = await executor.query(
    `SELECT password_resets.id, password_resets.user_id, users.email, users.first_name
       FROM password_resets
       INNER JOIN users ON users.id = password_resets.user_id
      WHERE password_resets.token_hash = ?
        AND password_resets.used_at IS NULL
        AND password_resets.expires_at > NOW()
      ${lock ? "FOR UPDATE" : ""}`,
    [tokenHash],
  );
  return rows[0] || null;
}

async function markUsed(id, executor = db) {
  const [result] = await executor.query(
    "UPDATE password_resets SET used_at = NOW() WHERE id = ? AND used_at IS NULL",
    [id],
  );
  return result.affectedRows === 1;
}

/** Housekeeping: forget links that expired over a week ago. */
async function purgeOld(executor = db) {
  await executor.query("DELETE FROM password_resets WHERE expires_at < NOW() - INTERVAL 7 DAY");
}

module.exports = { create, countRecent, discardUnused, findUsable, markUsed, purgeOld };
