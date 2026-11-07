// Appointments: session type rules, in-app video calls, completion without an amount.
const request = require("supertest");
const { app, db, authHeader } = require("../helpers/testApp");
const { routeQueries, callsMatching } = require("../helpers/sqlRouter");
const { generateInviteLink } = require("../../services/meshCentralService");
const { TokenVerifier } = require("livekit-server-sdk");
const videoService = require("../../services/videoService");
const createNotification = require("../../services/notificationService");

const TECH = authHeader({ id: 5, role: "technician" });

beforeEach(() => {
  db.__reset();
  generateInviteLink.mockClear();
  createNotification.mockClear();
});

describe("start session depends on the call type", () => {
  const booking = (support_type) => ({
    id: 20,
    status: "confirmed",
    booking_reference: "#BK1020",
    support_type,
    technician_id: 5,
    customer_email: "ada@example.com",
  });

  it.each([
    ["voice", /call the customer/],
    ["video", /join it from the booking/],
  ])("refuses MeshCentral for a %s call", async (type, message) => {
    db.query.mockResolvedValueOnce([[booking(type)]]);
    const res = await request(app).post("/api/bookings/20/remote-session").set("Authorization", TECH);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
    expect(generateInviteLink).not.toHaveBeenCalled();
  });

  it("creates a MeshCentral invite for remote support", async () => {
    db.query.mockResolvedValueOnce([[booking("remote_desktop")]]);
    const res = await request(app).post("/api/bookings/20/remote-session").set("Authorization", TECH);
    expect(res.status).toBe(200);
    expect(generateInviteLink).toHaveBeenCalled();
  });
});

describe("in-app video calls (LiveKit)", () => {
  const CUSTOMER = authHeader({ id: 3, role: "user" });
  const OTHER_CUSTOMER = authHeader({ id: 4, role: "user" });
  const OTHER_TECH = authHeader({ id: 6, role: "technician" });
  const ADMIN = authHeader({ id: 1, role: "admin" });

  // A video booking that starts five minutes from now (Abuja time).
  function videoBooking(extra = {}) {
    const start = new Date(Date.now() + 5 * 60000);
    const lagos = new Date(start.getTime() + 60 * 60000); // UTC+1
    return {
      id: 20,
      booking_reference: "#BK1020",
      user_id: 3,
      technician_id: 5,
      support_type: "video",
      status: "confirmed",
      payment_status: "paid",
      booking_date: lagos.toISOString().slice(0, 10),
      booking_time: lagos.toISOString().slice(11, 19),
      customer_first_name: "Ada",
      customer_last_name: "Lovelace",
      technician_first_name: "Tobi",
      technician_last_name: "Okafor",
      ...extra,
    };
  }

  const tokenFor = (auth) => request(app).post("/api/bookings/20/video-token").set("Authorization", auth);
  const verify = (jwt) => new TokenVerifier(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET).verify(jwt);

  it("gives the customer a token for this booking's room only", async () => {
    routeQueries(db.query, [[/FROM bookings/, [[videoBooking()]]]]);
    const res = await tokenFor(CUSTOMER);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ url: "wss://fixer-test.livekit.cloud", room: "fixer-booking-20", role: "customer", name: "Ada Lovelace" });
    const claims = await verify(res.body.token);
    expect(claims.sub).toBe("customer-3");
    expect(claims.video).toMatchObject({ room: "fixer-booking-20", roomJoin: true, canPublish: true, canSubscribe: true });
    expect(claims.video.roomAdmin).toBeFalsy();
    expect(claims.roomConfig).toBeUndefined(); // works on any LiveKit server version
  });

  it("the assigned technician joins and the customer is told (once)", async () => {
    routeQueries(db.query, [
      [/FROM bookings/, [[videoBooking()]]],
      [/FROM notifications/, [[]]],
      [/INSERT INTO notifications/, [{ insertId: 1 }]],
    ]);
    const res = await tokenFor(TECH);

    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Tobi (Fixer technician)");
    expect((await verify(res.body.token)).sub).toBe("technician-5");
    expect(createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 3, role: "customer", type: "video_call", title: "Your technician is in the video call", reference_id: 20 }),
    );
  });

  it("doesn't repeat the 'technician joined' notice on every reconnect", async () => {
    routeQueries(db.query, [
      [/FROM bookings/, [[videoBooking()]]],
      [/FROM notifications/, [[{ id: 9 }]]],
    ]);
    await tokenFor(TECH);
    expect(createNotification).not.toHaveBeenCalled();
  });

  it.each([
    ["another customer", OTHER_CUSTOMER],
    ["a technician who isn't assigned", OTHER_TECH],
  ])("refuses %s", async (_who, auth) => {
    routeQueries(db.query, [[/FROM bookings/, [[videoBooking()]]]]);
    const res = await tokenFor(auth);
    expect(res.status).toBe(403);
    expect(res.body.token).toBeUndefined();
  });

  it.each([
    [{ support_type: "voice" }, 400, "NOT_VIDEO"],
    [{ status: "cancelled" }, 409, "CANCELLED"],
    [{ status: "completed" }, 409, "ENDED"],
    [{ payment_status: "pending" }, 402, "NOT_PAID"],
  ])("refuses a booking that isn't joinable %j", async (extra, status, code) => {
    routeQueries(db.query, [[/FROM bookings/, [[videoBooking(extra)]]]]);
    const res = await tokenFor(CUSTOMER);
    expect(res.status).toBe(status);
    expect(res.body.code).toBe(code);
  });

  it("opens 15 minutes before the slot and says when", async () => {
    const tomorrowTen = videoBooking({ booking_date: "2099-01-05", booking_time: "10:00:00" });
    routeQueries(db.query, [[/FROM bookings/, [[tomorrowTen]]]]);
    const res = await tokenFor(CUSTOMER);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("TOO_EARLY");
    expect(res.body.message).toMatch(/You can join from 9:45/);
  });

  it("closes two hours after the start", async () => {
    routeQueries(db.query, [[/FROM bookings/, [[videoBooking({ booking_date: "2020-01-05", booking_time: "10:00:00" })]]]]);
    const res = await tokenFor(CUSTOMER);
    expect(res.body.code).toBe("CALL_CLOSED");
  });

  it("admins can join any time (support)", async () => {
    routeQueries(db.query, [[/FROM bookings/, [[videoBooking({ booking_date: "2099-01-05", booking_time: "10:00:00" })]]]]);
    const res = await tokenFor(ADMIN);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("admin");
  });

  it("404s for a missing booking and 503s when LiveKit isn't set up", async () => {
    routeQueries(db.query, [[/FROM bookings/, [[]]]]);
    expect((await tokenFor(CUSTOMER)).status).toBe(404);

    const saved = process.env.LIVEKIT_API_SECRET;
    delete process.env.LIVEKIT_API_SECRET;
    routeQueries(db.query, [[/FROM bookings/, [[videoBooking()]]]]);
    const res = await tokenFor(CUSTOMER);
    process.env.LIVEKIT_API_SECRET = saved;
    expect(res.status).toBe(503);
  });

  it("older app versions asking for a meeting link get the call page", async () => {
    routeQueries(db.query, [
      [/FROM bookings/, [[videoBooking()]]],
      [/UPDATE bookings SET meeting_url/, [{ affectedRows: 1 }]],
    ]);
    const res = await request(app).post("/api/bookings/20/meeting").set("Authorization", TECH);
    expect(res.body).toEqual({ meeting_url: "https://fixerng.app/call/20", provider: "livekit" });
  });

  it("another technician can't fetch the link", async () => {
    routeQueries(db.query, [[/FROM bookings/, [[videoBooking()]]]]);
    const res = await request(app).post("/api/bookings/20/meeting").set("Authorization", OTHER_TECH);
    expect(res.status).toBe(403);
  });
});

