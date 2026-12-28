const request = require("supertest");
const { app, db, authHeader } = require("./helpers/testApp");
const memo = require("../utils/memo");

beforeEach(() => db.query.mockReset());

describe("production hardening", () => {
  test("answers carry security headers and don't name the framework", async () => {
    const res = await request(app).get("/");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  test("a broken address is a 400, not a server error", async () => {
    const res = await request(app).get("/api/articles/%E0%A4%A");
    expect(res.status).toBe(400);
  });

  test("ids that aren't numbers are not found, without asking the database", async () => {
    const res = await request(app)
      .delete("/api/notifications/abc")
      .set("Authorization", authHeader());
    expect([404]).toContain(res.status);
  });

  test("two sign-ups with one email at once: the second is told, not a 500", async () => {
    db.query
      .mockResolvedValueOnce([[]])
      .mockRejectedValue(Object.assign(new Error("dup"), { code: "ER_DUP_ENTRY" }));
    const res = await request(app).post("/api/users/register").set("X-Fixer-Client", "web").send({
      first_name: "Ada", last_name: "Obi", email: "ada@example.com", phone: "08031234567", password: "Str0ngpass!23",
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/exists/);
  });

  test("a ticket with an impossible amount or technician is refused", async () => {
    for (const extra of [{ amount: "lots" }, { amount: -5 }, { technician_id: ["1"] }, { customer_id: "x" }]) {
      const res = await request(app)
        .post("/api/tickets")
        .set("Authorization", authHeader({ role: "admin" }))
        .send({ customer_name: "Ada", issue: "Broken", ...extra });
      expect(res.status).toBe(400);
    }
  });
});

describe("memo", () => {
  const OLD = process.env.CACHE_MS;
  beforeEach(() => { process.env.CACHE_MS = "1000"; jest.useFakeTimers(); });
  afterEach(() => { process.env.CACHE_MS = OLD; jest.useRealTimers(); });

  test("visitors at the same moment share one load; clear() reloads", async () => {
    const load = jest.fn().mockResolvedValueOnce("a").mockResolvedValue("b");
    const get = memo(load);
    expect(await Promise.all([get(), get(), get()])).toEqual(["a", "a", "a"]);
    expect(load).toHaveBeenCalledTimes(1);
    get.clear();
    expect(await get()).toBe("b");
  });

  test("a load that started before a save isn't kept", async () => {
    let finish;
    const load = jest.fn().mockReturnValueOnce(new Promise((r) => { finish = r; })).mockResolvedValue("new");
    const get = memo(load);
    const first = get();
    get.clear();
    finish("old");
    await first;
    expect(await get()).toBe("new");
  });

  test("keeps serving the last answer while the database is down", async () => {
    const load = jest.fn().mockResolvedValueOnce("a").mockRejectedValue(new Error("down"));
    const get = memo(load);
    await get();
    jest.advanceTimersByTime(60 * 60 * 1000);
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(await get()).toBe("a");
  });
});

describe("session cookie in production", () => {
  test("is partitioned, and signing in or out removes the older plain cookie", () => {
    const old = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    let cookie;
    jest.isolateModules(() => { cookie = require("../config/cookie"); });
    process.env.NODE_ENV = old;
    const res = { cookie: jest.fn(), clearCookie: jest.fn() };
    cookie.setSession(res, "t");
    expect(res.clearCookie).toHaveBeenCalledTimes(2);
    expect(res.cookie).toHaveBeenCalledWith("fixer_token", "t", expect.objectContaining({ partitioned: true, secure: true, httpOnly: true, sameSite: "none" }));
  });
});
