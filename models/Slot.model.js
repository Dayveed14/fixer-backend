/* ===========================
   SLOT MODEL
   What is already on the calendar for one day: payments holding a time,
   booked calls and booked pickups.
=========================== */

/**
 * Payments that reserve a time but haven't become a booking/pickup yet:
 *  - paid, not yet turned into a booking (e.g. the browser closed), or
 *  - opened in the last `holdMinutes`, so the customer may be paying now.
 * Only a customer's newest unpaid attempt counts, so changing their mind
 * (or opening checkout repeatedly) never blocks more than one time.
 */
async function findHolds(executor, date, holdMinutes) {
  const [rows] = await executor.query(
    `SELECT p.reference, p.user_id, p.purpose, p.status, p.metadata
       FROM payment_transactions AS p
      WHERE p.purpose IN ('booking', 'shipment')
        AND p.entity_id IS NULL
        AND (JSON_UNQUOTE(JSON_EXTRACT(p.metadata, '$.booking_date')) = ?
          OR JSON_UNQUOTE(JSON_EXTRACT(p.metadata, '$.pickup_date')) = ?)
        AND (p.status = 'success'
          OR (p.status = 'pending'
              AND p.created_at > NOW() - INTERVAL ? MINUTE
              AND NOT EXISTS (
                SELECT 1 FROM payment_transactions AS newer
                 WHERE newer.user_id = p.user_id
                   AND newer.purpose IN ('booking', 'shipment')
                   AND newer.id > p.id)))`,
    [date, date, holdMinutes],
  );
  return rows;
}

async function findBookedCalls(executor, date) {
  const [rows] = await executor.query(
    `SELECT id, booking_reference AS reference, booking_time AS start_time, duration, support_type
       FROM bookings
      WHERE booking_date = ? AND status NOT IN ('cancelled', 'missed')`,
    [date],
  );
  return rows;
}

async function findBookedPickups(executor, date) {
  const [rows] = await executor.query(
    `SELECT id, reference, pickup_time AS start_time
       FROM shipments
      WHERE pickup_date = ? AND status <> 'cancelled'`,
    [date],
  );
  return rows;
}

/** One reservation at a time per day, across every server instance. */
async function lockDay(connection, date, waitSeconds) {
  const [rows] = await connection.query("SELECT GET_LOCK(?, ?) AS locked", [`fixer_slots_${date}`, waitSeconds]);
  // 1 = ours, 0 = timed out, NULL = error
  return !rows[0] || Number(rows[0].locked) === 1;
}

async function unlockDay(connection, date) {
  await connection.query("SELECT RELEASE_LOCK(?)", [`fixer_slots_${date}`]);
}

module.exports = { findHolds, findBookedCalls, findBookedPickups, lockDay, unlockDay };