describe("video call timing (Abuja time)", () => {
  it.each([
    ["2026-11-06", "2026-11-06"],
    [new Date("2026-11-05T23:00:00Z"), "2026-11-06"], // DB driver in Lagos time
    [new Date("2026-11-06T00:00:00Z"), "2026-11-06"], // DB driver in UTC
  ])("reads %s as the booking day %s", (value, day) => expect(videoService.lagosDay(value)).toBe(day));

  it("a 2:00 pm slot opens at 1:45 pm and closes at 4:00 pm Abuja time", () => {
    const w = videoService.joinWindow({ booking_date: "2026-11-06", booking_time: "14:00:00" }, {});
    expect(w.start.toISOString()).toBe("2026-11-06T13:00:00.000Z");
    expect(w.opensAt.toISOString()).toBe("2026-11-06T12:45:00.000Z");
    expect(w.closesAt.toISOString()).toBe("2026-11-06T15:00:00.000Z");
  });
});

describe("completing jobs needs no amount", () => {
  it("completing a booking also completes its linked ticket", async () => {
    routeQueries(db.query, [[/SELECT technician_id FROM bookings/, [[{ technician_id: 5 }]]]]);
    const res = await request(app)
      .patch("/api/bookings/20/status")
      .set("Authorization", TECH)
      .send({ status: "completed" });
    expect(res.status).toBe(200);
    const [ticket] = callsMatching(db.query, /UPDATE tickets SET status = 'Completed'/);
    expect(ticket[1]).toEqual(["20"]);
  });

  it("a ticket can be completed without an amount, keeping any existing amount", async () => {
    db.query.mockResolvedValueOnce([[{ technician_id: 5 }]]);
    const res = await request(app)
      .patch("/api/tickets/30/status")
      .set("Authorization", TECH)
      .send({ status: "Completed" });
    expect(res.status).toBe(200);
    const [sql, params] = db.query.mock.calls[1];
    expect(sql).toMatch(/amount = COALESCE\(\?, amount\)/);
    expect(params).toEqual(["Completed", null, "30"]);
  });

  it("rejects a negative amount", async () => {
    db.query.mockResolvedValueOnce([[{ technician_id: 5 }]]);
    const res = await request(app)
      .patch("/api/tickets/30/status")
      .set("Authorization", TECH)
      .send({ status: "Completed", amount: -5 });
    expect(res.status).toBe(400);
  });
});
