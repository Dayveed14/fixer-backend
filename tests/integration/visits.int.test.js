// P0: named services, home/office visits, self-assignment, taking a
// device away from a visit, and specialist handover, on a real database.
jest.mock("../../services/paystackService");
jest.mock("../../services/mailService");
jest.mock("../../services/meshCentralService");
jest.mock("../../services/gemini");

const request = require("supertest");
const app = require("../../app");
const sendMail = require("../../services/mailService");
const { verifyTransaction } = require("../../services/paystackService");
const { db, resetData, createUser, auth, count } = require("./helpers");
const { nextWorkday, addDays } = require("../helpers/dates");

const DATE = nextWorkday();
let ada;
let ben;
let admin;
let tech;

const api = (method, path, user, body) => {
  const req = request(app)[method](path);
  if (user) req.set("Authorization", auth(user));
  return body ? req.send(body) : req;
};
const visitBody = (extra = {}) => ({
  purpose: "booking",
  service_id: "ram",
  mode: "visit",
  booking_date: DATE,
  booking_time: "10:00",
  zone: "garki",
  address: "12 <b>Test</b> Street",
  phone: "0803 000 0000",
  ...extra,
});
const init = (user, extra) => api("post", "/api/payments/initialize", user, visitBody(extra));
const book = (user, reference, extra = {}) =>
  api("post", "/api/bookings", user, {
    support_type: "visit",
    booking_date: DATE,
    booking_time: "10:00",
    device: "HP 840",
    issue_summary: "Add 8GB",
    payment_reference: reference,
    ...extra,
  });
async function bookedVisit(user = ada, extra = {}) {
  const intent = await init(user, extra);
  expect(intent.status).toBe(201);
  const res = await book(user, intent.body.reference, extra.booking_time ? { booking_time: extra.booking_time } : {});
  expect(res.status).toBe(201);
  return res.body.id;
}

beforeEach(async () => {
  await resetData();
  sendMail.mockClear();
  verifyTransaction.mockReset().mockImplementation(async (reference) => {
    const [[tx]] = await db.query("SELECT amount_kobo FROM payment_transactions WHERE reference = ?", [reference]);
    return { status: "success", currency: "NGN", amount: tx.amount_kobo, id: 1, channel: "card" };
  });
  ada = await createUser();
  ben = await createUser();
  admin = await createUser({ role: "admin" });
  tech = await createUser({ role: "technician" });
});
afterAll(() => db.end());

describe("price list", () => {
  it("is public, seeded by the migration, and matches the code defaults", async () => {
    const res = await api("get", "/api/services");
    expect(res.status).toBe(200);
    const { SERVICES } = require("../../config/services");
    expect(res.body).toEqual(SERVICES);
  });

  it("admin edits apply to the next payment; switched-off services can't be booked", async () => {
    const original = (await api("get", "/api/services/all", admin)).body;
    try {
      const edited = original.map((s) => (s.id === "ram" ? { ...s, labour: 9000 } : s.id === "ssd" ? { ...s, active: false } : s));
      expect((await api("put", "/api/services", admin, { services: edited })).status).toBe(200);
      expect((await init(ada)).body.amount).toBe(11000);
      expect((await init(ben, { service_id: "ssd", booking_time: "14:00" })).status).toBe(400);
      expect((await api("get", "/api/services")).body.map((s) => s.id)).not.toContain("ssd");
    } finally {
      await api("put", "/api/services", admin, { services: original });
    }
  });

  it.each([
    ["no labour price for a visit", { labour: null }, /labour price/],
    ["no way to do it", { visit: false, pickup: false }, /at least one/],
    ["a fractional price", { labour: 700.5 }, /whole number/],
    ["no name", { name: " " }, /name/],
  ])("refuses %s and saves nothing", async (_label, patch, message) => {
    const services = (await api("get", "/api/services/all", admin)).body.map((s) => (s.id === "ram" ? { ...s, ...patch } : s));
    const res = await api("put", "/api/services", admin, { services });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
    expect((await api("get", "/api/services")).body.find((s) => s.id === "ram").labour).toBe(7000);
  });

  it("only admins can change it", async () => {
    expect((await api("put", "/api/services", ada, { services: [] })).status).toBe(403);
    expect((await api("get", "/api/services/all", tech)).status).toBe(403);
  });
});

