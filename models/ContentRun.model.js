/* ===========================
   CONTENT RUN MODEL
   History of the content automation: one row per run.
=========================== */
const db = require("../config/db");

async function record({ kind, trigger, status, detail = null, entityIds = [] }) {
  await db.query(
    "INSERT INTO content_runs (kind, trigger_type, status, detail, entity_ids) VALUES (?, ?, ?, ?, ?)",
    [kind, trigger, status, detail ? String(detail).slice(0, 500) : null, entityIds.length ? entityIds.join(",") : null],
  );
}

/** Days since the last successful run of this kind (Infinity if never). */
async function daysSinceSuccess(kind) {
  const [[row]] = await db.query(
    `SELECT TIMESTAMPDIFF(HOUR, MAX(created_at), NOW()) AS hours
       FROM content_runs WHERE kind = ? AND status = 'success'`,
    [kind],
  );
  return row?.hours === null || row?.hours === undefined ? Infinity : Number(row.hours) / 24;
}

async function recent(limit = 20) {
  const [rows] = await db.query(
    `SELECT id, kind, trigger_type, status, detail, entity_ids, created_at
       FROM content_runs ORDER BY created_at DESC, id DESC LIMIT ?`,
    [limit],
  );
  return rows;
}

module.exports = { record, daysSinceSuccess, recent };
