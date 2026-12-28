/* ===========================
   INCOME
   What Fixer keeps in a month (Abuja time), counted on the day money moves:

     + calls, services and visits (labour), repairs (the repair charge)
     + cash or transfers received outside Paystack   (typed in)
     − parts, refunds and other costs                (typed in)
     − what specialists charged                      (from the repair)

   Never income:
     - pickup, return and visit transport: it pays for dispatch
     - cancelled bookings, and repairs that couldn't be done: that money
       goes back to the customer
     - payments whose job has been deleted
     - payments not used for anything yet (Payments → "Paid, not used")
=========================== */
const Income = require("../models/Income.model");

const KINDS = ["part", "other", "refund", "received"];
const UTC_PLUS_ONE = 3600; // Abuja, no daylight saving
const CALLS = { voice: "Voice call", video: "Video call", remote_desktop: "Remote support", visit: "Home/office visit" };

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
const abujaDay = (unix) => new Date((Number(unix) + UTC_PLUS_ONE) * 1000).toISOString().slice(0, 10);
const currentMonth = (now = Date.now()) => abujaDay(now / 1000).slice(0, 7);

/** "2026-12" → "2026-11" (by = -1) or "2027-01" (by = 1). */
function shiftMonth(month, by) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

const isMonth = (value) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(String(value));

const startOf = (month) => Date.parse(`${month}-01T00:00:00Z`) / 1000 - UTC_PLUS_ONE;

function paymentLine(p) {
  const paid = Number(p.amount_kobo) / 100;
  const line = {
    id: p.reference,
    date: abujaDay(p.paid_unix),
    customer: p.shipment_customer || [p.first_name, p.last_name].filter(Boolean).join(" "),
    paid,
  };

  if (!p.booking_id && !p.shipment_id) {
    // e.g. test bookings removed from the database
    return { ...line, group: "calls", title: "Deleted job", job: null, transport: 0, returned: paid, note: "The job was deleted, so it isn't counted" };
  }
  if (p.purpose === "booking") {
    const cancelled = String(p.booking_status).toLowerCase() === "cancelled";
    const transport = cancelled ? 0 : Math.min(paid, Number(p.transport_fee) || 0);
    return {
      ...line,
      group: p.service_name || p.support_type === "visit" ? "services" : "calls",
      title: p.service_name || CALLS[p.support_type] || "Booking",
      job: { type: "booking", id: p.booking_id, reference: p.booking_reference },
      transport,
      returned: cancelled ? paid : 0,
      note: cancelled ? "Cancelled, so it isn't counted" : null,
    };
  }

  const device = [p.brand, p.device].filter(Boolean).join(" ");
  const job = { type: "shipment", id: p.shipment_id, reference: p.shipment_reference };
  if (p.purpose === "repair") {
    const transport = Math.min(paid, Number(p.return_fee) || 0);
    const failed = p.repair_outcome === "unrepairable";
    return {
      ...line,
      group: "repairs",
      title: `Repair: ${device}`,
      job,
      transport,
      returned: failed ? paid - transport : 0,
      note: failed ? "Couldn't be repaired, so it isn't counted" : null,
    };
  }
  // Pickup fee, or return delivery after a declined quote: all transport.
  return { ...line, group: "transport", title: `${p.purpose === "return" ? "Return" : "Pickup"}: ${device}`, job, transport: paid, returned: 0, note: null };
}

function entryLine(e) {
  const amount = Number(e.amount);
  return {
    id: `entry-${e.id}`,
    entry_id: e.id,
    group: e.kind,
    date: e.entry_date,
    title: e.note,
    job: e.booking_id
      ? { type: "booking", id: e.booking_id, reference: e.booking_reference }
      : e.shipment_id
        ? { type: "shipment", id: e.shipment_id, reference: e.shipment_reference }
        : null,
    income: e.kind === "received" ? amount : -amount,
  };
}

const specialistLine = (s) => ({
  id: `specialist-${s.shipment_id}`,
  group: "specialist",
  date: abujaDay(s.sent_unix),
  title: `Specialist: ${s.specialist_name}`,
  job: { type: "shipment", id: s.shipment_id, reference: s.shipment_reference },
  income: -Number(s.specialist_cost),
});

async function forMonth(month) {
  const next = shiftMonth(month, 1);
  const [payments, specialists, entries] = await Promise.all([
    Income.payments(startOf(month), startOf(next)),
    Income.specialistCosts(startOf(month), startOf(next)),
    Income.entries(`${month}-01`, `${next}-01`),
  ]);

  const totals = { calls: 0, services: 0, repairs: 0, received: 0, part: 0, specialist: 0, other: 0, refund: 0, transport: 0, returned: 0, paid: 0, income: 0 };
  const lines = [
    ...payments.map(paymentLine).map((l) => ({ ...l, income: l.paid - l.transport - l.returned })),
    ...specialists.map(specialistLine),
    ...(entries || []).map(entryLine),
  ];
  for (const l of lines) {
    if (l.paid !== undefined) {
      totals.paid += l.paid;
      totals.transport += l.transport;
      totals.returned += l.returned;
    }
    // Costs are reported as positive numbers. Transport has no income part.
    if (l.group !== "transport") totals[l.group] += Math.abs(l.income);
    totals.income += l.income;
  }
  lines.sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id)));
  return { month, totals, lines, can_add: entries !== null };
}

/** A month's income, with how the month before did. */
async function report(month = currentMonth()) {
  if (!isMonth(month)) throw fail(400, "Choose a month, like 2026-12.");
  const [now, before] = await Promise.all([forMonth(month), forMonth(shiftMonth(month, -1))]);
  const previous = before.totals.income;
  return {
    ...now,
    previous_income: previous,
    change_percent: previous > 0 ? ((now.totals.income - previous) / previous) * 100 : null,
  };
}

async function addEntry(body, adminId) {
  const kind = String(body?.kind || "");
  const amount = Number(body?.amount);
  const note = String(body?.note || "").replace(/\s+/g, " ").trim();
  const date = String(body?.date || abujaDay(Date.now() / 1000));

  if (!KINDS.includes(kind)) throw fail(400, "Choose what this is.");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) throw fail(400, "Enter an amount above zero.");
  if (!note || note.length > 200) throw fail(400, "Say what it was for (up to 200 characters).");
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw fail(400, "Choose a valid date.");
  }
  if (date > abujaDay(Date.now() / 1000)) throw fail(400, "The date can't be in the future.");

  let job = null;
  if (body.job) {
    const id = Number(body.job.id);
    if (!["booking", "shipment"].includes(body.job.type) || !Number.isInteger(id) || !(await Income.jobExists(body.job.type, id))) {
      throw fail(404, "We couldn't find that job.");
    }
    job = { type: body.job.type, id };
  }

  try {
    return await Income.addEntry({
      kind,
      amount: Math.round(amount * 100) / 100,
      note,
      date,
      bookingId: job?.type === "booking" ? job.id : null,
      shipmentId: job?.type === "shipment" ? job.id : null,
      adminId,
    });
  } catch (err) {
    if (err.code === "ER_NO_SUCH_TABLE") throw fail(503, "Run the 2026-12-28c_income.sql migration first.");
    throw err;
  }
}

async function removeEntry(id) {
  if (!Number.isInteger(Number(id)) || !(await Income.removeEntry(Number(id)))) throw fail(404, "That entry is already gone.");
}

module.exports = { report, addEntry, removeEntry, currentMonth };
