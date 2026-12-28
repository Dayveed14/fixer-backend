// What happens to people's money and time slots when things go wrong:
// a rush for one slot, Paystack down, the database dropping mid-booking.
jest.mock("../../services/paystackService");
jest.mock("../../services/mailService");
jest.mock("../../services/meshCentralService");
jest.mock("../../services/gemini");

const mysql = require("mysql2/promise");
const request = require("supertest");
const app = require("../../app");
const paystack = require("../../services/paystackService");
const { db, resetData, createUser, auth, count } = require("./helpers");
const { nextWorkday } = require("../helpers/dates");

const DATE = nextWorkday();
const slot = { support_type: "voice", booking_date: DATE, booking_time: "10:00" };

const init = (user) =>
  request(app).post("/api/payments/initialize").set("Authorization", auth(user)).send({ purpose: "booking", ...slot });
const book = (user, reference) =>
  request(app)
    .post("/api/bookings")
    .set("Authorization", auth(user))
    .send({ ...slot, payment_reference: reference, issue_summary: "No boot" });

beforeEach(async () => {
  await resetData();
  paystack.verifyTransaction.mockReset();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => db.end());

it("25 customers go for the last slot at once: one gets it, nobody else is asked to pay", async () => {
  const users = [];
  for (let i = 0; i < 25; i += 1) users.push(await createUser());
  const results = await Promise.all(users.map(init));
  const statuses = results.map((r) => r.status);
  expect(statuses.filter((s) => s === 201)).toHaveLength(1);
  expect(statuses.filter((s) => s === 409)).toHaveLength(24);
  expect(await count("payment_transactions", "status = 'pending'", [])).toBe(1);
});

it("Paystack down after paying: nothing is lost, and trying again works", async () => {
  const ada = await createUser();
  const { reference } = (await init(ada)).body;
  const Unavailable = paystack.PaystackUnavailableError || Error;
  const down = Object.assign(new Unavailable("Paystack timed out."), { name: "PaystackUnavailableError" });
  paystack.verifyTransaction.mockRejectedValue(down);
  const failed = await book(ada, reference);
  expect(failed.status).toBeGreaterThanOrEqual(400);
  const [[tx]] = await db.query("SELECT status FROM payment_transactions WHERE reference = ?", [reference]);
  expect(tx.status).not.toBe("failed");

  paystack.verifyTransaction.mockResolvedValue({ status: "success", currency: "NGN", amount: 500000, id: 1, channel: "card" });
  expect((await book(ada, reference)).status).toBe(201);
  expect(await count("bookings", "payment_reference = ?", [reference])).toBe(1);
});

it("database connections cut mid-booking, 15 times: never half-saved, and trying again books exactly once", async () => {
  const killer = await mysql.createConnection({
    host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
  });
  paystack.verifyTransaction.mockResolvedValue({ status: "success", currency: "NGN", amount: 500000, id: 1, channel: "card" });
  let interrupted = 0;

  for (let round = 0; round < 15; round += 1) {
    await resetData();
    const ada = await createUser();
    const { reference } = (await init(ada)).body;
    const attempt = book(ada, reference).then((r) => r);
    await new Promise((r) => setTimeout(r, round * 1.5));
    const [threads] = await killer.query(
      "SELECT id FROM information_schema.processlist WHERE db = ? AND id <> CONNECTION_ID()", [process.env.DB_NAME]);
    await Promise.all(threads.map((t) => killer.query(`KILL ${Number(t.id)}`).catch(() => {})));
    if ((await attempt).status >= 500) interrupted += 1;
    await new Promise((r) => setTimeout(r, 30));

    const [[tx]] = await db.query("SELECT fulfilled_at FROM payment_transactions WHERE reference = ?", [reference]);
    const booked = await count("bookings", "payment_reference = ?", [reference]);
    expect(booked).toBe(tx.fulfilled_at ? 1 : 0); // all or nothing

    const again = await book(ada, reference);
    expect([200, 201]).toContain(again.status);
    expect(await count("bookings", "payment_reference = ?", [reference])).toBe(1);
  }
  await killer.end();
  expect(interrupted).toBeGreaterThan(0);
}, 60000);
