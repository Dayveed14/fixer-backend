/* ===========================
   SERVICE MODEL — the `services` price list table
=========================== */
const db = require("../config/db");

/** Every row, or [] if the migration hasn't been run yet. */
async function findAll() {
  try {
    const [rows] = await db.query(
      `SELECT id, name, category, labour, remote, visit, pickup, note, active, sort_order
         FROM services ORDER BY sort_order ASC, name ASC`,
    );
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    if (err.code === "ER_NO_SUCH_TABLE") return [];
    throw err;
  }
}

/** Saves the whole list. Services missing from it are switched off, never deleted. */
async function saveAll(items, adminId) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    for (const s of items) {
      await connection.query(
        `INSERT INTO services (id, name, category, labour, remote, visit, pickup, note, active, sort_order, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name), category = VALUES(category), labour = VALUES(labour),
           remote = VALUES(remote), visit = VALUES(visit), pickup = VALUES(pickup),
           note = VALUES(note), active = VALUES(active), sort_order = VALUES(sort_order),
           updated_by = VALUES(updated_by)`,
        [s.id, s.name, s.category, s.labour, s.remote ? 1 : 0, s.visit ? 1 : 0, s.pickup ? 1 : 0, s.note, s.active ? 1 : 0, s.sort_order, adminId],
      );
    }
    await connection.query(
      `UPDATE services SET active = 0, updated_by = ? WHERE id NOT IN (${items.map(() => "?").join(",")})`,
      [adminId, ...items.map((s) => s.id)],
    );
    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

module.exports = { findAll, saveAll };
