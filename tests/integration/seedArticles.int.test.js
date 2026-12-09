// npm run seed:articles against the real database.
jest.mock("../../services/mailService");
jest.mock("../../services/stockPhotoService");

const request = require("supertest");
const app = require("../../app");
const { coverPhoto } = require("../../services/stockPhotoService");
const { seedStarterArticles } = require("../../services/starterArticles");
const { db, resetData, createUser, auth } = require("./helpers");

const quiet = () => {};
beforeEach(async () => {
  await resetData();
  coverPhoto.mockReset();
});
afterAll(() => db.end());

it("publishes the ten starter articles once, newest first, under the admin", async () => {
  await createUser({ role: "admin", first_name: "Fixer", last_name: "Team" });
  const first = await seedStarterArticles({ log: quiet });
  expect(first.added).toHaveLength(10);
  expect(coverPhoto).not.toHaveBeenCalled(); // photos only with --photos

  const again = await seedStarterArticles({ log: quiet });
  expect(again.added).toHaveLength(0);
  expect(again.skipped).toHaveLength(10);

  const list = await request(app).get("/api/articles/published");
  const items = Array.isArray(list.body) ? list.body : list.body.data || list.body.articles;
  expect(items).toHaveLength(10);
  expect(items[0].slug).toBe("protect-your-laptop-from-power-surges");
  expect(items[9].slug).toBe("spilled-liquid-on-your-laptop-what-to-do-in-the-first-minutes");
  expect(items.every((a) => a.author === "Fixer Team")).toBe(true);

  const one = await request(app).get("/api/articles/back-up-your-files-the-simple-way");
  expect(one.status).toBe(200);
  expect(one.body.content).toContain("<h2>The 3-2-1 idea</h2>");

  const [rows] = await db.query("SELECT DISTINCT source, status FROM articles");
  expect(rows).toEqual([{ source: "starter", status: "published" }]);
});

it("--photos adds cover photos; --dry-run changes nothing; no admin → clear error", async () => {
  await expect(seedStarterArticles({ log: quiet })).rejects.toThrow(/No admin account/);
  await createUser({ role: "admin" });

  const dry = await seedStarterArticles({ dryRun: true, log: quiet });
  expect(dry.added).toHaveLength(10);
  const [[{ n }]] = await db.query("SELECT COUNT(*) AS n FROM articles");
  expect(Number(n)).toBe(0);

  coverPhoto.mockResolvedValue({ url: "https://res.cloudinary.com/x/image/upload/v1/fixer/articles/s.jpg", alt: "x", credit: { name: "Ada", url: "https://pixabay.com/photos/x-1/" } });
  await seedStarterArticles({ photos: true, log: quiet });
  const [[row]] = await db.query("SELECT hero_image, content FROM articles WHERE slug = 'make-your-laptop-battery-last-longer'");
  expect(row.hero_image).toMatch(/^https:\/\/res\.cloudinary\.com\//);
  expect(row.content).toContain("Ada on Pixabay");
  expect(coverPhoto).toHaveBeenCalledWith("laptop battery charging");
});

it("keeps an article you already wrote with the same title", async () => {
  const admin = await createUser({ role: "admin" });
  await db.query(
    "INSERT INTO articles (title, slug, content, status, author_id) VALUES ('Mine', 'back-up-your-files-the-simple-way', 'My own text', 'draft', ?)",
    [admin.id],
  );
  const res = await seedStarterArticles({ log: quiet });
  expect(res.skipped).toEqual(["back-up-your-files-the-simple-way"]);
  const [[row]] = await db.query("SELECT content FROM articles WHERE slug = 'back-up-your-files-the-simple-way'");
  expect(row.content).toBe("My own text");
});

it("admin button: adds them, reports what's left, then nothing more to add", async () => {
  const admin = await createUser({ role: "admin" });
  const before = await request(app).get("/api/automation/status").set("Authorization", auth(admin));
  expect(before.body.starter_remaining).toBe(10);

  delete process.env.PIXABAY_API_KEY;
  const res = await request(app).post("/api/automation/starter-articles").set("Authorization", auth(admin)).set("X-Fixer-Client", "web");
  expect(res.status).toBe(201);
  expect(res.body).toEqual({ added: 10, skipped: 0, photos: false });

  const after = await request(app).get("/api/automation/status").set("Authorization", auth(admin));
  expect(after.body.starter_remaining).toBe(0);
  const again = await request(app).post("/api/automation/starter-articles").set("Authorization", auth(admin)).set("X-Fixer-Client", "web");
  expect(again.body).toMatchObject({ added: 0, skipped: 10 });
});

it("admin button with Pixabay set up adds cover photos", async () => {
  const admin = await createUser({ role: "admin" });
  process.env.PIXABAY_API_KEY = "px";
  coverPhoto.mockResolvedValue({ url: "https://res.cloudinary.com/x/image/upload/v1/fixer/articles/s.jpg", alt: "x", credit: { name: "Ada", url: "https://pixabay.com/photos/x-1/" } });
  const res = await request(app).post("/api/automation/starter-articles").set("Authorization", auth(admin)).set("X-Fixer-Client", "web");
  expect(res.body.photos).toBe(true);
  expect(coverPhoto).toHaveBeenCalledTimes(10);
  delete process.env.PIXABAY_API_KEY;
});
