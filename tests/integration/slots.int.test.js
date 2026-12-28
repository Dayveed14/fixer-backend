// P0: one appointment at a time. Two customers can't pay for the same
// time, calls and pickups share a calendar, and holds expire.
jest.mock("../../services/paystackService");
jest.mock("../../services/mailService");
jest.mock("../../services/meshCentralService");
jest.mock("../../services/gemini");

const request = require("supertest");
const app = require("../../app");
const { verifyTransaction } = require("../../services/paystackService");
const { db, resetData, createUser, auth, count } = require("./helpers");
const { nextWorkday, addDays } = require("../helpers/dates");

const DATE = nextWorkday();
let ada;
let ben;

const init = (user, body) => request(app).post("/api/payments/initialize").set("Authorization", auth(user)).send(body);
const call = (user, time, date = DATE) =>
  init(user, { purpose: "booking", support_type: "voice", booking_date: date, booking_time: time });
const pickup = (user, time, date = DATE) => init(user, { purpose: "shipment", zone: "garki", pickup_date: date, pickup_time: time });

const book = (user, reference, time) =>
  request(app)
    .post("/api/bookings")
    .set("Authorization", auth(user))
    .send({ support_type: "voice", booking_date: DATE, booking_time: time, payment_reference: reference });

const ship = (user, reference, time) =>
  request(app)
    .post("/api/shipments")
    .set("Authorization", auth(user))
    .send({
      name: "Ada L", phone: "0803", device: "Laptop", brand: "HP", fault: "No power", address: "1 Test St",
      zone: "garki", pickup_date: DATE, pickup_time: time, payment_reference: reference,
    });

async function openTimes(kind, user) {
  const req = request(app).get(`/api/${kind}/slots?date=${DATE}`);
  if (user) req.set("Authorization", auth(user));
  const res = await req;
  expect(res.status).toBe(200);
  return res.body.available;
}

const ageHold = (reference, minutes) =>
  db.query("UPDATE payment_transactions SET created_at = NOW() - INTERVAL ? MINUTE WHERE reference = ?", [minutes, reference]);

beforeEach(async () => {
  await resetData();
  verifyTransaction.mockReset().mockImplementation(async (reference) => {
    const [[tx]] = await db.query("SELECT amount_kobo FROM payment_transactions WHERE reference = ?", [reference]);
    return { status: "success", currency: "NGN", amount: tx.amount_kobo, id: 1, channel: "card" };
  });
  ada = await createUser();
  ben = await createUser();
});

afterAll(() => db.end());

it("25 customers choosing the same time at once: exactly one gets to pay", async () => {
  const users = await Promise.all(Array.from({ length: 25 }, () => createUser()));
  const results = await Promise.all(users.map((u) => call(u, "10:00")));

  expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  const refused = results.filter((r) => r.status !== 201);
  expect(refused.every((r) => r.status === 409 && r.body.code === "SLOT_TAKEN")).toBe(true);
  expect(await count("payment_transactions")).toBe(1);
});

it("a booked time disappears from the picker and can't be paid for", async () => {
  const { body } = await call(ada, "10:00");
  expect((await book(ada, body.reference, "10:00")).status).toBe(201);

  const times = await openTimes("bookings");
  expect(times).not.toContain("10:00");
  expect(times).toEqual(expect.arrayContaining(["09:30", "10:30"]));
  expect((await call(ben, "10:00")).status).toBe(409);
  expect((await call(ada, "10:00")).status).toBe(409); // not even the same customer
  expect((await call(ben, "10:30")).status).toBe(201); // back to back is fine
});

it("calls and pickups share one calendar, and a pickup also blocks an hour of travel", async () => {
  const { body } = await pickup(ada, "11:00"); // 11:00–12:00, then travel until 13:00
  expect((await ship(ada, body.reference, "11:00")).status).toBe(201);

  expect((await call(ben, "11:30")).status).toBe(409);
  expect((await call(ben, "12:30")).status).toBe(409); // travelling
  expect((await pickup(ben, "10:00")).status).toBe(409); // no time to get from one to the next
  const calls = await openTimes("bookings");
  expect(calls).toEqual(expect.arrayContaining(["10:30", "13:00"]));
  for (const t of ["11:00", "11:30", "12:00", "12:30"]) expect(calls).not.toContain(t);
  const pickups = await openTimes("shipments");
  expect(pickups).toEqual(expect.arrayContaining(["09:00", "13:00"]));
  for (const t of ["09:30", "10:00", "11:00", "12:30"]) expect(pickups).not.toContain(t);
});

