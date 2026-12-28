/* ===========================
   REFUND RULE — customer cancels a home/office visit
     by the day before          → everything back
     on the day, before we come → labour back, transport kept
     after the visit time       → null: the admin decides
   Refunds are made by hand in Paystack; this works out how much.
   The same rule is shown to customers (frontend utils/bookingTypes.js
   and the policy page), so change them together.
=========================== */
const { nowInBusinessTz, parseTime } = require("./schedule");

const pad = (n) => String(n).padStart(2, "0");

// The database driver returns DATE columns as local-midnight Dates.
const dayOf = (value) =>
  value instanceof Date
    ? `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
    : String(value).slice(0, 10);

function visitRefund(booking, now = new Date()) {
  const today = nowInBusinessTz(now);
  const day = dayOf(booking.booking_date);
  if (today.date < day) return Number(booking.amount);
  if (today.date === day && today.minutes < parseTime(String(booking.booking_time))) {
    return Number(booking.labour_amount);
  }
  return null;
}

module.exports = { visitRefund };
