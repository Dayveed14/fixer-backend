// Forgot / reset password against the real database.
jest.mock("../../services/paystackService");
jest.mock("../../services/mailService");
jest.mock("../../services/meshCentralService");
jest.mock("../../services/gemini");

const request = require("supertest");
const app = require("../../app");
const sendMail = require("../../services/mailService");
const { db, resetData, createUser } = require("./helpers");

beforeEach(async () => {
  await resetData();
  sendMail.mockClear();
});
afterAll(() => db.end());

const web = (req) => req.set("X-Fixer-Client", "web");
const settle = () => new Promise((r) => setTimeout(r, 100));

async function login(email, password) {
  const res = await web(request(app).post("/api/users/login")).send({ email, password });
  const cookie = (res.headers["set-cookie"] || []).find((c) => c.startsWith("fixer_token="));
  return { status: res.status, cookie: cookie && cookie.split(";")[0] };
}

async function requestLink(email) {
  sendMail.mockClear();
  const res = await web(request(app).post("/api/users/forgot-password")).send({ email });
  expect(res.status).toBe(200);
  await settle();
  const mail = sendMail.mock.calls.find(([m]) => m.subject === "Reset your Fixer password");
  return mail && mail[0].text.match(/token=([A-Za-z0-9_-]{43})/)[1];
}

it("full reset: link → new password → old sessions end → link can't be reused", async () => {
  const user = await createUser({ password: "old-password-1" });
  const phone = await login(user.email, "old-password-1");
  expect(phone.status).toBe(200);

  const token = await requestLink(user.email);
  expect(token).toBeTruthy();
  const [[row]] = await db.query("SELECT token_hash, used_at, expires_at > NOW() AS live FROM password_resets WHERE user_id = ?", [user.id]);
  expect(row.token_hash).toHaveLength(64);
  expect(row.token_hash).not.toBe(token);
  expect(row.live).toBe(1);

  const verify = await web(request(app).post("/api/users/reset-password/verify")).send({ token });
  expect(verify.body.valid).toBe(true);

  const reset = await web(request(app).post("/api/users/reset-password")).send({ token, password: "new-password-2" });
  expect(reset.status).toBe(200);

  expect((await request(app).get("/api/users/me").set("Cookie", phone.cookie)).status).toBe(401);
  expect((await login(user.email, "old-password-1")).status).toBe(401);
  expect((await login(user.email, "new-password-2")).status).toBe(200);

  const again = await web(request(app).post("/api/users/reset-password")).send({ token, password: "third-password-3" });
  expect(again.status).toBe(400);
  expect(again.body.code).toBe("INVALID_LINK");

  const [[after]] = await db.query("SELECT token_version FROM users WHERE id = ?", [user.id]);
  expect(after.token_version).toBe(1);
});

it("an expired link doesn't work", async () => {
  const user = await createUser();
  const token = await requestLink(user.email);
  await db.query("UPDATE password_resets SET expires_at = NOW() - INTERVAL 1 MINUTE WHERE user_id = ?", [user.id]);
  const res = await web(request(app).post("/api/users/reset-password")).send({ token, password: "new-password-2" });
  expect(res.status).toBe(400);
  expect((await login(user.email, "password-123")).status).toBe(200);
});

it("a newer link cancels the older one", async () => {
  const user = await createUser();
  const first = await requestLink(user.email);
  const second = await requestLink(user.email);
  expect((await web(request(app).post("/api/users/reset-password/verify")).send({ token: first })).status).toBe(400);
  expect((await web(request(app).post("/api/users/reset-password/verify")).send({ token: second })).status).toBe(200);
});

it("sends at most 3 links an hour to one account", async () => {
  const user = await createUser();
  // Keep used rows so they count (discardUnused only removes unused ones).
  for (let i = 0; i < 3; i += 1) {
    expect(await requestLink(user.email)).toBeTruthy();
    await db.query("UPDATE password_resets SET used_at = NOW() WHERE user_id = ?", [user.id]);
  }
  expect(await requestLink(user.email)).toBeUndefined();
});

it("two resets racing with the same link: only one wins", async () => {
  const user = await createUser();
  const token = await requestLink(user.email);
  const results = await Promise.all([
    web(request(app).post("/api/users/reset-password")).send({ token, password: "winner-pass-1" }),
    web(request(app).post("/api/users/reset-password")).send({ token, password: "winner-pass-2" }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
});

it("an unknown email gets the same answer and nothing is stored", async () => {
  expect(await requestLink("nobody@example.com")).toBeUndefined();
  const [[{ n }]] = await db.query("SELECT COUNT(*) AS n FROM password_resets");
  expect(Number(n)).toBe(0);
});
