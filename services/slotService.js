/* ===========================
   SLOT SERVICE — one appointment at a time
   Calls, home/office visits and device pickups share one calendar,
   because the same person handles them all. A call takes 30 minutes. A
   visit takes 2 hours and a pickup 1 hour, each plus an hour of travel
   afterwards. Payments in progress hold their time too.

   Opening checkout holds the time for HOLD_MINUTES, so two customers
   can't pay for the same slot. If someone pays after their hold has run
   out and the time has gone, we still honour the payment and alert the
   admin to move one of them (`findClash`) — a paid customer is never
   left with nothing.
=========================== */

const db = require("../config/db");
const Slot = require("../models/Slot.model");
const { PaymentError, parseMetadata } = require("./paymentService");
const { DURATION_MINUTES, availableSlots, parseTime } = require("../utils/schedule");

const HOLD_MINUTES = 30;
const LOCK_WAIT_SECONDS = 5;
const TRAVEL_MINUTES = 60;

// How long each appointment keeps the calendar busy.
const BLOCK_MINUTES = {
  booking: DURATION_MINUTES.booking,
  visit: DURATION_MINUTES.visit + TRAVEL_MINUTES,
  pickup: DURATION_MINUTES.pickup + TRAVEL_MINUTES,
};

const interval = (time, minutes) => {
  const start = parseTime(String(time ?? ""));
  return start === null ? null : { start, end: start + minutes };
};

/** Everything on the calendar for `date`, as { type, id, start, end, ... }. */
async function busyTimes(executor, date) {
  // Holds are read FIRST: if a payment turns into a booking between
  // these queries, we see it twice rather than not at all.
  const holds = await Slot.findHolds(executor, date, HOLD_MINUTES);
  const [calls, pickups] = await Promise.all([Slot.findBookedCalls(executor, date), Slot.findBookedPickups(executor, date)]);

  return [
    ...holds.map((row) => {
      const meta = parseMetadata(row.metadata);
      const isPickup = row.purpose === "shipment";
      const kind = isPickup ? "pickup" : meta.support_type === "visit" ? "visit" : "booking";
      return {
        type: "payment",
        id: row.reference,
        reference: row.reference,
        userId: row.user_id,
        paid: row.status === "success",
        ...interval(
          isPickup ? meta.pickup_time : meta.booking_time,
          BLOCK_MINUTES[kind],
        ),
      };
    }),
    ...calls.map((row) => ({
      type: "booking",
      id: row.id,
      reference: row.reference,
      ...interval(
        row.start_time,
        row.support_type === "visit" ? BLOCK_MINUTES.visit : Number(row.duration) || BLOCK_MINUTES.booking,
      ),
    })),
    ...pickups.map((row) => ({
      type: "shipment",
      id: row.id,
      reference: row.reference,
      ...interval(row.start_time, BLOCK_MINUTES.pickup),
    })),
  ].filter((item) => item.start !== undefined);
}

const overlaps = (a, b) => a.start < b.end && b.start < a.end;

// A customer's own unpaid checkout never blocks them from trying again.
const isOwnUnpaid = (item, userId) =>
  item.type === "payment" && !item.paid && userId != null && Number(item.userId) === Number(userId);

/** Start times on `date` that are inside working hours and still free. */
async function openSlots(date, kind, userId = null) {
  const candidates = availableSlots(date, kind);
  if (!candidates.length) return [];
  const busy = (await busyTimes(db, date)).filter((item) => !isOwnUnpaid(item, userId));
  return candidates.filter((slot) => {
    const wanted = interval(slot, BLOCK_MINUTES[kind]);
    return !busy.some((item) => overlaps(item, wanted));
  });
}

/**
 * Checks the time is free and runs `create(connection)` (which stores the
 * pending payment that holds it) before anyone else can check.
 */
async function reserveSlot({ kind, date, time, userId }, create) {
  const connection = await db.getConnection();
  let locked = false;
  let healthy = true;
  try {
    locked = await Slot.lockDay(connection, date, LOCK_WAIT_SECONDS);
    if (!locked) {
      throw new PaymentError(503, "We're a little busy right now. Please try again in a moment.", "SLOT_BUSY");
    }

    const wanted = interval(time, BLOCK_MINUTES[kind]);
    const conflicts = (await busyTimes(connection, date)).filter(
      (item) => !isOwnUnpaid(item, userId) && overlaps(item, wanted),
    );

    const ownPaid = conflicts.find((item) => item.paid && Number(item.userId) === Number(userId));
    if (ownPaid) {
      throw new PaymentError(
        409,
        `You've already paid for this time (reference ${ownPaid.reference}). Please don't pay again. Contact support with that reference and we'll complete your booking.`,
        "ALREADY_PAID",
      );
    }
    if (conflicts.length) {
      throw new PaymentError(
        409,
        "Someone has just taken that time. Please pick another one. You haven't been charged.",
        "SLOT_TAKEN",
      );
    }

    return await create(connection);
  } finally {
    if (locked) {
      try {
        await Slot.unlockDay(connection, date);
      } catch {
        healthy = false;
      }
    }
    // Closing the connection also frees the lock, so a failed unlock
    // can't leave the day blocked.
    if (healthy) connection.release();
    else connection.destroy();
  }
}

/** Another appointment overlapping this saved one, or null. */
async function findClash({ type, id, kind, date, time }) {
  const wanted = interval(time, BLOCK_MINUTES[kind]);
  const busy = await busyTimes(db, date);
  return (
    busy.find(
      (item) =>
        !(item.type === type && Number(item.id) === Number(id)) &&
        (item.type !== "payment" || item.paid) &&
        overlaps(item, wanted),
    ) || null
  );
}

module.exports = { HOLD_MINUTES, openSlots, reserveSlot, findClash };
