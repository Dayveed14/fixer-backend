// Forgot / reset password with a mocked database. The real-database
// flow (expiry, single use, sessions ending) is in
// tests/integration/passwordReset.int.test.js.
const { app, db } = require("../helpers/testApp");
const request = require("supertest");
const sendMail = require("../../services/mailService");
const { invalidateSession } = require("../../services/sessionService");
const { hashToken, maskEmail } = require("../../services/passwordResetService");

const web = (req) => req.set("X-Fixer-Client", "web");
const settle = () => new Promise((r) => setTimeout(r, 20));
const TOKEN = "A".repeat(43);

beforeEach(() => {
  db.__reset();
  sendMail.mockClear();
  invalidateSession.mockClear?.();
});

describe("POST /api/users/forgot-password", () => {
  const account = { id: 7, first_name: "Ada", email: "ada@example.com", role: "user" };

  it("emails a one-time link and stores only its hash", async () => {
    db.query.mockImplementation(async (sql) => {
      if (/FROM users WHERE email/.test(sql)) return [[account]];
      if (/COUNT\(\*\)/.test(sql)) return [[{ n: 0 }]];
      if (/INSERT INTO password_resets/.test(sql)) return [{ insertId: 1 }];
      return [{ affectedRows: 0 }];
    });

    const res = await web(request(app).post("/api/users/forgot-password")).send({ email: " Ada@Example.com " });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/If that email has a Fixer account/);
    await settle();

    expect(sendMail).toHaveBeenCalledTimes(1);
    const [mail, mailbox] = sendMail.mock.calls[0];
    expect(mailbox).toBe("support");
    expect(mail.to).toBe("ada@example.com");
    const token = mail.text.match(/reset-password\?token=([A-Za-z0-9_-]{43})/)[1];
    expect(mail.html).toContain(`https://fixerng.app/reset-password?token=${token}`);

    const insert = db.query.mock.calls.find(([sql]) => /INSERT INTO password_resets/.test(sql));
    expect(insert[1][1]).toBe(hashToken(token));
    expect(JSON.stringify(db.query.mock.calls)).not.toContain(token);
    // The previous unused link is cancelled.
    expect(db.query.mock.calls.some(([sql]) => /DELETE FROM password_resets WHERE user_id/.test(sql))).toBe(true);
  });

  it("gives the same answer for an unknown email and sends nothing", async () => {
    db.query.mockResolvedValue([[]]);
    const res = await web(request(app).post("/api/users/forgot-password")).send({ email: "nobody@example.com" });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/If that email has a Fixer account/);
    await settle();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("stops sending after too many links in an hour (same answer)", async () => {
    db.query.mockImplementation(async (sql) => {
      if (/FROM users WHERE email/.test(sql)) return [[account]];
      if (/COUNT\(\*\)/.test(sql)) return [[{ n: 3 }]];
      return [{ affectedRows: 0 }];
    });
    const res = await web(request(app).post("/api/users/forgot-password")).send({ email: account.email });
    expect(res.status).toBe(200);
    await settle();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("asks for an email when none is given", async () => {
    const res = await web(request(app).post("/api/users/forgot-password")).send({});
    expect(res.status).toBe(400);
  });

  it("still answers normally if the database fails", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    db.query.mockRejectedValue(new Error("db down"));
    const res = await web(request(app).post("/api/users/forgot-password")).send({ email: account.email });
    expect(res.status).toBe(200);
    await settle();
    spy.mockRestore();
  });
});

describe("POST /api/users/reset-password/verify", () => {
  it("accepts a usable link and shows a partly hidden email", async () => {
    db.query.mockResolvedValueOnce([[{ id: 1, user_id: 7, email: "ada@example.com", first_name: "Ada" }]]);
    const res = await web(request(app).post("/api/users/reset-password/verify")).send({ token: TOKEN });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: true, email: "ad•@example.com" });
    expect(db.query.mock.calls[0][1]).toEqual([hashToken(TOKEN)]);
  });

  it("rejects an expired, used or made-up link", async () => {
    db.query.mockResolvedValueOnce([[]]);
    let res = await web(request(app).post("/api/users/reset-password/verify")).send({ token: TOKEN });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_LINK");

    res = await web(request(app).post("/api/users/reset-password/verify")).send({ token: "short" });
    expect(res.status).toBe(400);
    expect(db.query).toHaveBeenCalledTimes(1); // malformed tokens never reach the database
  });
});

describe("POST /api/users/reset-password", () => {
  const conn = () => db.mockConnection;

  it("sets the password, uses up the link, ends sessions and emails a notice", async () => {
    conn().query.mockImplementation(async (sql) => {
      if (/FOR UPDATE/.test(sql)) return [[{ id: 3, user_id: 7, email: "ada@example.com", first_name: "Ada" }]];
      if (/SET used_at/.test(sql)) return [{ affectedRows: 1 }];
      return [{ affectedRows: 1 }];
    });

    const res = await web(request(app).post("/api/users/reset-password")).send({ token: TOKEN, password: "brand-new-pass" });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/Sign in with your new password/);

    const sqls = conn().query.mock.calls.map(([sql]) => sql);
    expect(sqls.some((s) => /token_version = token_version \+ 1/.test(s))).toBe(true);
    expect(conn().commit).toHaveBeenCalled();
    expect(conn().release).toHaveBeenCalled();
    expect(invalidateSession).toHaveBeenCalledWith(7);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ subject: "Your Fixer password was reset" }), "support");
    // No session is handed out: they sign in with the new password.
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("refuses a link that's no longer usable", async () => {
    conn().query.mockResolvedValue([[]]);
    const res = await web(request(app).post("/api/users/reset-password")).send({ token: TOKEN, password: "brand-new-pass" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_LINK");
    expect(conn().rollback).toHaveBeenCalled();
    expect(conn().commit).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it.each([
    ["short", "Password must be between 8 and 72 characters."],
    [undefined, "Password is required."],
    ["x".repeat(73), "Password must be between 8 and 72 characters."],
  ])("checks the new password (%s)", async (password, message) => {
    const res = await web(request(app).post("/api/users/reset-password")).send({ token: TOKEN, password });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(message);
    expect(db.getConnection).not.toHaveBeenCalled();
  });

  it("rolls back on a database error", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    conn().query.mockImplementation(async (sql) => {
      if (/FOR UPDATE/.test(sql)) return [[{ id: 3, user_id: 7, email: "a@b.co", first_name: "A" }]];
      if (/SET used_at/.test(sql)) return [{ affectedRows: 1 }];
      throw new Error("boom");
    });
    const res = await web(request(app).post("/api/users/reset-password")).send({ token: TOKEN, password: "brand-new-pass" });
    expect(res.status).toBe(500);
    expect(conn().rollback).toHaveBeenCalled();
    expect(conn().release).toHaveBeenCalled();
    spy.mockRestore();
  });
});

it("maskEmail hides most of the name", () => {
  expect(maskEmail("david@fixerng.app")).toBe("da•••@fixerng.app");
  expect(maskEmail("a@x.co")).toBe("a•@x.co");
});
