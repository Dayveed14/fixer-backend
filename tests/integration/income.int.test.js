// Income on a real database: what counts, what doesn't, and which month.
jest.mock("../../services/paystackService");
jest.mock("../../services/mailService");
jest.mock("../../services/meshCentralService");
jest.mock("../../services/gemini");

const request = require("supertest");
const app = require("../../app");
const { db, resetData, createUser, auth } = require("./helpers");

let ada;
let admin;
let n;
const api = (method, path, user, body) => {
  const req = request(app)[method](path).set("Authorization", auth(user));
  return body ? req.send(body) : req;
};
const income = async (month = "2026-03") => (await api("get", `/api/income?month=${month}`, admin)).body;

async function pay(purpose, amount, entityType, entityId, paidAt = "2026-03-10T10:00:00Z", status = "success") {
  n += 1;
  await db.query(
    `INSERT INTO payment_transactions (reference, user_id, email, purpose, amount_kobo, status, entity_type, entity_id, paid_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, FROM_UNIXTIME(?))`,
    [`T${n}`, ada.id, ada.email, purpose, amount * 100, status, entityType, entityId, Date.parse(paidAt) / 1000],
  );
}
async function booking(fields = {}) {
  n += 1;
  const row = { booking_reference: `#BK${n}`, user_id: ada.id, support_type: "voice", booking_date: "2026-03-12", booking_time: "10:00", amount: 0, payment_status: "paid", payment_reference: `B${n}`, status: "confirmed", ...fields };
  const [r] = await db.query("INSERT INTO bookings SET ?", [row]);
  return r.insertId;
}
async function shipment(fields = {}) {
  n += 1;
  const row = { reference: `FXR-${n}`, name: "Ada", email: ada.email, phone: "1", device: "Laptop", brand: "HP", fault: "x", address: "x", city: "Abuja", pickup_date: "2026-03-10", pickup_time: "10:00", fee_amount: 3000, payment_reference: `S${n}`, status: "repair", ...fields };
  const [r] = await db.query("INSERT INTO shipments SET ?", [row]);
  return r.insertId;
}

beforeEach(async () => {
  await resetData();
  n = 0;
  ada = await createUser();
  admin = await createUser({ role: "admin" });
});
afterAll(() => db.end());

it("counts labour, calls and repairs; leaves out transport; takes off parts and specialists", async () => {
  await pay("booking", 5000, "booking", await booking());
  const visit = await booking({ support_type: "visit", service_name: "RAM replacement", labour_amount: 7000, transport_fee: 3000 });
  await pay("booking", 10000, "booking", visit);
  const laptop = await shipment({ repair_cost: 40000, return_fee: 3000, specialist_name: "Musa", specialist_cost: 15000, specialist_sent_at: "2026-03-11 12:00:00" });
  await pay("shipment", 3000, "shipment", laptop);
  await pay("repair", 43000, "shipment_repair", laptop);

  for (const body of [
    { kind: "part", amount: 20000, note: "8GB RAM", date: "2026-03-12", job: { type: "booking", id: visit } },
    { kind: "received", amount: 22000, note: "Paid for the RAM by transfer", date: "2026-03-12" },
    { kind: "refund", amount: 1000, note: "Goodwill", date: "2026-03-13" },
    { kind: "other", amount: 500, note: "Data", date: "2026-03-13" },
  ]) expect((await api("post", "/api/income/entries", admin, body)).status).toBe(201);

  const { totals, lines, can_add } = await income();
  expect(totals).toMatchObject({ paid: 61000, transport: 9000, calls: 5000, services: 7000, repairs: 40000, received: 22000, part: 20000, specialist: 15000, refund: 1000, other: 500 });
  expect(totals.income).toBe(5000 + 7000 + 40000 + 22000 - 20000 - 15000 - 1000 - 500);
  expect(lines.reduce((sum, l) => sum + l.income, 0)).toBe(totals.income); // the list adds up to the total
  expect(lines.find((l) => l.title === "8GB RAM").job).toMatchObject({ type: "booking", id: visit });
  expect(can_add).toBe(true);
});

it("doesn't count money that goes back, isn't paid, or isn't used yet", async () => {
  await pay("booking", 10000, "booking", await booking({ status: "cancelled", support_type: "visit", transport_fee: 3000 }));
  await pay("repair", 43000, "shipment_repair", await shipment({ return_fee: 3000, repair_outcome: "unrepairable" }));
  await pay("booking", 5000, null, null);
  await pay("booking", 2000, "booking", 987654); // booking since deleted
  await pay("booking", 5000, "booking", await booking(), "2026-03-10T10:00:00Z", "pending");
  const { totals } = await income();
  expect(totals).toMatchObject({ income: 0, paid: 55000, returned: 52000, transport: 3000 });
});

it("months follow Abuja time and compare with the month before", async () => {
  await pay("booking", 4000, "booking", await booking(), "2026-02-28T22:59:00Z"); // 11:59pm, 28 Feb
  await pay("booking", 5000, "booking", await booking(), "2026-02-28T23:30:00Z"); // 12:30am, 1 March
  const march = await income();
  expect(march.totals.income).toBe(5000);
  expect(march.lines[0].date).toBe("2026-03-01");
  expect(march).toMatchObject({ previous_income: 4000, change_percent: 25 });
  expect((await income("2026-04")).totals.income).toBe(0);
});

it("the dashboard shows this month's income", async () => {
  await pay("booking", 5000, "booking", await booking(), new Date().toISOString());
  const { body } = await api("get", "/api/stats/dashboard", admin);
  expect(body).toMatchObject({ income: 5000, revenue: 5000, incomeChangePercent: null });
});

it("checks entries, removes them, and is admin only", async () => {
  const good = { kind: "part", amount: 100, note: "Screw", date: "2026-03-01" };
  for (const bad of [{ kind: "gift" }, { amount: 0 }, { amount: "abc" }, { note: " " }, { date: "2026-02-31" }, { date: "2999-01-01" }, { date: "2099-01-01" }]) {
    expect((await api("post", "/api/income/entries", admin, { ...good, ...bad })).status).toBe(400);
  }
  expect((await api("post", "/api/income/entries", admin, { ...good, job: { type: "booking", id: 999 } })).status).toBe(404);
  expect((await api("post", "/api/income/entries", admin, { ...good, job: { type: "users", id: ada.id } })).status).toBe(404);
  const { id } = (await api("post", "/api/income/entries", admin, good)).body;
  expect((await income()).totals.income).toBe(-100);
  expect((await api("delete", `/api/income/entries/${id}`, admin)).status).toBe(200);
  expect((await api("delete", `/api/income/entries/${id}`, admin)).status).toBe(404);
  expect((await income()).lines).toEqual([]);
  expect((await api("get", "/api/income?month=2026-13", admin)).status).toBe(400);
  for (const who of [ada, await createUser({ role: "technician" })]) {
    expect((await api("get", "/api/income", who)).status).toBe(403);
    expect((await api("post", "/api/income/entries", who, good)).status).toBe(403);
  }
});

it("still works before the migration has been run", async () => {
  await db.query("RENAME TABLE income_entries TO income_entries_away");
  try {
    await pay("booking", 5000, "booking", await booking());
    expect(await income()).toMatchObject({ can_add: false, totals: { income: 5000 } });
    expect((await api("post", "/api/income/entries", admin, { kind: "part", amount: 1, note: "x", date: "2026-03-01" })).status).toBe(503);
  } finally {
    await db.query("RENAME TABLE income_entries_away TO income_entries");
  }
});
