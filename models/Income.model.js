/* ===========================
   INCOME MODEL
   Reads the money that moved in a period. `from` and `to` are Unix
   seconds (to is exclusive), so the database's own time zone never
   shifts a payment into the wrong month.
=========================== */
const db = require("../config/db");

/** Paid Paystack payments that became a booking or repair, with that job. */
async function payments(from, to) {
  const [rows] = await db.query(
    `SELECT p.reference, p.purpose, p.amount_kobo,
            UNIX_TIMESTAMP(COALESCE(p.paid_at, p.created_at)) AS paid_unix,
            b.id AS booking_id, b.booking_reference, b.support_type, b.service_name,
            b.transport_fee, b.status AS booking_status,
            s.id AS shipment_id, s.reference AS shipment_reference, s.brand, s.device,
            s.return_fee, s.repair_outcome, s.name AS shipment_customer,
            u.first_name, u.last_name
       FROM payment_transactions p
       LEFT JOIN bookings  b ON p.entity_type = 'booking' AND b.id = p.entity_id
       LEFT JOIN shipments s ON p.entity_type LIKE 'shipment%' AND s.id = p.entity_id
       LEFT JOIN users     u ON u.id = p.user_id
      WHERE p.status = 'success' AND p.entity_id IS NOT NULL
        AND COALESCE(p.paid_at, p.created_at) >= FROM_UNIXTIME(?)
        AND COALESCE(p.paid_at, p.created_at) < FROM_UNIXTIME(?)`,
    [from, to],
  );
  return rows;
}

/** What specialists charged, on the day the device went to them. */
async function specialistCosts(from, to) {
  const [rows] = await db.query(
    `SELECT id AS shipment_id, reference AS shipment_reference, brand, device,
            specialist_name, specialist_cost, UNIX_TIMESTAMP(specialist_sent_at) AS sent_unix
       FROM shipments
      WHERE specialist_cost > 0
        AND specialist_sent_at >= FROM_UNIXTIME(?) AND specialist_sent_at < FROM_UNIXTIME(?)`,
    [from, to],
  );
  return rows;
}

/** Amounts typed in by an admin. Null if the migration hasn't been run yet. */
async function entries(firstDay, nextFirstDay) {
  try {
    const [rows] = await db.query(
      `SELECT e.id, e.kind, e.amount, e.note, DATE_FORMAT(e.entry_date, '%Y-%m-%d') AS entry_date,
              e.booking_id, b.booking_reference, e.shipment_id, s.reference AS shipment_reference
         FROM income_entries e
         LEFT JOIN bookings  b ON b.id = e.booking_id
         LEFT JOIN shipments s ON s.id = e.shipment_id
        WHERE e.entry_date >= ? AND e.entry_date < ?`,
      [firstDay, nextFirstDay],
    );
    return rows;
  } catch (err) {
    if (err.code === "ER_NO_SUCH_TABLE") return null;
    throw err;
  }
}

const JOB_TABLES = { booking: "bookings", shipment: "shipments" };

async function jobExists(type, id) {
  const [rows] = await db.query(`SELECT id FROM ${JOB_TABLES[type]} WHERE id = ?`, [id]);
  return rows.length > 0;
}

async function addEntry({ kind, amount, note, date, bookingId, shipmentId, adminId }) {
  const [result] = await db.query(
    `INSERT INTO income_entries (kind, amount, note, entry_date, booking_id, shipment_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [kind, amount, note, date, bookingId, shipmentId, adminId],
  );
  return result.insertId;
}

async function removeEntry(id) {
  const [result] = await db.query("DELETE FROM income_entries WHERE id = ?", [id]);
  return result.affectedRows > 0;
}

module.exports = { payments, specialistCosts, entries, jobExists, addEntry, removeEntry };