it("checkout holds the time for others but not for the customer who opened it", async () => {
  expect((await call(ada, "14:00")).status).toBe(201);
  expect(await openTimes("bookings")).not.toContain("14:00");
  expect(await openTimes("bookings", ben)).not.toContain("14:00");
  expect(await openTimes("bookings", ada)).toContain("14:00");
  expect((await call(ada, "14:00")).status).toBe(201); // closed the popup, tries again
});

it("an abandoned checkout frees the time after 30 minutes", async () => {
  const { body } = await call(ada, "14:00");
  await ageHold(body.reference, 29);
  expect((await call(ben, "14:00")).status).toBe(409);
  await ageHold(body.reference, 31);
  expect((await call(ben, "14:00")).status).toBe(201);
});

it("changing to another time releases the first one, so nobody can hold the whole day", async () => {
  await call(ada, "14:00");
  await call(ada, "15:00");
  expect((await call(ben, "14:00")).status).toBe(201);
  const carl = await createUser();
  expect((await call(carl, "15:00")).status).toBe(409);
});

it("cancelled bookings and pickups free their time", async () => {
  const a = await call(ada, "10:00");
  const booking = await book(ada, a.body.reference, "10:00");
  await request(app).patch(`/api/bookings/${booking.body.id}/status`).set("Authorization", auth(ada)).send({ status: "cancelled" });
  expect((await call(ben, "10:00")).status).toBe(201);

  const p = await pickup(ada, "12:00");
  const shipment = await ship(ada, p.body.reference, "12:00");
  await db.query("UPDATE shipments SET status = 'cancelled' WHERE id = ?", [shipment.body.id]);
  const carl = await createUser();
  expect((await pickup(carl, "12:00")).status).toBe(201);
});

it("paid but not submitted (browser closed): the time stays theirs and they aren't charged twice", async () => {
  const { body } = await call(ada, "10:00");
  await db.query("UPDATE payment_transactions SET status = 'success', created_at = NOW() - INTERVAL 3 HOUR WHERE reference = ?", [body.reference]);

  expect((await call(ben, "10:00")).body.code).toBe("SLOT_TAKEN");
  const again = await call(ada, "10:00");
  expect(again.status).toBe(409);
  expect(again.body.code).toBe("ALREADY_PAID");
  expect(again.body.message).toContain(body.reference);
});

it("paying after the hold ran out is honoured, and the admin is told about the clash", async () => {
  const late = await call(ada, "10:00");
  await ageHold(late.body.reference, 45);
  const quick = await call(ben, "10:00");
  expect((await book(ben, quick.body.reference, "10:00")).status).toBe(201);
  expect(await count("notifications", "title LIKE 'Time clash%'")).toBe(0);

  expect((await book(ada, late.body.reference, "10:00")).status).toBe(201);
  const [alerts] = await db.query("SELECT message FROM notifications WHERE title LIKE 'Time clash%' AND role = 'admin'");
  expect(alerts).toHaveLength(1);
  expect(alerts[0].message).toContain("#BK");
});

it("other days are unaffected, and Sunday opens at noon", async () => {
  await call(ada, "14:00");
  let sunday = DATE;
  while (new Date(`${sunday}T00:00:00Z`).getUTCDay() !== 0) sunday = addDays(sunday, 1);
  const res = await request(app).get(`/api/bookings/slots?date=${sunday}`);
  expect(res.body.available[0]).toBe("12:00");
  expect((await call(ben, "10:00", sunday)).status).toBe(400);
  expect((await call(ben, "14:00", sunday)).status).toBe(201);
});

it("the day's lock is always released, even after a refusal", async () => {
  await call(ada, "10:00");
  await call(ben, "10:00");
  const [[row]] = await db.query("SELECT IS_FREE_LOCK(?) AS free_lock", [`fixer_slots_${DATE}`]);
  expect(Number(row.free_lock)).toBe(1);
});