describe("booking a visit", () => {
  it("charges labour + the area's transport and stores where to go", async () => {
    const intent = await init(ada, { amount: 1 });
    expect(intent.body).toMatchObject({ amount: 9000, labour: 7000, transport: 2000 });

    // Address and price come from the payment, whatever the browser sends.
    const res = await book(ada, intent.body.reference, { visit_address: "Elsewhere", labour_amount: 1 });
    expect(res.status).toBe(201);
    const [[row]] = await db.query("SELECT * FROM bookings WHERE id = ?", [res.body.id]);
    expect(row).toMatchObject({
      support_type: "visit",
      service_id: "ram",
      service_name: "RAM replacement or upgrade",
      visit_zone: "garki",
      visit_address: "12 <b>Test</b> Street",
      contact_phone: "0803 000 0000",
      duration: 120,
    });
    expect([Number(row.amount), Number(row.labour_amount), Number(row.transport_fee)]).toEqual([9000, 7000, 2000]);

    const html = sendMail.mock.calls.map(([m]) => m.html).join("");
    expect(html).toContain("12 &lt;b&gt;Test&lt;/b&gt; Street");
    expect(html).not.toContain("<b>Test</b>");
  });

  it.each([
    ["an unknown service", { service_id: "nope" }],
    ["a pickup-only service", { service_id: "screen" }],
    ["a visit-only service done remotely", { mode: "remote" }],
    ["a made-up way of doing it", { mode: "pickup" }],
    ["an unknown area", { zone: "lagos" }],
    ["no address", { address: "" }],
    ["no phone", { phone: "12" }],
    ["a visit that would end after closing", { booking_time: "15:30" }],
  ])("refuses %s before any payment exists", async (_label, extra) => {
    expect((await init(ada, extra)).status).toBe(400);
    expect(await count("payment_transactions")).toBe(0);
  });

  it("blocks two hours plus an hour of travel", async () => {
    await bookedVisit(); // 10:00–12:00, travel until 13:00
    const call = (time) =>
      api("post", "/api/payments/initialize", ben, { purpose: "booking", support_type: "voice", booking_date: DATE, booking_time: time });
    for (const t of ["10:00", "11:30", "12:30"]) expect((await call(t)).status).toBe(409);
    expect((await init(ben, { booking_time: "09:00" })).status).toBe(409);

    const visits = (await api("get", `/api/bookings/slots?date=${DATE}&type=visit`)).body.available;
    expect(visits).toEqual(["13:00", "13:30", "14:00", "14:30", "15:00"]);
    const calls = (await api("get", `/api/bookings/slots?date=${DATE}`)).body.available;
    expect(calls).toEqual(expect.arrayContaining(["09:00", "09:30", "13:00", "16:30"]));
    expect(calls).not.toContain("12:30");
    expect((await call("13:00")).status).toBe(201);
  });

  it("can't use a cheaper payment for a visit, or a visit payment for something else", async () => {
    const voice = await api("post", "/api/payments/initialize", ada, { purpose: "booking", support_type: "voice", booking_date: DATE, booking_time: "14:00" });
    expect((await book(ada, voice.body.reference, { booking_time: "14:00" })).status).toBe(409);
    const visit = await init(ada);
    expect((await book(ada, visit.body.reference, { support_type: "voice" })).status).toBe(409);
    expect(await count("bookings")).toBe(0);
  });

  it("a remote service costs labour only and works like a remote session", async () => {
    const intent = await init(ada, { service_id: "office_install", mode: "remote", zone: undefined, address: undefined });
    expect(intent.body).toMatchObject({ amount: 10000, transport: 0 });
    const res = await book(ada, intent.body.reference, { support_type: "remote" });
    expect(res.status).toBe(201);
    const [[row]] = await db.query("SELECT support_type, duration, service_name, visit_address FROM bookings WHERE id = ?", [res.body.id]);
    expect(row).toEqual({ support_type: "remote_desktop", duration: 30, service_name: "Microsoft Office installation", visit_address: null });
  });
});

