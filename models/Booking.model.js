/* ===========================
   BOOKING MODEL
   Database access for bookings used by the video-call feature.
   (Older booking queries still live in Booking.Controller.js.)
=========================== */
const db = require("../config/db");

/** A booking with what a video call needs: who's in it and when. */
async function findForVideoCall(bookingId) {
  const [rows] = await db.query(
    `SELECT bookings.id, bookings.booking_reference, bookings.user_id,
            bookings.technician_id, bookings.support_type, bookings.status,
            bookings.payment_status, bookings.booking_date, bookings.booking_time,
            customer.first_name AS customer_first_name,
            customer.last_name AS customer_last_name,
            tech.first_name AS technician_first_name,
            tech.last_name AS technician_last_name
       FROM bookings
       INNER JOIN users AS customer ON customer.id = bookings.user_id
       LEFT JOIN users AS tech ON tech.id = bookings.technician_id
      WHERE bookings.id = ?`,
    [bookingId],
  );
  return rows[0] || null;
}

/** Points a booking at its in-app call page. */
async function setVideoCallLink(bookingId, url) {
  await db.query("UPDATE bookings SET meeting_url = ?, meeting_provider = 'livekit' WHERE id = ?", [url, bookingId]);
}

/** Has the customer already been told the technician joined, recently? */
async function recentlyNotifiedCallStarted(customerId, bookingId, minutes = 15) {
  const [rows] = await db.query(
    `SELECT id FROM notifications
      WHERE user_id = ? AND type = 'video_call' AND reference_id = ?
        AND created_at > NOW() - INTERVAL ? MINUTE
      LIMIT 1`,
    [customerId, bookingId, minutes],
  );
  return rows.length > 0;
}

module.exports = { findForVideoCall, setVideoCallLink, recentlyNotifiedCallStarted };