describe("doing the job", () => {
  it("an admin can take a visit themselves without being emailed about it", async () => {
    const id = await bookedVisit();
    sendMail.mockClear();
    const assignable = (await api("get", "/api/users/technicians?assignable=true", admin)).body.map((u) => u.id);
    expect(assignable).toEqual(expect.arrayContaining([admin.id, tech.id]));
    expect((await api("get", "/api/users/technicians", admin)).body.map((u) => u.id)).toEqual([tech.id]);
    expect((await api("get", "/api/users/technicians?assignable=true", ada)).body.map((u) => u.id)).toEqual([tech.id]);

    expect((await api("patch", `/api/bookings/${id}/assign`, admin, { technician_id: admin.id })).status).toBe(200);
    expect(sendMail.mock.calls.map(([m]) => m.to)).toEqual([ada.email]);
    const mine = (await api("get", `/api/bookings?technician_id=${admin.id}`, admin)).body;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ visit_address: "12 <b>Test</b> Street", customer_phone: "0803 000 0000", status: "confirmed" });
    expect((await api("patch", `/api/bookings/${id}/assign`, admin, { technician_id: ada.id })).status).toBe(404);
  });

  it("the admin hears about it when a customer cancels, and the time is freed", async () => {
    const id = await bookedVisit();
    sendMail.mockClear();
    expect((await api("patch", `/api/bookings/${id}/status`, ada, { status: "cancelled" })).status).toBe(200);
    expect(await count("notifications", "role = 'admin' AND title = 'Booking cancelled by customer'")).toBe(1);
    expect(sendMail.mock.calls[0][0].subject).toMatch(/^Cancelled: #BK/);
    expect(sendMail.mock.calls[0][0].html).toContain("Refund ₦9,000 in Paystack."); // cancelled before the day
    expect((await init(ben)).status).toBe(201);
    expect((await api("patch", `/api/bookings/${id}/status`, ada, { status: "cancelled" })).status).toBe(409);
  });

  it("a device can be taken from a visit into repairs, once, by the person on the job", async () => {
    const id = await bookedVisit();
    const body = { device: "Laptop", brand: "HP 840", fault: "Dead charging IC" };
    expect((await api("post", `/api/bookings/${id}/take-in`, admin, body)).status).toBe(409); // not assigned yet
    await api("patch", `/api/bookings/${id}/assign`, admin, { technician_id: admin.id });
    expect((await api("post", `/api/bookings/${id}/take-in`, tech, body)).status).toBe(403);
    expect((await api("post", `/api/bookings/${id}/take-in`, ada, body)).status).toBe(403);
    expect((await api("post", `/api/bookings/${id}/take-in`, admin, { ...body, fault: "" })).status).toBe(400);

    const results = await Promise.all([1, 2, 3].map(() => api("post", `/api/bookings/${id}/take-in`, admin, body)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const [[s]] = await db.query("SELECT * FROM shipments");
    expect(s).toMatchObject({ status: "device_collected", user_id: ada.id, pickup_zone: "garki", phone: "0803 000 0000" });
    expect(Number(s.fee_amount)).toBe(0);
    const [[b]] = await db.query("SELECT status FROM bookings WHERE id = ?", [id]);
    expect(b.status).toBe("completed");

    // …and it carries on through the normal repair steps.
    expect((await api("patch", `/api/shipments/${s.id}/status`, admin, { status: "diagnosis" })).status).toBe(200);
    const quote = await api("post", `/api/shipments/${s.id}/quote`, admin, { diagnosis: "IC", repair_cost: 30000 });
    expect(quote.body).toMatchObject({ return_fee: 2000, quote_total: 32000 });
  });
});

describe("specialist handover", () => {
  async function shipmentInRepair() {
    const id = await bookedVisit();
    await api("patch", `/api/bookings/${id}/assign`, admin, { technician_id: admin.id });
    const { body } = await api("post", `/api/bookings/${id}/take-in`, admin, { device: "Laptop", brand: "HP", fault: "IC" });
    await db.query("UPDATE shipments SET status = 'repair', approval_status = 'approved', technician_id = ?, repair_outcome = 'repaired' WHERE id = ?", [admin.id, body.id]);
    return body.id;
  }
  const hand = (id, body, user = admin) => api("post", `/api/shipments/${id}/specialist`, user, body);

  it("can't be checked or sent back until it's returned; the customer never sees who or how much", async () => {
    const id = await shipmentInRepair();
    expect((await hand(id, { action: "send", name: "" })).status).toBe(400);
    expect((await hand(id, { action: "send", name: "Musa Boards", cost: 20000 })).status).toBe(200);
    expect((await hand(id, { action: "send", name: "Again" })).status).toBe(409);
    expect((await api("patch", `/api/shipments/${id}/status`, admin, { status: "quality_check" })).status).toBe(409);

    const forAdmin = (await api("get", `/api/shipments/${id}`, admin)).body;
    expect(forAdmin).toMatchObject({ with_specialist: true, specialist_name: "Musa Boards" });
    expect(forAdmin.next_actions).toMatchObject({ statuses: [], can_return_from_specialist: true });

    for (const path of [`/api/shipments/${id}`, `/api/shipments/user/${encodeURIComponent(ada.email)}`]) {
      const text = JSON.stringify((await api("get", path, ada)).body);
      expect(text).toContain('"with_specialist":true');
      expect(text).toContain("Sent to a specialist repairer.");
      expect(text).not.toMatch(/Musa|20000|specialist_cost|specialist_name/);
    }
    const [notes] = await db.query("SELECT message FROM notifications WHERE user_id = ?", [ada.id]);
    expect(JSON.stringify(notes)).not.toMatch(/Musa/);

    expect((await hand(id, { action: "return" })).status).toBe(200);
    expect((await hand(id, { action: "return" })).status).toBe(409);
    expect((await api("patch", `/api/shipments/${id}/status`, admin, { status: "quality_check" })).status).toBe(200);
    expect((await hand(id, { action: "send", name: "Second specialist" })).status).toBe(200); // can go out again
  });

  it("only admins can do it, and only while we have the device", async () => {
    const id = await shipmentInRepair();
    expect((await hand(id, { action: "send", name: "X" }, tech)).status).toBe(403);
    expect((await hand(id, { action: "send", name: "X" }, ada)).status).toBe(403);
    await db.query("UPDATE shipments SET status = 'delivered' WHERE id = ?", [id]);
    expect((await hand(id, { action: "send", name: "X" })).status).toBe(409);
  });

  it("an admin sees only their own repairs with ?mine=true", async () => {
    const id = await shipmentInRepair();
    expect((await api("get", "/api/shipments/assigned?mine=true", admin)).body.map((s) => s.id)).toEqual([id]);
    await db.query("UPDATE shipments SET technician_id = ? WHERE id = ?", [tech.id, id]);
    expect((await api("get", "/api/shipments/assigned?mine=true", admin)).body).toEqual([]);
    expect((await api("get", "/api/shipments/assigned", admin)).body).toHaveLength(1);
  });
});

it("Sunday visits start at noon and end by 5 PM", async () => {
  let sunday = DATE;
  while (new Date(`${sunday}T00:00:00Z`).getUTCDay() !== 0) sunday = addDays(sunday, 1);
  const { available } = (await api("get", `/api/bookings/slots?date=${sunday}&type=visit`)).body;
  expect([available[0], available.at(-1)]).toEqual(["12:00", "15:00"]);
});
